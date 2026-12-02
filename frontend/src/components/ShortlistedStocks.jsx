import React from 'react';

const ShortlistedStocks = ({ stocks }) => {
  if (!stocks || stocks.length === 0) {
    return <div className="empty-state">No stocks shortlisted for today yet. (Runs at 10 PM)</div>;
  }

  return (
    <div style={{ overflowX: 'auto' }}>
      <table>
        <thead>
          <tr>
            <th>Symbol</th>
            <th>Drop %</th>
            <th>Rec. Days</th>
            <th>LTP</th>
          </tr>
        </thead>
        <tbody>
          {stocks.map((stock) => (
            <tr key={stock.id}>
              <td style={{ fontWeight: 600 }}>{stock.symbol}</td>
              <td className="text-danger">-{stock.dropPercentage.toFixed(2)}%</td>
              <td>{stock.recoveryTimeDays === 999 ? 'N/A' : stock.recoveryTimeDays.toFixed(1)}</td>
              <td>₹{stock.lastPrice.toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

export default ShortlistedStocks;
