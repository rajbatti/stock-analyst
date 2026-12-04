import React from 'react';

const formatRemaining = (expiresAt, nowMs) => {
  const diffSec = Math.max(0, Math.floor((new Date(expiresAt).getTime() - nowMs) / 1000));
  const mins = String(Math.floor(diffSec / 60)).padStart(2, '0');
  const secs = String(diffSec % 60).padStart(2, '0');
  return `${mins}:${secs}`;
};

const getReasonBadge = (trade) => {
  if (trade.status === 'OPEN') {
    return <span className="badge badge-pending">OPEN</span>;
  }
  if (trade.sellReason === 'TARGET_0_5PCT') {
    return <span className="badge badge-buy">TARGET +0.5%</span>;
  }
  if (trade.sellReason === 'TARGET_1PCT') {
    return <span className="badge badge-buy">TARGET +1%</span>;
  }
  if (trade.sellReason === 'TIMEOUT_10M') {
    return <span className="badge badge-sell">10M TIMEOUT</span>;
  }
  return <span className="badge badge-sell">{trade.sellReason || 'CLOSED'}</span>;
};

const TradesTable = ({ trades = [], liveTicks = {}, nowMs, onSellTrade, busyAction }) => {
  if (!trades || trades.length === 0) {
    return (
      <div className="empty-state">
        No paper trades yet. Recommend stocks, run <strong>2. Prepare Data</strong>, then click{' '}
        <strong>3. Start Trade</strong>.
      </div>
    );
  }

  return (
    <div style={{ overflowX: 'auto' }}>
      <table>
        <thead>
          <tr>
            <th>Symbol</th>
            <th>Strategy</th>
            <th>Qty</th>
            <th>Buy</th>
            <th>Target (+0.5%)</th>
            <th>Current / Exit</th>
            <th>P&amp;L</th>
            <th>Timer</th>
            <th>Status</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          {trades.map((trade) => {
            const isOpen = trade.status === 'OPEN';
            const liveTick = liveTicks[String(trade.token)];
            const currentPrice = isOpen
              ? liveTick?.ltp ?? trade.buyPrice
              : trade.sellPrice ?? trade.buyPrice;

            const pnlValue = isOpen
              ? (currentPrice - trade.buyPrice) * trade.quantity
              : trade.pnl ?? 0;
            const pnlPct = trade.investedAmount > 0 ? (pnlValue / trade.investedAmount) * 100 : 0;
            const pnlClass = pnlValue >= 0 ? 'text-success' : 'text-danger';

            return (
              <tr key={trade.id}>
                <td style={{ fontWeight: 600 }}>{trade.symbol}</td>
                <td>
                  <span className="badge" style={{ background: 'rgba(99, 102, 241, 0.14)', color: '#a5b4fc' }}>
                    {trade.strategy === 'strategy2' ? 'S2' : 'S1'}
                  </span>
                </td>
                <td>{trade.quantity}</td>
                <td>₹{Number(trade.buyPrice).toFixed(2)}</td>
                <td>₹{Number(trade.targetPrice).toFixed(2)}</td>
                <td>₹{Number(currentPrice).toFixed(2)}</td>
                <td className={pnlClass} style={{ fontWeight: 600 }}>
                  {pnlValue >= 0 ? '+' : ''}₹{pnlValue.toFixed(2)} ({pnlPct >= 0 ? '+' : ''}
                  {pnlPct.toFixed(2)}%)
                </td>
                <td style={{ fontVariantNumeric: 'tabular-nums' }}>
                  {isOpen ? formatRemaining(trade.expiresAt, nowMs) : '—'}
                </td>
                <td>{getReasonBadge(trade)}</td>
                <td>
                  {isOpen ? (
                    <button
                      className="btn btn-sm btn-danger"
                      disabled={busyAction !== null}
                      onClick={() => onSellTrade(trade.id)}
                    >
                      Sell
                    </button>
                  ) : (
                    <span style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>Done</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

export default TradesTable;
