const { createClient } = require('redis');

let client = null;
let subscriber = null;
let connectingPromise = null;

const getRedisClient = async () => {
  if (client && client.isOpen) {
    return client;
  }
  if (connectingPromise) {
    return connectingPromise;
  }

  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl) {
    throw new Error('REDIS_URL is not configured');
  }

  connectingPromise = (async () => {
    const nextClient = createClient({ url: redisUrl });
    nextClient.on('error', (err) => {
      console.error('Redis client error:', err.message);
    });
    await nextClient.connect();
    client = nextClient;
    return client;
  })();

  try {
    return await connectingPromise;
  } finally {
    connectingPromise = null;
  }
};

const parseTickHash = (raw) => {
  if (!raw || Object.keys(raw).length === 0) {
    return null;
  }
  return {
    token: raw.token,
    exchange: raw.exchange || 'nse',
    ltp: raw.ltp !== undefined ? Number(raw.ltp) : null,
    open: raw.open !== undefined ? Number(raw.open) : null,
    high: raw.high !== undefined ? Number(raw.high) : null,
    low: raw.low !== undefined ? Number(raw.low) : null,
    close: raw.close !== undefined ? Number(raw.close) : null,
    volume: raw.volume !== undefined ? Number(raw.volume) : null,
    exchangeTimestamp: raw.exchange_timestamp ? Number(raw.exchange_timestamp) : null,
    updatedAt: raw.updated_at || null,
  };
};

const getLatestTick = async (token, exchange = 'nse') => {
  const redis = await getRedisClient();
  const raw = await redis.hGetAll(`tick:${exchange}:${token}`);
  return parseTickHash(raw);
};

const getLatestTicksForTokens = async (tokens, exchange = 'nse') => {
  const cleanTokens = [...new Set((tokens || []).map((t) => String(t).trim()).filter(Boolean))];
  if (cleanTokens.length === 0) {
    return {};
  }

  const redis = await getRedisClient();
  const multi = redis.multi();
  for (const token of cleanTokens) {
    multi.hGetAll(`tick:${exchange}:${token}`);
  }
  const results = await multi.exec();

  const ticksByToken = {};
  cleanTokens.forEach((token, idx) => {
    const parsed = parseTickHash(results[idx]);
    if (parsed) {
      ticksByToken[token] = parsed;
    }
  });
  return ticksByToken;
};

const subscribeLiveTicks = async (onTick) => {
  if (subscriber && subscriber.isOpen) {
    return;
  }
  const base = await getRedisClient();
  subscriber = base.duplicate();
  subscriber.on('error', (err) => {
    console.error('Redis subscriber error:', err.message);
  });
  await subscriber.connect();
  await subscriber.subscribe('ticks:live', (message) => {
    try {
      const parsed = JSON.parse(message);
      onTick(parsed);
    } catch (error) {
      console.error('Failed to parse live tick from Redis Pub/Sub:', error.message);
    }
  });
  console.log('Subscribed to Redis ticks:live channel');
};

const closeRedis = async () => {
  if (subscriber) {
    try {
      await subscriber.quit();
    } catch (_) {}
    subscriber = null;
  }
  if (client) {
    try {
      await client.quit();
    } catch (_) {}
    client = null;
  }
};

module.exports = {
  getRedisClient,
  getLatestTick,
  getLatestTicksForTokens,
  subscribeLiveTicks,
  closeRedis,
};
