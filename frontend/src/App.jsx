import React, { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import {
  Activity,
  TrendingUp,
  Wallet,
  Play,
  Square,
  RefreshCw,
  Search,
  DollarSign,
  History,
  LayoutDashboard,
  Clock,
  Zap,
} from 'lucide-react';
import ShortlistedStocks from './components/ShortlistedStocks';
import TradesTable from './components/TradesTable';
import TradeHistoryPage from './components/TradeHistoryPage';

const API_URL = '/api';

const formatInr = (val) =>
  `₹${Number(val || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

function App() {
  const [state, setState] = useState({
    wallet: { initialBalance: 100000, balance: 100000 },
    shortlisted: [],
    shortlisted2: [],
    trades: [],
    liveTicks: {},
    streamStatus: { state: 'stopped', ticks_produced: 0, ticks_consumed: 0, subscribed_tokens: [] },
    recommendStatus: { running: false },
    recommendStatus2: { running: false },
    schedulerStatus: { enabled: true, running: false, stage: 'idle', schedule: '09:15 AM IST (Mon-Fri)' },
  });
  const [backendOnline, setBackendOnline] = useState(false);
  const [busyAction, setBusyAction] = useState(null);
  const [notice, setNotice] = useState(null);
  const [nowMs, setNowMs] = useState(Date.now());
  const [page, setPage] = useState(() =>
    window.location.pathname === '/history' ? 'history' : 'desk'
  );

  useEffect(() => {
    const onPopState = () => {
      setPage(window.location.pathname === '/history' ? 'history' : 'desk');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = (target) => {
    const targetPath = target === 'history' ? '/history' : '/';
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    setPage(target);
  };

  const fetchState = useCallback(async () => {
    try {
      const res = await axios.get(`${API_URL}/state`);
      setState(res.data);
      setBackendOnline(true);
    } catch (error) {
      console.error('Error fetching state:', error);
      setBackendOnline(false);
    }
  }, []);

  useEffect(() => {
    fetchState();
    const poll = setInterval(fetchState, 2000);
    const clock = setInterval(() => setNowMs(Date.now()), 1000);
    return () => {
      clearInterval(poll);
      clearInterval(clock);
    };
  }, [fetchState]);

  const runAction = async (actionKey, fn, successMsg) => {
    setBusyAction(actionKey);
    setNotice(null);
    try {
      const res = await fn();
      await fetchState();
      setNotice({
        type: 'success',
        text: typeof successMsg === 'function' ? successMsg(res.data) : successMsg,
      });
    } catch (error) {
      const msg = error.response?.data?.error || error.message || 'Action failed';
      setNotice({ type: 'error', text: msg });
    } finally {
      setBusyAction(null);
    }
  };

  const openTrades = state.trades.filter((t) => t.status === 'OPEN');
  const closedTrades = state.trades.filter((t) => t.status !== 'OPEN');
  const investedAmount = openTrades.reduce((sum, t) => sum + Number(t.investedAmount || 0), 0);
  const realizedPnlS1 = closedTrades
    .filter((t) => t.strategy !== 'strategy2')
    .reduce((sum, t) => sum + Number(t.pnl || 0), 0);
  const realizedPnlS2 = closedTrades
    .filter((t) => t.strategy === 'strategy2')
    .reduce((sum, t) => sum + Number(t.pnl || 0), 0);
  const realizedPnl = realizedPnlS1 + realizedPnlS2;
  const streamRunning = state.streamStatus?.state === 'running' || state.streamStatus?.state === 'starting';

  return (
    <div className="container">
      <header>
        <div>
          <h1>AlgoBot Pro</h1>
          <p style={{ color: 'var(--text-secondary)', marginTop: '0.35rem' }}>
            Manual Paper Trading (SmartAPI → Kafka → Redis → PostgreSQL)
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <div className="status-badge">
            <div
              className="dot"
              style={{ backgroundColor: backendOnline ? 'var(--success)' : 'var(--danger)' }}
            />
            {backendOnline ? 'Backend Online' : 'Backend Offline'}
          </div>
          <div
            className="status-badge"
            style={{
              background: streamRunning ? 'rgba(59, 130, 246, 0.12)' : 'rgba(148, 163, 184, 0.1)',
              color: streamRunning ? '#60a5fa' : 'var(--text-secondary)',
              borderColor: streamRunning ? 'rgba(59, 130, 246, 0.25)' : 'var(--border)',
            }}
          >
            <Activity size={14} />
            Stream: {state.streamStatus?.state || 'stopped'} ({state.streamStatus?.ticks_consumed || 0} ticks)
          </div>
          <div
            className="status-badge"
            style={{
              background: state.schedulerStatus?.enabled
                ? 'rgba(16, 185, 129, 0.1)'
                : 'rgba(148, 163, 184, 0.1)',
              color: state.schedulerStatus?.enabled ? 'var(--success)' : 'var(--text-secondary)',
              borderColor: state.schedulerStatus?.enabled
                ? 'rgba(16, 185, 129, 0.25)'
                : 'var(--border)',
            }}
          >
            <Clock size={14} />
            {state.schedulerStatus?.running
              ? `Auto Pipeline: ${state.schedulerStatus.stage}`
              : `Auto 09:15 IST: ${state.schedulerStatus?.enabled ? 'ON' : 'OFF'}`}
          </div>
        </div>
      </header>

      <nav className="page-tabs">
        <button
          className={`tab-btn ${page === 'desk' ? 'active' : ''}`}
          onClick={() => navigate('desk')}
        >
          <LayoutDashboard size={16} /> Trading Desk
        </button>
        <button
          className={`tab-btn ${page === 'history' ? 'active' : ''}`}
          onClick={() => navigate('history')}
        >
          <History size={16} /> Trade History &amp; Day-Wise P&amp;L
        </button>
      </nav>

      {page === 'history' ? (
        <TradeHistoryPage />
      ) : (
        <>

      <section className="wallet-strip">
        <div className="stat-card">
          <span className="stat-label">
            <Wallet size={15} /> Available Wallet
          </span>
          <strong className="stat-value">{formatInr(state.wallet?.balance)}</strong>
        </div>
        <div className="stat-card">
          <span className="stat-label">
            <DollarSign size={15} /> Invested (Open)
          </span>
          <strong className="stat-value">{formatInr(investedAmount)}</strong>
        </div>
        <div className="stat-card">
          <span className="stat-label">
            <TrendingUp size={15} /> Realized P&amp;L (S1 / S2)
          </span>
          <strong className={`stat-value ${realizedPnl >= 0 ? 'text-success' : 'text-danger'}`}>
            {realizedPnl >= 0 ? '+' : ''}
            {formatInr(realizedPnl)}
          </strong>
          <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
            S1: {realizedPnlS1 >= 0 ? '+' : ''}{formatInr(realizedPnlS1)} | S2: {realizedPnlS2 >= 0 ? '+' : ''}{formatInr(realizedPnlS2)}
          </span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Open / Total Trades</span>
          <strong className="stat-value">
            {openTrades.length} / {state.trades.length}
          </strong>
        </div>
      </section>

      <section className="card" style={{ marginBottom: '1.5rem' }}>
        <div style={{ marginBottom: '0.65rem', fontSize: '0.82rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
          STRATEGY 1 — Open &gt; Prev Close &amp; Current &gt; Open
        </div>
        <div className="controls-bar" style={{ marginBottom: '1rem' }}>
          <button
            className="btn btn-primary"
            disabled={busyAction !== null}
            onClick={() =>
              runAction(
                'recommend',
                () => axios.post(`${API_URL}/recommend`),
                (data) => data.message || 'Stocks recommended'
              )
            }
          >
            <Search size={16} />
            {busyAction === 'recommend' ? 'Screening...' : '1. Recommend Stocks'}
          </button>

          <button
            className="btn btn-secondary"
            disabled={busyAction !== null || state.shortlisted.length === 0}
            onClick={() =>
              runAction(
                'prepare',
                () => axios.post(`${API_URL}/prepare-data`),
                (data) =>
                  `Streaming started for ${data.subscribed_tokens?.length || 0} tokens to Redis via Kafka`
              )
            }
          >
            <Play size={16} />
            {busyAction === 'prepare' ? 'Starting Stream...' : '2. Prepare Data'}
          </button>

          <button
            className="btn btn-success"
            disabled={busyAction !== null || state.shortlisted.length === 0}
            onClick={() =>
              runAction(
                'trade',
                () => axios.post(`${API_URL}/trades/start`),
                (data) =>
                  `Opened ${data.trades?.length || 0} Strategy 1 paper trade(s) (+0.5% / 10m)`
              )
            }
          >
            <TrendingUp size={16} />
            {busyAction === 'trade' ? 'Buying...' : '3. Start Trade'}
          </button>

          <button
            className="btn btn-outline"
            disabled={busyAction !== null || state.schedulerStatus?.running}
            onClick={() =>
              runAction(
                'run-now-1',
                () => axios.post(`${API_URL}/scheduler/run-now-1`),
                (data) => data.message || 'Strategy 1 full pipeline started'
              )
            }
          >
            <Zap size={15} /> Run Pipeline 1
          </button>
        </div>

        <div style={{ marginBottom: '0.65rem', fontSize: '0.82rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
          STRATEGY 2 — Open &gt; Prev Close (Any Current Price)
        </div>
        <div className="controls-bar" style={{ marginBottom: '1rem' }}>
          <button
            className="btn btn-primary"
            disabled={busyAction !== null}
            onClick={() =>
              runAction(
                'recommend-2',
                () => axios.post(`${API_URL}/recommend-2`),
                (data) => data.message || 'Strategy 2 stocks recommended'
              )
            }
          >
            <Search size={16} />
            {busyAction === 'recommend-2' ? 'Screening 2...' : '1. Recommend 2'}
          </button>

          <button
            className="btn btn-secondary"
            disabled={busyAction !== null || (state.shortlisted2 || []).length === 0}
            onClick={() =>
              runAction(
                'prepare-2',
                () => axios.post(`${API_URL}/prepare-2`),
                (data) =>
                  `Streaming started for ${data.subscribed_tokens?.length || 0} tokens (Strategy 2)`
              )
            }
          >
            <Play size={16} />
            {busyAction === 'prepare-2' ? 'Starting Stream 2...' : '2. Prepare 2'}
          </button>

          <button
            className="btn btn-success"
            disabled={busyAction !== null || (state.shortlisted2 || []).length === 0}
            onClick={() =>
              runAction(
                'trade-2',
                () => axios.post(`${API_URL}/trades/start-2`),
                (data) =>
                  `Opened ${data.trades?.length || 0} Strategy 2 paper trade(s) (+0.5% / 10m)`
              )
            }
          >
            <TrendingUp size={16} />
            {busyAction === 'trade-2' ? 'Buying 2...' : '3. Start Trade 2'}
          </button>

          <button
            className="btn btn-outline"
            disabled={busyAction !== null || state.schedulerStatus?.running}
            onClick={() =>
              runAction(
                'run-now-2',
                () => axios.post(`${API_URL}/scheduler/run-now-2`),
                (data) => data.message || 'Strategy 2 full pipeline started'
              )
            }
          >
            <Zap size={15} /> Run Pipeline 2
          </button>
        </div>

        <div className="controls-bar">

          {streamRunning && (
            <button
              className="btn btn-outline"
              disabled={busyAction !== null}
              onClick={() =>
                runAction(
                  'stop-stream',
                  () => axios.post(`${API_URL}/stream/stop`),
                  'Live data stream stopped'
                )
              }
            >
              <Square size={15} /> Stop Stream
            </button>
          )}

          {openTrades.length > 0 && (
            <button
              className="btn btn-danger"
              disabled={busyAction !== null}
              onClick={() =>
                runAction(
                  'close-all',
                  () => axios.post(`${API_URL}/trades/close-all`),
                  (data) => `Closed ${data.closed?.length || 0} open trade(s)`
                )
              }
            >
              Close All Open
            </button>
          )}

          <button
            className="btn btn-outline"
            disabled={busyAction !== null}
            onClick={() =>
              runAction(
                'reset',
                () => axios.post(`${API_URL}/wallet/reset`, { clearTrades: openTrades.length === 0 }),
                'Wallet reset to ₹1,00,000.00'
              )
            }
          >
            <RefreshCw size={15} /> Reset Wallet
          </button>

          <button
            className="btn btn-outline"
            disabled={busyAction !== null}
            onClick={() =>
              runAction(
                'toggle-scheduler',
                () => axios.post(`${API_URL}/scheduler/toggle`),
                (data) =>
                  `09:15 AM IST auto-schedule turned ${data.schedulerStatus?.enabled ? 'ON' : 'OFF'}`
              )
            }
          >
            <Clock size={15} />
            {state.schedulerStatus?.enabled ? 'Disable 09:15 Auto' : 'Enable 09:15 Auto'}
          </button>

          <button
            className="btn btn-secondary"
            disabled={busyAction !== null || state.schedulerStatus?.running}
            onClick={() =>
              runAction(
                'run-now',
                () => axios.post(`${API_URL}/scheduler/run-now`),
                (data) => data.message || 'Full auto pipeline started'
              )
            }
          >
            <Zap size={15} />
            {state.schedulerStatus?.running
              ? `Running (${state.schedulerStatus.stage})...`
              : 'Run Both Pipelines Now'}
          </button>
        </div>

        {state.schedulerStatus?.lastError && (
          <div className="notice notice-error">
            Scheduler error: {state.schedulerStatus.lastError}
          </div>
        )}

        {notice && (
          <div className={`notice ${notice.type === 'error' ? 'notice-error' : 'notice-success'}`}>
            {notice.text}
          </div>
        )}
      </section>

      <main className="grid-stack">
        <section className="card">
          <div className="card-header">
            <TrendingUp size={22} />
            <h2>Recommended Stocks — Strategy 1 ({state.shortlisted.length})</h2>
          </div>
          <ShortlistedStocks stocks={state.shortlisted} liveTicks={state.liveTicks} />
        </section>

        <section className="card">
          <div className="card-header">
            <TrendingUp size={22} />
            <h2>Recommended Stocks 2 — Strategy 2 ({(state.shortlisted2 || []).length})</h2>
          </div>
          <ShortlistedStocks stocks={state.shortlisted2 || []} liveTicks={state.liveTicks} />
        </section>

        <section className="card">
          <div className="card-header">
            <Activity size={22} />
            <h2>Paper Trades (+0.5% Target / 10 Min Max Hold)</h2>
          </div>
          <TradesTable
            trades={state.trades}
            liveTicks={state.liveTicks}
            nowMs={nowMs}
            busyAction={busyAction}
            onSellTrade={(id) =>
              runAction(
                `sell-${id}`,
                () => axios.post(`${API_URL}/trades/${id}/sell`),
                (data) => `Sold ${data.trade?.symbol} @ ₹${data.trade?.sellPrice}`
              )
            }
          />
        </section>
      </main>
        </>
      )}
    </div>
  );
}

export default App;
