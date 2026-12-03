require('dotenv').config();
const express = require('express');
const fs = require('fs');
const path = require('path');
const cors = require('cors');
const { loadSecrets } = require('./services/secretsManager');

const app = express();
const FRONTEND_DIST = path.join(__dirname, '../frontend/dist');
const FRONTEND_INDEX = path.join(FRONTEND_DIST, 'index.html');

app.use(cors());
app.use(express.json());

// Serve static frontend files
app.use(express.static(FRONTEND_DIST));

const registerRoutes = () => {
  const { ShortlistedStock, Wallet, Trade } = require('./db/models');
  const { recommendStocks, getRecommendStatus } = require('./services/recommender');
  const dataLoaderClient = require('./services/dataLoaderClient');
  const { getLatestTicksForTokens } = require('./services/redisClient');
  const tradeEngine = require('./services/tradeEngine');

  const getTodayShortlisted = async () => {
    const today = new Date().toISOString().split('T')[0];
    return ShortlistedStock.find({ date: today }).sort({ dropPercentage: -1 });
  };

  const handlePrepareData = async (req, res) => {
    try {
      let { tokens, exchangeType = 1, mode = 2 } = req.body || {};

      if (!Array.isArray(tokens) || tokens.length === 0) {
        const shortlisted = await getTodayShortlisted();
        tokens = [...new Set(shortlisted.map((s) => String(s.token)).filter(Boolean))];
      }

      if (!tokens || tokens.length === 0) {
        return res.status(400).json({
          error: "No shortlisted stocks found for today. Click 'Recommend Stocks' first.",
        });
      }

      const result = await dataLoaderClient.startStream({ tokens, exchangeType, mode });
      return res.json(result);
    } catch (error) {
      return res.status(error.statusCode || 500).json({ error: error.message });
    }
  };

  app.get('/api/status', (req, res) => {
    res.json({ status: 'running', serverTime: new Date().toISOString() });
  });

  app.get('/api/state', async (req, res) => {
    try {
      const [wallet, shortlisted, trades] = await Promise.all([
        Wallet.get(),
        getTodayShortlisted(),
        Trade.findAll({ limit: 100 }),
      ]);

      const tokensToFetch = [
        ...new Set([
          ...shortlisted.map((s) => String(s.token)),
          ...trades.filter((t) => t.status === 'OPEN').map((t) => String(t.token)),
        ]),
      ];

      let liveTicks = {};
      if (tokensToFetch.length > 0) {
        try {
          liveTicks = await getLatestTicksForTokens(tokensToFetch);
        } catch (_) {
          liveTicks = {};
        }
      }

      let streamStatus = { state: 'unreachable', subscribed_tokens: [], ticks_produced: 0, ticks_consumed: 0 };
      try {
        streamStatus = await dataLoaderClient.getStreamStatus();
      } catch (err) {
        streamStatus.last_error = err.message;
      }

      return res.json({
        serverTime: new Date().toISOString(),
        wallet,
        shortlisted,
        trades,
        liveTicks,
        streamStatus,
        recommendStatus: getRecommendStatus(),
      });
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/shortlisted', async (req, res) => {
    try {
      const stocks = await getTodayShortlisted();
      res.json(stocks);
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/recommend', async (req, res) => {
    try {
      const limit = Number(req.body?.limit) > 0 ? Number(req.body.limit) : 5;
      const stocks = await recommendStocks({ limit });
      return res.json({
        message: `Recommended ${stocks.length} stocks`,
        shortlisted: stocks,
      });
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/prepare-data', handlePrepareData);
  app.post('/api/stream/start', handlePrepareData);

  app.post('/api/stream/stop', async (req, res) => {
    try {
      const result = await dataLoaderClient.stopStream();
      return res.json(result);
    } catch (error) {
      return res.status(error.statusCode || 500).json({ error: error.message });
    }
  });

  app.post('/api/stream/subscribe', async (req, res) => {
    try {
      const { tokens, exchangeType, mode } = req.body || {};
      if (!Array.isArray(tokens) || tokens.length === 0) {
        return res.status(400).json({ error: 'tokens array is required' });
      }
      const result = await dataLoaderClient.subscribeTokens({ tokens, exchangeType, mode });
      return res.json(result);
    } catch (error) {
      return res.status(error.statusCode || 500).json({ error: error.message });
    }
  });

  app.post('/api/stream/unsubscribe', async (req, res) => {
    try {
      const { tokens, exchangeType, mode } = req.body || {};
      if (!Array.isArray(tokens) || tokens.length === 0) {
        return res.status(400).json({ error: 'tokens array is required' });
      }
      const result = await dataLoaderClient.unsubscribeTokens({ tokens, exchangeType, mode });
      return res.json(result);
    } catch (error) {
      return res.status(error.statusCode || 500).json({ error: error.message });
    }
  });

  app.get('/api/stream/status', async (req, res) => {
    try {
      const result = await dataLoaderClient.getStreamStatus();
      return res.json(result);
    } catch (error) {
      return res.status(error.statusCode || 500).json({ error: error.message });
    }
  });

  app.post('/api/trades/start', async (req, res) => {
    try {
      const result = await tradeEngine.startTrades({ tokens: req.body?.tokens });
      return res.json(result);
    } catch (error) {
      return res.status(error.statusCode || 500).json({ error: error.message });
    }
  });

  app.post('/api/trades/close-all', async (req, res) => {
    try {
      const result = await tradeEngine.closeAllOpenTrades();
      return res.json(result);
    } catch (error) {
      return res.status(error.statusCode || 500).json({ error: error.message });
    }
  });

  app.post('/api/trades/:id/sell', async (req, res) => {
    try {
      const result = await tradeEngine.sellTradeManually(req.params.id);
      return res.json(result);
    } catch (error) {
      return res.status(error.statusCode || 500).json({ error: error.message });
    }
  });

  app.post('/api/wallet/reset', async (req, res) => {
    try {
      const clearTrades = Boolean(req.body?.clearTrades);
      const wallet = await Wallet.reset({ clearTrades });
      return res.json({ wallet });
    } catch (error) {
      return res.status(error.statusCode || 500).json({ error: error.message });
    }
  });

  // Return JSON 404 for unknown API routes before SPA fallback
  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  // Catch-all route to serve the React app for non-API requests
  app.get(/.*/, (req, res) => {
    if (!fs.existsSync(FRONTEND_INDEX)) {
      return res.status(503).send('Frontend build not found. Run: npm run build:frontend');
    }
    return res.sendFile(FRONTEND_INDEX);
  });
};

const startServer = async () => {
  await loadSecrets();

  const { initDB } = require('./db/models');
  const { initTradeMonitor } = require('./services/tradeEngine');

  registerRoutes();
  await initDB();
  await initTradeMonitor();

  const PORT = process.env.PORT || 3001;
  app.listen(PORT, () => {
    console.log(`Backend server running on http://localhost:${PORT}`);
  });
};

startServer().catch((error) => {
  console.error('Failed to start backend server:', error);
  process.exit(1);
});
