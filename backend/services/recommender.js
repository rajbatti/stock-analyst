const angelOne = require('./angelOne');
const { ShortlistedStock } = require('../db/models');
const MIDCAP_SYMBOLS = require('./midcapList');

let currentRunPromise = null;
let lastRecommendResult = {
  running: false,
  lastRunAt: null,
  count: 0,
  lastError: null,
};

const passesMomentumFilter = ({ openPrice, previousClose, currentPrice }) => {
  const open = Number(openPrice);
  const prevClose = Number(previousClose);
  const current = Number(currentPrice);
  if (!Number.isFinite(open) || !Number.isFinite(prevClose) || !Number.isFinite(current)) {
    return false;
  }
  return open > prevClose && current > open;
};

const recommendStocks = async ({ limit = 20 } = {}) => {
  if (currentRunPromise) {
    return currentRunPromise;
  }

  currentRunPromise = (async () => {
    lastRecommendResult = { ...lastRecommendResult, running: true, lastError: null };
    try {
      console.log('Running manual stock recommendation...');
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
      const toDateStr = today.toISOString().replace('T', ' ').substring(0, 16);

      const oneYearAgo = new Date();
      oneYearAgo.setFullYear(today.getFullYear() - 1);
      const fromDateStr = oneYearAgo.toISOString().replace('T', ' ').substring(0, 16);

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

          const previousCandle = candles[candles.length - 2];
          let openPrice = Number(currentCandle[1]);
          let previousClose = Number(previousCandle[4]);
          let livePrice = Number(currentPrice);

          await new Promise((resolve) => setTimeout(resolve, 250));
          const ltpData = await angelOne.getLTP('NSE', stock.token, stock.symbol);
          if (ltpData) {
            if (Number(ltpData.open) > 0) openPrice = Number(ltpData.open);
            if (Number(ltpData.close) > 0) previousClose = Number(ltpData.close);
            if (Number(ltpData.ltp) > 0) livePrice = Number(ltpData.ltp);
          }

          if (!passesMomentumFilter({ openPrice, previousClose, currentPrice: livePrice })) {
            console.log(
              `Skipping ${stock.symbol}: failed open>prevClose (${openPrice}>${previousClose}) & current>open (${livePrice}>${openPrice})`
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
      const dateStr = today.toISOString().split('T')[0];

      await ShortlistedStock.deleteMany({ date: dateStr });
      const saved = [];
      for (const stock of selected) {
        const row = await ShortlistedStock.create({
          ...stock,
          date: dateStr,
        });
        saved.push(row);
      }

      lastRecommendResult = {
        running: false,
        lastRunAt: new Date().toISOString(),
        count: saved.length,
        lastError: null,
      };
      console.log(`Manual recommendation complete: saved ${saved.length} stocks.`);
      return saved;
    } catch (error) {
      lastRecommendResult = {
        running: false,
        lastRunAt: new Date().toISOString(),
        count: 0,
        lastError: error.message,
      };
      throw error;
    } finally {
      currentRunPromise = null;
    }
  })();

  return currentRunPromise;
};

const getRecommendStatus = () => ({ ...lastRecommendResult });

module.exports = {
  recommendStocks,
  getRecommendStatus,
  passesMomentumFilter,
};
