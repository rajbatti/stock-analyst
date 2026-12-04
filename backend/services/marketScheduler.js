const { recommendStocks } = require('./recommender');
const dataLoaderClient = require('./dataLoaderClient');
const { getLatestTicksForTokens } = require('./redisClient');
const tradeEngine = require('./tradeEngine');

const SCHEDULE_HOUR_IST = 9;
const SCHEDULE_MINUTE_IST = 15;
const CHECK_INTERVAL_MS = 15000;

let schedulerTimer = null;
let enabled = true;
let running = false;
let currentStage = 'idle';
let lastTriggeredIstDate = null;
let lastRunAt = null;
let lastError = null;
let lastSummary = null;

const getIstClockParts = (date = new Date()) => {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  const parts = {};
  for (const part of formatter.formatToParts(date)) {
    parts[part.type] = part.value;
  }

  const hour = Number(parts.hour) % 24;
  const minute = Number(parts.minute);
  const istDate = `${parts.year}-${parts.month}-${parts.day}`;
  const isWeekday = !['Sat', 'Sun'].includes(parts.weekday);

  return { istDate, weekday: parts.weekday, isWeekday, hour, minute };
};

const shouldTriggerAt = (date = new Date()) => {
  if (!enabled || running) return false;
  const { istDate, isWeekday, hour, minute } = getIstClockParts(date);
  if (!isWeekday) return false;
  if (hour !== SCHEDULE_HOUR_IST || minute !== SCHEDULE_MINUTE_IST) return false;
  if (lastTriggeredIstDate === istDate) return false;
  return true;
};

const waitForRedisTicks = async (
  tokens,
  { timeoutMs = 45000, pollMs = 2000, settleMs = 3000 } = {}
) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const ticks = await getLatestTicksForTokens(tokens);
      const readyCount = Object.values(ticks).filter((t) => t && Number(t.ltp) > 0).length;
      if (readyCount > 0) {
        if (readyCount < tokens.length && settleMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, settleMs));
        }
        return readyCount;
      }
    } catch (_) {}
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
  return 0;
};

const executeSingleStrategyPipeline = async ({
  strategy,
  limit = 20,
  budgetFraction = 1,
}) => {
  const tag = strategy === 'strategy2' ? 'S2' : 'S1';

  currentStage = `${strategy}:recommending`;
  console.log(`[Pipeline ${tag}] Step 1/3: Finding recommended stocks (${strategy})...`);
  const stocks = await recommendStocks({ limit, strategy });
  if (!stocks || stocks.length === 0) {
    console.log(`[Pipeline ${tag}] No stocks matched criteria.`);
    return { strategy, recommended: 0, streamed: 0, traded: 0 };
  }

  const tokens = [...new Set(stocks.map((s) => String(s.token)).filter(Boolean))];

  currentStage = `${strategy}:preparing_data`;
  console.log(`[Pipeline ${tag}] Step 2/3: Preparing data stream for ${tokens.length} tokens...`);
  await dataLoaderClient.startStream({ tokens, exchangeType: 1, mode: 2 });

  currentStage = `${strategy}:waiting_for_ticks`;
  const readyCount = await waitForRedisTicks(tokens);
  if (readyCount === 0) {
    throw new Error(`[${tag}] Timed out waiting for live market ticks in Redis`);
  }

  currentStage = `${strategy}:starting_trades`;
  console.log(`[Pipeline ${tag}] Step 3/3: Starting trades (${readyCount} tokens priced in Redis)...`);
  const tradeResult = await tradeEngine.startTrades({
    tokens,
    strategy,
    budgetFraction,
  });

  return {
    strategy,
    recommended: stocks.length,
    streamed: tokens.length,
    traded: tradeResult.trades ? tradeResult.trades.length : 0,
  };
};

const runFullTradingPipeline = async ({ strategy = 'all', limit = 20 } = {}) => {
  if (running) {
    throw new Error('Scheduled trading pipeline is already running');
  }

  running = true;
  lastError = null;
  lastRunAt = new Date().toISOString();

  try {
    if (strategy === 'strategy1' || strategy === 'strategy2') {
      const result = await executeSingleStrategyPipeline({
        strategy,
        limit,
        budgetFraction: 1,
      });
      lastSummary = { [strategy]: result };
      return lastSummary;
    }

    // Run both Strategy 1 and Strategy 2 sequentially, allocating 50% to S1 and remainder to S2
    const s1Result = await executeSingleStrategyPipeline({
      strategy: 'strategy1',
      limit,
      budgetFraction: 0.5,
    });
    const s2Result = await executeSingleStrategyPipeline({
      strategy: 'strategy2',
      limit,
      budgetFraction: 1,
    });

    lastSummary = { strategy1: s1Result, strategy2: s2Result };
    console.log('[Pipeline All] Complete:', lastSummary);
    return lastSummary;
  } catch (error) {
    lastError = error.message;
    console.error('[Pipeline] Error:', error.message);
    throw error;
  } finally {
    running = false;
    currentStage = 'idle';
  }
};

const checkScheduleTick = async () => {
  const now = new Date();
  if (!shouldTriggerAt(now)) return;
  const { istDate } = getIstClockParts(now);
  lastTriggeredIstDate = istDate;
  runFullTradingPipeline({ strategy: 'all' }).catch(() => {});
};

const startScheduler = () => {
  if (schedulerTimer) return;
  schedulerTimer = setInterval(() => {
    checkScheduleTick().catch((err) => console.error('Scheduler tick error:', err.message));
  }, CHECK_INTERVAL_MS);
  console.log(
    'Market scheduler active: Mon-Fri at 09:15 AM IST (Strategy 1 + Strategy 2: Recommend -> Prepare -> Trade)'
  );
};

const stopScheduler = () => {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
};

const setSchedulerEnabled = (nextEnabled) => {
  enabled = Boolean(nextEnabled);
  return getSchedulerStatus();
};

const getSchedulerStatus = () => ({
  enabled,
  running,
  stage: currentStage,
  schedule: '09:15 AM IST (Mon-Fri)',
  lastTriggeredIstDate,
  lastRunAt,
  lastError,
  lastSummary,
});

module.exports = {
  getIstClockParts,
  shouldTriggerAt,
  waitForRedisTicks,
  runFullTradingPipeline,
  startScheduler,
  stopScheduler,
  setSchedulerEnabled,
  getSchedulerStatus,
};
