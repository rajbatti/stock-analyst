const cron = require('node-cron');
const angelOne = require('../services/angelOne');
const { ShortlistedStock } = require('../db/models');

const MIDCAP_SYMBOLS = require('./list.js');

const run10PMJob = async () => {
  console.log('Running 10 PM Job...');
  const isLoggedIn = await angelOne.login();
  if (!isLoggedIn) return;

  const instruments = await angelOne.fetchInstruments();
  // Filter for our midcap symbols in NSE
  const midcaps = instruments.filter(inst => inst.exch_seg === 'NSE' && MIDCAP_SYMBOLS.includes(inst.symbol));
  console.log(`Found ${midcaps.length} midcap symbols in NSE to process.`);

  const today = new Date();
  const toDateStr = today.toISOString().replace('T', ' ').substring(0, 16);
  
  const oneYearAgo = new Date();
  oneYearAgo.setFullYear(today.getFullYear() - 1);
  const fromDateStr = oneYearAgo.toISOString().replace('T', ' ').substring(0, 16);

  const candidates = [];

  for (const stock of midcaps) {
    try {
      console.log(`\n--- Processing ${stock.symbol} ---`);
      // Fetch daily candles for 1 year
      const candles = await angelOne.getHistoricalData(stock.token, fromDateStr, toDateStr, 'ONE_DAY');
      console.log(`- Fetched ${candles ? candles.length : 0} candles for ${stock.symbol}`);
      if (!candles || candles.length <= 45) {
         console.log(`Skipping ${stock.symbol}: Not enough candles`);
         continue;
      }

      const currentCandle = candles[candles.length - 1];
      const currentDate = new Date(currentCandle[0]);
      
      let candle45DaysAgo = null;
      if (candles.length > 45) {
        candle45DaysAgo = candles[candles.length - 1 - 45];
      }

      if (!candle45DaysAgo) {
         console.log(`Skipping ${stock.symbol}: Not enough data for 45 calendar days ago`);
         continue;
      }

      const currentPrice = currentCandle[4]; // close price
      const price45DaysAgo = candle45DaysAgo[4];

      if (currentPrice >= price45DaysAgo) {
        // Drop the stock if current is higher or equal to 45 days ago price
        console.log(`Skipping ${stock.symbol}: Current price (${currentPrice}) is higher/equal to 45 days ago (${price45DaysAgo})`);
        continue;
      }

      const dropPercentage = ((price45DaysAgo - currentPrice) / price45DaysAgo) * 100;
      
      if (dropPercentage < 5) {
        // Drop the stock if the drop is less than 5%
        console.log(`Skipping ${stock.symbol}: Drop is ${dropPercentage.toFixed(2)}% (less than 5%)`);
        continue;
      }
      
      console.log(`${stock.symbol} drop is ${dropPercentage.toFixed(2)}%. Calculating max recovery time...`);
      
      // Calculate recovery time from historical data
      // For simplicity in this demo, let's say average recovery time from a similar drop
      let recoveryTimeDays = 0;
      let maxRecoveryTimeDays = 0;
      let similarDrops = 0;
      let totalRecoveryTime = 0;
      
      for (let i = 0; i < candles.length; i++) {
        const p1 = candles[i][4];
        let p2Index = i + 45;
        
        if (p2Index >= candles.length) {
           break; // no more 45 trading day periods available
        }

        const p2 = candles[p2Index][4];
        if (p1 > p2) {
          const drop = ((p1 - p2) / p1) * 100;
          if (Math.abs(drop - dropPercentage) < 5) { // similar drop within 5% error
            // find how long it took to recover to p1
            let recovered = false;
            for(let j = p2Index; j < candles.length; j++) {
              if (candles[j][4] >= p1) {
                const p2Date = new Date(candles[p2Index][0]);
                const recoveryDate = new Date(candles[j][0]);
                const daysToRecover = Math.round((recoveryDate - p2Date) / (1000 * 60 * 60 * 24)) + 1;
                
                totalRecoveryTime += daysToRecover;
                similarDrops++;
                recovered = true;
                if (daysToRecover > maxRecoveryTimeDays) {
                   maxRecoveryTimeDays = daysToRecover;
                }
                break;
              }
            }
          }
        }
      }

      if (similarDrops < 5) {
         console.log(`Skipping ${stock.symbol}: Only recovered ${similarDrops} times in the past (need at least 5)`);
         continue;
      }

      recoveryTimeDays = totalRecoveryTime / similarDrops;
      
      console.log(`- ${stock.symbol} passed criteria: Drop = ${dropPercentage.toFixed(2)}%, Recoveries = ${similarDrops}, Max Recovery Time = ${maxRecoveryTimeDays} days`);

      candidates.push({
        symbol: stock.symbol,
        token: stock.token,
        dropPercentage,
        recoveryTimeDays,
        timesRecovered: similarDrops,
        lastPrice: currentPrice
      });
    } catch (error) {
      console.error(`Error processing ${stock.symbol}:`, error);
    } finally {
      // delay to avoid API rate limits (happens even on early continue)
      await new Promise(resolve => setTimeout(resolve, 400));
    }
  }

  // Sort by shortest recovery time, then highest drop
  candidates.sort((a, b) => {
    if (a.recoveryTimeDays !== b.recoveryTimeDays) {
      return a.recoveryTimeDays - b.recoveryTimeDays;
    }
    return b.dropPercentage - a.dropPercentage;
  });

  const top15 = candidates.slice(0, 15);
  console.log('Top 15 shortlisted:', top15);

  const dateStr = today.toISOString().split('T')[0];
  
  // Clear previous entries for today if any, and insert new
  await ShortlistedStock.deleteMany({ date: dateStr });
  
  for (const stock of top15) {
    await ShortlistedStock.create({
      ...stock,
      date: dateStr
    });
  }
};

const scheduleJobs = () => {
  // 10:00 PM every day (Server time)
  cron.schedule('0 22 * * *', run10PMJob);
  
  console.log('Cron jobs scheduled: 10:00 PM');
};

module.exports = {
  scheduleJobs,
  run10PMJob
};

