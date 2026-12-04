const angelOne = require('./angelOne');
const { ShortlistedStock } = require('../db/models');
const MIDCAP_SYMBOLS = require('./midcapList');

const runningPromises = {};
const statusByStrategy = {
  strategy1: { running: false, lastRunAt: null, count: 0, lastError: null },
  strategy2: { running: false, lastRunAt: null, count: 0, lastError: null },
};

const normalizeStrategy = (strategy) =>
  strategy === 'strategy2' ? 'strategy2' : 'strategy1';

const getIstDateString = (date = new Date()) => {
  const parts = {};
  for (const part of new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)) {
    parts[part.type] = part.value;
  }
  return `${parts.year}-${parts.month}-${parts.day}`;
};

const formatIstDateTime = (date = new Date()) => {
  const parts = {};
  for (const part of new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date)) {
    parts[part.type] = part.value;
  }
  const hh = String(Number(parts.hour) % 24).padStart(2, '0');
  return `${parts.year}-${parts.month}-${parts.day} ${hh}:${parts.minute}`;
};

const resolveQuotePrices = ({ candles, ltpData, todayIstDate }) => {
  const lastCandle = candles[candles.length - 1];
  const prevCandle = candles[candles.length - 2];
  const lastCandleIstDate = getIstDateString(new Date(lastCandle[0]));
  const hasTodayCandle = lastCandleIstDate === todayIstDate;

  // If daily candles already include today's candle, previous day's close is candles[-2][4];
  // otherwise candles[-1] itself is yesterday's candle so yesterday's close is candles[-1][4].
  const candlePreviousClose = hasTodayCandle ? Number(prevCandle[4]) : Number(lastCandle[4]);

  const previousClose =
    ltpData && Number(ltpData.close) > 0 ? Number(ltpData.close) : candlePreviousClose;
  const openPrice =
    ltpData && Number(ltpData.open) > 0
      ? Number(ltpData.open)
      : hasTodayCandle
      ? Number(lastCandle[1])
      : null;
  const currentPrice =
    ltpData && Number(ltpData.ltp) > 0
      ? Number(ltpData.ltp)
      : hasTodayCandle
      ? Number(lastCandle[4])
      : null;

  return { openPrice, previousClose, currentPrice };
};

const passesMomentumFilter = ({
  openPrice,
  previousClose,
  currentPrice,
  requireCurrentAboveOpen = true,
}) => {
  if (openPrice === null || previousClose === null || currentPrice === null) {
    return false;
  }
  const open = Number(openPrice);
  const prevClose = Number(previousClose);
  const current = Number(currentPrice);
  if (!Number.isFinite(open) || !Number.isFinite(prevClose) || !Number.isFinite(current) || current <= 0) {
    return false;
  }
  if (open <= prevClose) {
    return false;
  }
  if (requireCurrentAboveOpen && current <= open) {
    return false;
  }
  return true;
};

const recommendStocks = async ({ limit = 20, strategy = 'strategy1' } = {}) => {
  const activeStrategy = normalizeStrategy(strategy);
  const requireCurrentAboveOpen = activeStrategy !== 'strategy2';

  if (runningPromises[activeStrategy]) {
    return runningPromises[activeStrategy];
  }

  runningPromises[activeStrategy] = (async () => {
    statusByStrategy[activeStrategy] = {
      ...statusByStrategy[activeStrategy],
      running: true,
      lastError: null,
    };
    try {
      console.log(`Running manual stock recommendation (${activeStrategy})...`);
      const isLoggedIn = await angelOne.login();
      if (!isLoggedIn) {
        throw new Error('Angel One login failed; check SmartAPI credentials in Secrets Manager');
      }

      const instruments = await angelOne.fetchInstruments();
      const midcaps = instruments.filter(
        (inst) => inst.exch_seg === 'NSE' && MIDCAP_SYMBOLS.includes(inst.symbol)
      );
      console.log(`Found ${midcaps.length} midcap symbols in NSE to process.`);

      const today = new Date();
      const todayIstDate = getIstDateString(today);
      const toDateStr = formatIstDateTime(today);

      const oneYearAgo = new Date();
      oneYearAgo.setFullYear(today.getFullYear() - 1);
      const fromDateStr = formatIstDateTime(oneYearAgo);

      const candidates = [];

      for (const stock of midcaps) {
        try {
          const candles = await angelOne.getHistoricalData(
            stock.token,
            fromDateStr,
            toDateStr,
            'ONE_DAY'
          );
          if (!candles || candles.length <= 45) continue;

          const currentCandle = candles[candles.length - 1];
          const candle45DaysAgo = candles[candles.length - 1 - 45];
          if (!candle45DaysAgo) continue;

          const currentPrice = currentCandle[4];
          const price45DaysAgo = candle45DaysAgo[4];
          if (currentPrice >= price45DaysAgo) continue;

          const dropPercentage = ((price45DaysAgo - currentPrice) / price45DaysAgo) * 100;
          if (dropPercentage < 5) continue;

          let maxRecoveryTimeDays = 0;
          let similarDrops = 0;
          let totalRecoveryTime = 0;

          for (let i = 0; i < candles.length; i++) {
            const p1 = candles[i][4];
            const p2Index = i + 45;
            if (p2Index >= candles.length) break;

            const p2 = candles[p2Index][4];
            if (p1 > p2) {
              const drop = ((p1 - p2) / p1) * 100;
              if (Math.abs(drop - dropPercentage) < 5) {
                for (let j = p2Index; j < candles.length; j++) {
                  if (candles[j][4] >= p1) {
                    const p2Date = new Date(candles[p2Index][0]);
                    const recoveryDate = new Date(candles[j][0]);
                    const daysToRecover =
                      Math.round((recoveryDate - p2Date) / (1000 * 60 * 60 * 24)) + 1;

                    totalRecoveryTime += daysToRecover;
                    similarDrops++;
                    if (daysToRecover > maxRecoveryTimeDays) {
                      maxRecoveryTimeDays = daysToRecover;
                    }
                    break;
                  }
                }
              }
            }
          }

          if (similarDrops < 5) continue;

          await new Promise((resolve) => setTimeout(resolve, 250));
          const ltpData = await angelOne.getLTP('NSE', stock.token, stock.symbol);
          const { openPrice, previousClose, currentPrice: livePrice } = resolveQuotePrices({
            candles,
            ltpData,
            todayIstDate,
          });

          if (
            !passesMomentumFilter({
              openPrice,
              previousClose,
              currentPrice: livePrice,
              requireCurrentAboveOpen,
            })
          ) {
            console.log(
              `Skipping ${stock.symbol} (${activeStrategy}): failed open>prevClose (${openPrice}>${previousClose})${requireCurrentAboveOpen ? ` & current>open (${livePrice}>${openPrice})` : ''}`
            );
            continue;
          }

          const recoveryTimeDays = totalRecoveryTime / similarDrops;
          candidates.push({
            symbol: stock.symbol,
            token: String(stock.token),
            dropPercentage,
            recoveryTimeDays,
            timesRecovered: similarDrops,
            lastPrice: livePrice,
          });
        } catch (error) {
          console.error(`Error processing ${stock.symbol}:`, error.message);
        } finally {
          await new Promise((resolve) => setTimeout(resolve, 400));
        }
      }

      candidates.sort((a, b) => {
        if (a.recoveryTimeDays !== b.recoveryTimeDays) {
          return a.recoveryTimeDays - b.recoveryTimeDays;
        }
        return b.dropPercentage - a.dropPercentage;
      });

      const selected = candidates.slice(0, limit);
      const dateStr = todayIstDate;

      await ShortlistedStock.deleteMany({ date: dateStr, strategy: activeStrategy });
      const saved = [];
      for (const stock of selected) {
        const row = await ShortlistedStock.create({
          ...stock,
          strategy: activeStrategy,
          date: dateStr,
        });
        saved.push(row);
      }

      statusByStrategy[activeStrategy] = {
        running: false,
        lastRunAt: new Date().toISOString(),
        count: saved.length,
        lastError: null,
      };
      console.log(`Manual recommendation (${activeStrategy}) complete: saved ${saved.length} stocks.`);
      return saved;
    } catch (error) {
      statusByStrategy[activeStrategy] = {
        running: false,
        lastRunAt: new Date().toISOString(),
        count: 0,
        lastError: error.message,
      };
      throw error;
    } finally {
      runningPromises[activeStrategy] = null;
    }
  })();

  return runningPromises[activeStrategy];
};

const getRecommendStatus = (strategy = 'strategy1') => ({
  ...statusByStrategy[normalizeStrategy(strategy)],
});

module.exports = {
  recommendStocks,
  getRecommendStatus,
  passesMomentumFilter,
  resolveQuotePrices,
  getIstDateString,
  formatIstDateTime,
};
