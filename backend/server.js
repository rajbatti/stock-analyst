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
  const {
    recommendStocks,
    getRecommendStatus,
    getIstDateString,
  } = require('./services/recommender');
  const dataLoaderClient = require('./services/dataLoaderClient');
  const { getLatestTicksForTokens } = require('./services/redisClient');
  const tradeEngine = require('./services/tradeEngine');
  const marketScheduler = require('./services/marketScheduler');

  const getTodayShortlisted = async (strategy = 'strategy1') => {
    const today = getIstDateString();
    return ShortlistedStock.find({ date: today, strategy }).sort({ dropPercentage: -1 });
  };

  const handleRecommend = (defaultStrategy = 'strategy1') => async (req, res) => {
    try {
      const strategy = req.body?.strategy || defaultStrategy;
      const limit = Number(req.body?.limit) > 0 ? Number(req.body.limit) : 20;
      const stocks = await recommendStocks({ limit, strategy });
      return res.json({
        message: `Recommended ${stocks.length} stocks (${strategy})`,
        strategy,
        shortlisted: stocks,
      });
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  };

  const handlePrepareData = (defaultStrategy = 'strategy1') => async (req, res) => {
    try {
      const strategy = req.body?.strategy || defaultStrategy;
      let { tokens, exchangeType = 1, mode = 2 } = req.body || {};

      if (!Array.isArray(tokens) || tokens.length === 0) {
        const shortlisted = await getTodayShortlisted(strategy);
        tokens = [...new Set(shortlisted.map((s) => String(s.token)).filter(Boolean))];
      }

      if (!tokens || tokens.length === 0) {
        const label = strategy === 'strategy2' ? 'Recommend 2' : 'Recommend Stocks';
        return res.status(400).json({
          error: `No shortlisted stocks found for today (${strategy}). Click '${label}' first.`,
        });
      }

      const result = await dataLoaderClient.startStream({ tokens, exchangeType, mode });
      return res.json({ ...result, strategy });
    } catch (error) {
      return res.status(error.statusCode || 500).json({ error: error.message });
    }
  };

  const handleStartTrades = (defaultStrategy = 'strategy1') => async (req, res) => {
    try {
      const strategy = req.body?.strategy || defaultStrategy;
      const result = await tradeEngine.startTrades({
        tokens: req.body?.tokens,
        strategy,
      });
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
      const [wallet, shortlisted, shortlisted2, trades] = await Promise.all([
        Wallet.get(),
        getTodayShortlisted('strategy1'),
        getTodayShortlisted('strategy2'),
        Trade.findAll({ limit: 100 }),
      ]);

      const tokensToFetch = [
        ...new Set([
          ...shortlisted.map((s) => String(s.token)),
          ...shortlisted2.map((s) => String(s.token)),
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
        shortlisted2,
        trades,
        liveTicks,
        streamStatus,
        recommendStatus: getRecommendStatus('strategy1'),
        recommendStatus2: getRecommendStatus('strategy2'),
        schedulerStatus: marketScheduler.getSchedulerStatus(),
      });
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/shortlisted', async (req, res) => {
    try {
      const strategy = req.query?.strategy || 'strategy1';
      const stocks = await getTodayShortlisted(strategy);
      res.json(stocks);
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/recommend', handleRecommend('strategy1'));
  app.post('/api/recommend-2', handleRecommend('strategy2'));

  app.post('/api/prepare-data', handlePrepareData('strategy1'));
  app.post('/api/prepare-2', handlePrepareData('strategy2'));
  app.post('/api/stream/start', handlePrepareData('strategy1'));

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

  app.post('/api/scheduler/toggle', (req, res) => {
    const current = marketScheduler.getSchedulerStatus();
    const next =
      typeof req.body?.enabled === 'boolean' ? req.body.enabled : !current.enabled;
    return res.json({ schedulerStatus: marketScheduler.setSchedulerEnabled(next) });
  });

  const handleRunPipeline = (defaultStrategy = 'all') => (req, res) => {
    const status = marketScheduler.getSchedulerStatus();
    if (status.running) {
      return res.status(409).json({ error: 'Pipeline is already running' });
    }
    const strategy = req.body?.strategy || defaultStrategy;
    marketScheduler.runFullTradingPipeline({ strategy }).catch(() => {});
    return res.json({
      message: `Full pipeline started (${strategy})`,
      schedulerStatus: marketScheduler.getSchedulerStatus(),
    });
  };

  app.post('/api/scheduler/run-now', handleRunPipeline('all'));
  app.post('/api/scheduler/run-now-1', handleRunPipeline('strategy1'));
  app.post('/api/scheduler/run-now-2', handleRunPipeline('strategy2'));

  const summarizeDailyPnl = (dailyPnl) => {
    const closedTrades = dailyPnl.reduce((sum, d) => sum + d.closedTrades, 0);
    const winningTrades = dailyPnl.reduce((sum, d) => sum + d.winningTrades, 0);
    const losingTrades = dailyPnl.reduce((sum, d) => sum + d.losingTrades, 0);
    const totalTrades = dailyPnl.reduce((sum, d) => sum + d.totalTrades, 0);
    const totalRealizedPnl = Number(
      dailyPnl.reduce((sum, d) => sum + d.realizedPnl, 0).toFixed(2)
    );

    let bestDay = null;
    let worstDay = null;
    for (const day of dailyPnl) {
      if (day.closedTrades === 0) continue;
      if (!bestDay || day.realizedPnl > bestDay.realizedPnl) bestDay = day;
      if (!worstDay || day.realizedPnl < worstDay.realizedPnl) worstDay = day;
    }

    return {
      totalTrades,
      closedTrades,
      winningTrades,
      losingTrades,
      winRate: closedTrades > 0 ? Number(((winningTrades / closedTrades) * 100).toFixed(1)) : 0,
      totalRealizedPnl,
      bestDay,
      worstDay,
    };
  };

  app.get('/api/trades/history', async (req, res) => {
    try {
      const { from, to, status, symbol, strategy, limit } = req.query || {};
      const [trades, dailyPnl, dailyPnlS1, dailyPnlS2] = await Promise.all([
        Trade.getHistory({ fromDate: from, toDate: to, status, symbol, strategy, limit }),
        Trade.getDailyPnl({ fromDate: from, toDate: to, symbol, strategy }),
        Trade.getDailyPnl({ fromDate: from, toDate: to, symbol, strategy: 'strategy1' }),
        Trade.getDailyPnl({ fromDate: from, toDate: to, symbol, strategy: 'strategy2' }),
      ]);

      return res.json({
        trades,
        dailyPnl,
        summary: summarizeDailyPnl(dailyPnl),
        byStrategy: {
          strategy1: {
            summary: summarizeDailyPnl(dailyPnlS1),
            dailyPnl: dailyPnlS1,
          },
          strategy2: {
            summary: summarizeDailyPnl(dailyPnlS2),
            dailyPnl: dailyPnlS2,
          },
        },
      });
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/trades/start', handleStartTrades('strategy1'));
  app.post('/api/trades/start-2', handleStartTrades('strategy2'));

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
  const { startScheduler } = require('./services/marketScheduler');

  registerRoutes();
  await initDB();
  await initTradeMonitor();
  startScheduler();

  const PORT = process.env.PORT || 3001;
  app.listen(PORT, () => {
    console.log(`Backend server running on http://localhost:${PORT}`);
  });
};

startServer().catch((error) => {
  console.error('Failed to start backend server:', error);
  process.exit(1);
});
