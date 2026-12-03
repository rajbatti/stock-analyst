import React from 'react';

const ShortlistedStocks = ({ stocks, liveTicks = {} }) => {
  if (!stocks || stocks.length === 0) {
    return (
      <div className="empty-state">
        No stocks shortlisted for today yet. Click <strong>1. Recommend Stocks</strong> to screen midcaps.
      </div>
    );
  }

  return (
    <div style={{ overflowX: 'auto' }}>
      <table>
        <thead>
          <tr>
            <th>Symbol</th>
            <th>Token</th>
            <th>Drop %</th>
            <th>Rec. Days</th>
            <th>Screened</th>
            <th>Live Redis LTP</th>
          </tr>
        </thead>
        <tbody>
          {stocks.map((stock) => {
            const tick = liveTicks[String(stock.token)];
            const hasLive = tick && tick.ltp !== null && tick.ltp !== undefined;
            return (
              <tr key={stock.id || stock.token}>
                <td style={{ fontWeight: 600 }}>{stock.symbol}</td>
                <td style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>{stock.token}</td>
                <td className="text-danger">-{Number(stock.dropPercentage).toFixed(2)}%</td>
                <td>{stock.recoveryTimeDays === 999 ? 'N/A' : Number(stock.recoveryTimeDays).toFixed(1)}</td>
                <td>₹{Number(stock.lastPrice).toFixed(2)}</td>
                <td style={{ fontWeight: 600 }}>
                  {hasLive ? (
                    <span className="text-success">₹{Number(tick.ltp).toFixed(2)}</span>
                  ) : (
                    <span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Waiting...</span>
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

export default ShortlistedStocks;
