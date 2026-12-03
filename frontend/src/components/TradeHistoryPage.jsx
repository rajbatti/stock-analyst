import React, { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import { Calendar, BarChart3, Award, RefreshCw, History, X } from 'lucide-react';

const API_URL = '/api';

const formatInr = (val) =>
  `₹${Number(val || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const formatIstTime = (isoStr) => {
  if (!isoStr) return '—';
  return new Date(isoStr).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
};

const formatDuration = (buyTime, sellTime) => {
  if (!buyTime || !sellTime) return '—';
  const sec = Math.max(0, Math.round((new Date(sellTime) - new Date(buyTime)) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${String(s).padStart(2, '0')}s`;
};

const getReasonBadge = (trade) => {
  if (trade.status === 'OPEN') {
    return <span className="badge badge-pending">OPEN</span>;
  }
  if (trade.sellReason === 'TARGET_1PCT') {
    return <span className="badge badge-buy">TARGET +1%</span>;
  }
  if (trade.sellReason === 'TIMEOUT_10M') {
    return <span className="badge badge-sell">10M TIMEOUT</span>;
  }
  return <span className="badge badge-sell">{trade.sellReason || 'CLOSED'}</span>;
};

const TradeHistoryPage = () => {
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [status, setStatus] = useState('');
  const [symbol, setSymbol] = useState('');
  const [selectedDay, setSelectedDay] = useState('');

  const [data, setData] = useState({
    trades: [],
    dailyPnl: [],
    summary: {
      totalTrades: 0,
      closedTrades: 0,
      winningTrades: 0,
      losingTrades: 0,
      winRate: 0,
      totalRealizedPnl: 0,
      bestDay: null,
      worstDay: null,
    },
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const fetchHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = {};
      if (selectedDay) {
        params.from = selectedDay;
        params.to = selectedDay;
      } else {
        if (fromDate) params.from = fromDate;
        if (toDate) params.to = toDate;
      }
      if (status) params.status = status;
      if (symbol.trim()) params.symbol = symbol.trim();

      const res = await axios.get(`${API_URL}/trades/history`, { params });
      setData(res.data);
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Failed to load trade history');
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, status, symbol, selectedDay]);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  const resetFilters = () => {
    setFromDate('');
    setToDate('');
    setStatus('');
    setSymbol('');
    setSelectedDay('');
  };

  const { summary, dailyPnl, trades } = data;
  const pnlClass = summary.totalRealizedPnl >= 0 ? 'text-success' : 'text-danger';

  return (
    <div>
      <section className="wallet-strip">
        <div className="stat-card">
          <span className="stat-label">
            <BarChart3 size={15} /> Total Realized P&amp;L
          </span>
          <strong className={`stat-value ${pnlClass}`}>
            {summary.totalRealizedPnl >= 0 ? '+' : ''}
            {formatInr(summary.totalRealizedPnl)}
          </strong>
        </div>

        <div className="stat-card">
          <span className="stat-label">
            <Award size={15} /> Win Rate
          </span>
          <strong className="stat-value">
            {summary.winRate}%{' '}
            <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', fontWeight: 500 }}>
              ({summary.winningTrades}W / {summary.losingTrades}L)
            </span>
          </strong>
        </div>

        <div className="stat-card">
          <span className="stat-label">
            <History size={15} /> Closed / Total Trades
          </span>
          <strong className="stat-value">
            {summary.closedTrades} / {summary.totalTrades}
          </strong>
        </div>

        <div className="stat-card">
          <span className="stat-label">
            <Calendar size={15} /> Best Day
          </span>
          <strong className="stat-value text-success" style={{ fontSize: '1.15rem' }}>
            {summary.bestDay
              ? `${summary.bestDay.realizedPnl >= 0 ? '+' : ''}${formatInr(summary.bestDay.realizedPnl)} (${summary.bestDay.date})`
              : '—'}
          </strong>
        </div>
      </section>

      <section className="card" style={{ marginBottom: '1.5rem' }}>
        <div className="filters-bar">
          <label className="filter-field">
            <span>From</span>
            <input
              type="date"
              value={selectedDay || fromDate}
              onChange={(e) => {
                setSelectedDay('');
                setFromDate(e.target.value);
              }}
            />
          </label>
          <label className="filter-field">
            <span>To</span>
            <input
              type="date"
              value={selectedDay || toDate}
              onChange={(e) => {
                setSelectedDay('');
                setToDate(e.target.value);
              }}
            />
          </label>
          <label className="filter-field">
            <span>Status</span>
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All</option>
              <option value="CLOSED">CLOSED</option>
              <option value="OPEN">OPEN</option>
            </select>
          </label>
          <label className="filter-field">
            <span>Symbol</span>
            <input
              type="text"
              placeholder="e.g. SAIL"
              value={symbol}
              onChange={(e) => setSymbol(e.target.value)}
            />
          </label>
          <button className="btn btn-primary" onClick={fetchHistory} disabled={loading}>
            <RefreshCw size={15} /> {loading ? 'Loading...' : 'Refresh'}
          </button>
          <button className="btn btn-outline" onClick={resetFilters}>
            <X size={15} /> Reset
          </button>
        </div>
        {selectedDay && (
          <div className="notice notice-success" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>Filtered to day: <strong>{selectedDay}</strong></span>
            <button className="btn btn-sm btn-outline" onClick={() => setSelectedDay('')}>
              Show All Days
            </button>
          </div>
        )}
        {error && <div className="notice notice-error">{error}</div>}
      </section>

      <main className="grid-stack">
        <section className="card">
          <div className="card-header">
            <Calendar size={22} />
            <h2>Day-Wise P&amp;L (IST)</h2>
          </div>
          {dailyPnl.length === 0 ? (
            <div className="empty-state">No day-wise P&amp;L data yet. Complete a trade to see daily performance.</div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Trades</th>
                    <th>Wins / Losses</th>
                    <th>Win Rate</th>
                    <th>+1% / 10m</th>
                    <th>Invested</th>
                    <th>Day P&amp;L</th>
                    <th>ROI %</th>
                  </tr>
                </thead>
                <tbody>
                  {dailyPnl.map((day) => {
                    const dayPnlClass = day.realizedPnl >= 0 ? 'text-success' : 'text-danger';
                    const isSelected = selectedDay === day.date;
                    return (
                      <tr
                        key={day.date}
                        onClick={() => setSelectedDay(isSelected ? '' : day.date)}
                        style={{
                          cursor: 'pointer',
                          backgroundColor: isSelected ? 'rgba(59, 130, 246, 0.12)' : undefined,
                        }}
                        title="Click to filter trade history for this date"
                      >
                        <td style={{ fontWeight: 600 }}>{day.date}</td>
                        <td>
                          {day.closedTrades} closed
                          {day.openTrades > 0 ? ` (${day.openTrades} open)` : ''}
                        </td>
                        <td>
                          <span className="text-success">{day.winningTrades}W</span> /{' '}
                          <span className="text-danger">{day.losingTrades}L</span>
                        </td>
                        <td>{day.winRate}%</td>
                        <td>
                          {day.targetHits} / {day.timeouts}
                        </td>
                        <td>{formatInr(day.totalInvested)}</td>
                        <td className={dayPnlClass} style={{ fontWeight: 700 }}>
                          {day.realizedPnl >= 0 ? '+' : ''}
                          {formatInr(day.realizedPnl)}
                        </td>
                        <td className={dayPnlClass}>
                          {day.roiPct >= 0 ? '+' : ''}
                          {day.roiPct}%
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="card">
          <div className="card-header">
            <History size={22} />
            <h2>Trade History ({trades.length})</h2>
          </div>
          {trades.length === 0 ? (
            <div className="empty-state">No trades match your current filters.</div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table>
                <thead>
                  <tr>
                    <th>Buy Time (IST)</th>
                    <th>Sell Time (IST)</th>
                    <th>Symbol</th>
                    <th>Qty</th>
                    <th>Buy</th>
                    <th>Sell</th>
                    <th>Invested</th>
                    <th>P&amp;L</th>
                    <th>Duration</th>
                    <th>Exit</th>
                  </tr>
                </thead>
                <tbody>
                  {trades.map((trade) => {
                    const pnlVal = trade.pnl ?? 0;
                    const pnlPct =
                      trade.investedAmount > 0 ? (pnlVal / trade.investedAmount) * 100 : 0;
                    const tradePnlClass = pnlVal >= 0 ? 'text-success' : 'text-danger';
                    return (
                      <tr key={trade.id}>
                        <td style={{ fontSize: '0.85rem' }}>{formatIstTime(trade.buyTime)}</td>
                        <td style={{ fontSize: '0.85rem' }}>{formatIstTime(trade.sellTime)}</td>
                        <td style={{ fontWeight: 600 }}>{trade.symbol}</td>
                        <td>{trade.quantity}</td>
                        <td>₹{Number(trade.buyPrice).toFixed(2)}</td>
                        <td>
                          {trade.sellPrice !== null ? `₹${Number(trade.sellPrice).toFixed(2)}` : '—'}
                        </td>
                        <td>{formatInr(trade.investedAmount)}</td>
                        <td className={trade.status === 'OPEN' ? '' : tradePnlClass} style={{ fontWeight: 600 }}>
                          {trade.status === 'OPEN'
                            ? '—'
                            : `${pnlVal >= 0 ? '+' : ''}₹${pnlVal.toFixed(2)} (${pnlPct >= 0 ? '+' : ''}${pnlPct.toFixed(2)}%)`}
                        </td>
                        <td style={{ fontSize: '0.85rem' }}>
                          {formatDuration(trade.buyTime, trade.sellTime)}
                        </td>
                        <td>{getReasonBadge(trade)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </div>
  );
};

export default TradeHistoryPage;
