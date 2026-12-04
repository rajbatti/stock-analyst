const { ShortlistedStock, Wallet, Trade } = require('../db/models');
const { getLatestTick, getLatestTicksForTokens, subscribeLiveTicks } = require('./redisClient');
const { getIstDateString } = require('./recommender');

const TARGET_MULTIPLIER = 1.005;
const HOLD_MINUTES = 10;
const MONITOR_INTERVAL_MS = 2000;

let monitorTimer = null;
let isChecking = false;
let pubsubInitialized = false;

const createHttpError = (message, statusCode = 400) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
};

const evaluateTradeExit = (trade, currentLtp, nowMs = Date.now()) => {
  const numericLtp = currentLtp !== null && currentLtp !== undefined ? Number(currentLtp) : null;
  if (numericLtp && numericLtp >= trade.targetPrice) {
    return {
      shouldSell: true,
      sellPrice: Number(numericLtp.toFixed(2)),
      sellReason: 'TARGET_0_5PCT',
    };
  }

  const expiresMs = new Date(trade.expiresAt).getTime();
  if (nowMs >= expiresMs) {
    const exitPrice = numericLtp && numericLtp > 0 ? numericLtp : trade.buyPrice;
    return {
      shouldSell: true,
      sellPrice: Number(exitPrice.toFixed(2)),
      sellReason: 'TIMEOUT_10M',
    };
  }

  return { shouldSell: false };
};

const stopMonitorTimer = () => {
  if (monitorTimer) {
    clearInterval(monitorTimer);
    monitorTimer = null;
  }
};

const checkOpenTrades = async ({ tick } = {}) => {
  if (isChecking) return;
  isChecking = true;
  try {
    const openTrades = await Trade.findOpen();
    if (openTrades.length === 0) {
      stopMonitorTimer();
      return;
    }

    let ticksByToken = {};
    if (tick && tick.token) {
      ticksByToken[String(tick.token)] = tick;
    } else {
      const tokens = openTrades.map((t) => t.token);
      ticksByToken = await getLatestTicksForTokens(tokens);
    }

    const nowMs = Date.now();
    for (const trade of openTrades) {
      if (tick && String(tick.token) !== String(trade.token)) {
        // On Pub/Sub tick for a specific token, still check timeout on others
        const expiresMs = new Date(trade.expiresAt).getTime();
        if (nowMs < expiresMs) continue;
      }

      const liveTick = ticksByToken[String(trade.token)];
      const decision = evaluateTradeExit(trade, liveTick ? liveTick.ltp : null, nowMs);
      if (decision.shouldSell) {
        const closed = await Trade.closeTrade({
          tradeId: trade.id,
          sellPrice: decision.sellPrice,
          sellReason: decision.sellReason,
        });
        if (closed) {
          console.log(
            `Auto-sold ${trade.symbol} (${trade.quantity} qty) @ ₹${decision.sellPrice} [${decision.sellReason}] | P&L: ₹${closed.trade.pnl}`
          );
        }
      }
    }

    const remaining = await Trade.findOpen();
    if (remaining.length === 0) {
      stopMonitorTimer();
    }
  } catch (error) {
    console.error('Error checking open trades:', error.message);
  } finally {
    isChecking = false;
  }
};

const ensurePubSub = async () => {
  if (pubsubInitialized) return;
  try {
    await subscribeLiveTicks((tick) => {
      checkOpenTrades({ tick }).catch((err) =>
        console.error('Pub/Sub trade check error:', err.message)
      );
    });
    pubsubInitialized = true;
  } catch (error) {
    console.warn('Redis Pub/Sub subscription unavailable yet:', error.message);
  }
};

const ensureMonitorRunning = async () => {
  await ensurePubSub();
  if (!monitorTimer) {
    monitorTimer = setInterval(() => {
      checkOpenTrades().catch((err) => console.error('Timer trade check error:', err.message));
    }, MONITOR_INTERVAL_MS);
  }
};

const initTradeMonitor = async () => {
  await ensurePubSub();
  const openTrades = await Trade.findOpen();
  if (openTrades.length > 0) {
    console.log(`Resuming exit monitor for ${openTrades.length} open trades`);
    await ensureMonitorRunning();
  }
};

const startTrades = async ({ tokens, strategy = 'strategy1', budgetFraction = 1 } = {}) => {
  const activeStrategy = strategy === 'strategy2' ? 'strategy2' : 'strategy1';
  const today = getIstDateString();
  let shortlisted = await ShortlistedStock.find({ date: today, strategy: activeStrategy }).sort({
    dropPercentage: -1,
  });

  if (Array.isArray(tokens) && tokens.length > 0) {
    const tokenSet = new Set(tokens.map((t) => String(t).trim()));
    shortlisted = shortlisted.filter((s) => tokenSet.has(String(s.token)));
  }

  if (shortlisted.length === 0) {
    const label = activeStrategy === 'strategy2' ? 'Recommend 2' : 'Recommend Stocks';
    throw createHttpError(
      `No shortlisted stocks found for today (${activeStrategy}). Click '${label}' first.`,
      400
    );
  }

  const openTrades = await Trade.findOpen({ strategy: activeStrategy });
  const openTokenSet = new Set(openTrades.map((t) => String(t.token)));
  const candidates = shortlisted.filter((s) => !openTokenSet.has(String(s.token)));

  if (candidates.length === 0) {
    throw createHttpError(`All shortlisted stocks for ${activeStrategy} already have open trades.`, 400);
  }

  const ticksByToken = await getLatestTicksForTokens(candidates.map((s) => s.token));
  const pricedCandidates = candidates
    .map((stock) => {
      const tick = ticksByToken[String(stock.token)];
      const ltp = tick && Number(tick.ltp) > 0 ? Number(tick.ltp) : null;
      return ltp ? { stock, ltp } : null;
    })
    .filter(Boolean);

  if (pricedCandidates.length === 0) {
    const prepLabel = activeStrategy === 'strategy2' ? 'Prepare 2' : 'Prepare Data';
    throw createHttpError(
      `No live prices found in Redis yet. Run '${prepLabel}' first and wait for ticks.`,
      400
    );
  }

  const wallet = await Wallet.get();
  if (!wallet || wallet.balance <= 0) {
    throw createHttpError('Insufficient wallet balance to open new trades.', 400);
  }

  const fraction = Math.min(Math.max(Number(budgetFraction) || 1, 0.05), 1);
  const perStockBudget = (wallet.balance * fraction) / pricedCandidates.length;
  const orders = [];

  for (const { stock, ltp } of pricedCandidates) {
    const quantity = Math.floor(perStockBudget / ltp);
    if (quantity < 1) continue;

    const buyPrice = Number(ltp.toFixed(2));
    const targetPrice = Number((buyPrice * TARGET_MULTIPLIER).toFixed(2));
    const investedAmount = Number((quantity * buyPrice).toFixed(2));

    orders.push({
      symbol: stock.symbol,
      token: String(stock.token),
      strategy: activeStrategy,
      quantity,
      buyPrice,
      targetPrice,
      investedAmount,
    });
  }

  if (orders.length === 0) {
    throw createHttpError(
      `Wallet balance (₹${wallet.balance.toFixed(2)}) is too low to buy even 1 share per stock.`,
      400
    );
  }

  const result = await Trade.executeBuyBatch(orders, {
    holdMinutes: HOLD_MINUTES,
    strategy: activeStrategy,
  });
  await ensureMonitorRunning();
  return result;
};

const sellTradeManually = async (tradeId) => {
  const openTrades = await Trade.findOpen();
  const trade = openTrades.find((t) => t.id === Number(tradeId));
  if (!trade) {
    throw createHttpError(`Open trade #${tradeId} not found`, 404);
  }

  let tick = null;
  try {
    tick = await getLatestTick(trade.token);
  } catch (_) {}

  const sellPrice =
    tick && Number(tick.ltp) > 0 ? Number(Number(tick.ltp).toFixed(2)) : trade.buyPrice;

  const closed = await Trade.closeTrade({
    tradeId: trade.id,
    sellPrice,
    sellReason: 'MANUAL_SELL',
  });
  if (!closed) {
    throw createHttpError(`Trade #${tradeId} was already closed`, 409);
  }
  return closed;
};

const closeAllOpenTrades = async () => {
  const openTrades = await Trade.findOpen();
  if (openTrades.length === 0) {
    return { closed: [], wallet: await Wallet.get() };
  }

  let ticksByToken = {};
  try {
    ticksByToken = await getLatestTicksForTokens(openTrades.map((t) => t.token));
  } catch (_) {}

  const closed = [];
  let latestWallet = await Wallet.get();

  for (const trade of openTrades) {
    const tick = ticksByToken[String(trade.token)];
    const sellPrice =
      tick && Number(tick.ltp) > 0 ? Number(Number(tick.ltp).toFixed(2)) : trade.buyPrice;

    const result = await Trade.closeTrade({
      tradeId: trade.id,
      sellPrice,
      sellReason: 'MANUAL_SELL',
    });
    if (result) {
      closed.push(result.trade);
      latestWallet = result.wallet;
    }
  }

  stopMonitorTimer();
  return { closed, wallet: latestWallet };
};

module.exports = {
  TARGET_MULTIPLIER,
  HOLD_MINUTES,
  evaluateTradeExit,
  initTradeMonitor,
  startTrades,
  sellTradeManually,
  closeAllOpenTrades,
  checkOpenTrades,
  stopMonitorTimer,
};
