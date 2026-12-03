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

const runFullTradingPipeline = async ({ limit = 20 } = {}) => {
  if (running) {
    throw new Error('Scheduled trading pipeline is already running');
  }

  running = true;
  lastError = null;
  lastRunAt = new Date().toISOString();

  try {
    currentStage = 'recommending';
    console.log('[Scheduler 09:15 IST] Step 1/3: Finding recommended stocks...');
    const stocks = await recommendStocks({ limit });
    if (!stocks || stocks.length === 0) {
      currentStage = 'idle';
      lastSummary = { recommended: 0, streamed: 0, traded: 0 };
      console.log('[Scheduler 09:15 IST] No stocks matched criteria today.');
      return lastSummary;
    }

    const tokens = [...new Set(stocks.map((s) => String(s.token)).filter(Boolean))];

    currentStage = 'preparing_data';
    console.log(`[Scheduler 09:15 IST] Step 2/3: Preparing data stream for ${tokens.length} tokens...`);
    await dataLoaderClient.startStream({ tokens, exchangeType: 1, mode: 2 });

    currentStage = 'waiting_for_ticks';
    const readyCount = await waitForRedisTicks(tokens);
    if (readyCount === 0) {
      throw new Error('Timed out waiting for live market ticks in Redis after starting stream');
    }

    currentStage = 'starting_trades';
    console.log(`[Scheduler 09:15 IST] Step 3/3: Starting trades (${readyCount} tokens priced in Redis)...`);
    const tradeResult = await tradeEngine.startTrades({ tokens });

    lastSummary = {
      recommended: stocks.length,
      streamed: tokens.length,
      traded: tradeResult.trades ? tradeResult.trades.length : 0,
    };
    console.log('[Scheduler 09:15 IST] Pipeline complete:', lastSummary);
    return lastSummary;
  } catch (error) {
    lastError = error.message;
    console.error('[Scheduler 09:15 IST] Pipeline error:', error.message);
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
  runFullTradingPipeline().catch(() => {});
};

const startScheduler = () => {
  if (schedulerTimer) return;
  schedulerTimer = setInterval(() => {
    checkScheduleTick().catch((err) => console.error('Scheduler tick error:', err.message));
  }, CHECK_INTERVAL_MS);
  console.log('Market scheduler active: Mon-Fri at 09:15 AM IST (Recommend -> Prepare Data -> Start Trade)');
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
