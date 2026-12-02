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
  const { ShortlistedStock } = require('./db/models');
  const { run10PMJob } = require('./cron/jobs');
  const dataLoaderClient = require('./services/dataLoaderClient');

  // API Endpoints
  app.get('/api/shortlisted', async (req, res) => {
    try {
      const today = new Date().toISOString().split('T')[0];
      const stocks = await ShortlistedStock.find({ date: today })
        .sort({ dropPercentage: -1 });
      res.json(stocks);
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/status', (req, res) => {
    res.json({ status: 'running', serverTime: new Date() });
  });

  app.post('/api/trigger-10pm', (req, res) => {
    run10PMJob().catch(console.error);
    res.json({ message: '10 PM job triggered manually' });
  });

  app.post('/api/stream/start', async (req, res) => {
    try {
      let { tokens, exchangeType = 1, mode = 2 } = req.body || {};

      if (!Array.isArray(tokens) || tokens.length === 0) {
        const today = new Date().toISOString().split('T')[0];
        const shortlisted = await ShortlistedStock.find({ date: today }).sort({ dropPercentage: -1 });
        tokens = [...new Set(shortlisted.map((s) => String(s.token)).filter(Boolean))];
      }

      if (!tokens || tokens.length === 0) {
        return res.status(400).json({
          error: 'No tokens provided and no shortlisted stocks found for today',
        });
      }

      const result = await dataLoaderClient.startStream({ tokens, exchangeType, mode });
      return res.json(result);
    } catch (error) {
      return res.status(error.statusCode || 500).json({ error: error.message });
    }
  });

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
  const { scheduleJobs } = require('./cron/jobs');

  registerRoutes();
  await initDB();

  // Initialize cron jobs
  scheduleJobs();

  const PORT = process.env.PORT || 3001;
  app.listen(PORT, () => {
    console.log(`Backend server running on http://localhost:${PORT}`);
  });
};

startServer().catch((error) => {
  console.error('Failed to start backend server:', error);
  process.exit(1);
});
