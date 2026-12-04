const { Pool } = require('pg');

const INITIAL_WALLET_BALANCE = 100000;

let pool = null;

const SORT_COLUMN_MAP = {
  dropPercentage: 'drop_percentage',
  recoveryTimeDays: 'recovery_time_days',
  timesRecovered: 'times_recovered',
  lastPrice: 'last_price',
  id: 'id',
};

const getPool = () => {
  if (!pool) {
    if (!process.env.POSTGRES_DSN) {
      throw new Error('POSTGRES_DSN environment variable is required');
    }
    pool = new Pool({
      connectionString: process.env.POSTGRES_DSN,
    });
  }
  return pool;
};

const setPool = (customPool) => {
  pool = customPool;
};

const closeDB = async () => {
  if (pool) {
    await pool.end();
    pool = null;
  }
};

const withTransaction = async (fn) => {
  const db = getPool();
  if (typeof db.connect !== 'function') {
    return fn(db);
  }
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

const mapShortlistedRow = (row) => ({
  id: row.id,
  symbol: row.symbol,
  token: row.token,
  strategy: row.strategy || 'strategy1',
  dropPercentage: Number(row.drop_percentage),
  recoveryTimeDays: Number(row.recovery_time_days),
  timesRecovered: Number(row.times_recovered),
  lastPrice: Number(row.last_price),
  date: typeof row.date === 'string' ? row.date.slice(0, 10) : row.date,
});

const mapWalletRow = (row) => ({
  id: row.id,
  initialBalance: Number(row.initial_balance),
  balance: Number(row.balance),
  updatedAt: row.updated_at,
});

const mapTradeRow = (row) => ({
  id: row.id,
  symbol: row.symbol,
  token: row.token,
  strategy: row.strategy || 'strategy1',
  quantity: Number(row.quantity),
  buyPrice: Number(row.buy_price),
  targetPrice: Number(row.target_price),
  investedAmount: Number(row.invested_amount),
  sellPrice: row.sell_price !== null && row.sell_price !== undefined ? Number(row.sell_price) : null,
  sellReason: row.sell_reason || null,
  pnl: row.pnl !== null && row.pnl !== undefined ? Number(row.pnl) : null,
  status: row.status,
  buyTime: row.buy_time,
  expiresAt: row.expires_at,
  sellTime: row.sell_time || null,
});

const initDB = async () => {
  const db = getPool();
  await db.query(`
    CREATE TABLE IF NOT EXISTS shortlisted_stocks (
      id SERIAL PRIMARY KEY,
      symbol TEXT NOT NULL,
      token TEXT NOT NULL,
      strategy TEXT NOT NULL DEFAULT 'strategy1',
      drop_percentage DOUBLE PRECISION NOT NULL,
      recovery_time_days DOUBLE PRECISION NOT NULL,
      times_recovered INTEGER NOT NULL,
      last_price DOUBLE PRECISION NOT NULL,
      date DATE NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await db.query(`
    ALTER TABLE shortlisted_stocks
      ADD COLUMN IF NOT EXISTS strategy TEXT NOT NULL DEFAULT 'strategy1';
  `);
  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_shortlisted_stocks_date
      ON shortlisted_stocks (date, strategy);
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS wallet (
      id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
      initial_balance DOUBLE PRECISION NOT NULL DEFAULT ${INITIAL_WALLET_BALANCE},
      balance DOUBLE PRECISION NOT NULL DEFAULT ${INITIAL_WALLET_BALANCE},
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await db.query(
    `INSERT INTO wallet (id, initial_balance, balance)
     VALUES (1, $1, $1)
     ON CONFLICT (id) DO NOTHING`,
    [INITIAL_WALLET_BALANCE]
  );

  await db.query(`
    CREATE TABLE IF NOT EXISTS trades (
      id SERIAL PRIMARY KEY,
      symbol TEXT NOT NULL,
      token TEXT NOT NULL,
      strategy TEXT NOT NULL DEFAULT 'strategy1',
      quantity INTEGER NOT NULL,
      buy_price DOUBLE PRECISION NOT NULL,
      target_price DOUBLE PRECISION NOT NULL,
      invested_amount DOUBLE PRECISION NOT NULL,
      sell_price DOUBLE PRECISION,
      sell_reason TEXT,
      pnl DOUBLE PRECISION,
      status TEXT NOT NULL DEFAULT 'OPEN',
      buy_time TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ NOT NULL,
      sell_time TIMESTAMPTZ
    );
  `);
  await db.query(`
    ALTER TABLE trades
      ADD COLUMN IF NOT EXISTS strategy TEXT NOT NULL DEFAULT 'strategy1';
  `);
  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_trades_status
      ON trades (status);
  `);
  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_trades_strategy
      ON trades (strategy);
  `);
  console.log('PostgreSQL DB ready (shortlisted_stocks, wallet, trades)');
};

const buildOrderClause = (sortObj) => {
  if (!sortObj || typeof sortObj !== 'object') {
    return 'ORDER BY id ASC';
  }
  const parts = [];
  for (const [key, dir] of Object.entries(sortObj)) {
    const col = SORT_COLUMN_MAP[key];
    if (col) {
      parts.push(`${col} ${dir === -1 ? 'DESC' : 'ASC'}`);
    }
  }
  return parts.length > 0 ? `ORDER BY ${parts.join(', ')}` : 'ORDER BY id ASC';
};

const ShortlistedStock = {
  find: (query = {}) => ({
    sort: async (sortObj) => {
      const db = getPool();
      const params = [];
      const conditions = [];
      if (query && query.date) {
        params.push(query.date);
        conditions.push(`date = $${params.length}`);
      }
      if (query && query.strategy) {
        params.push(query.strategy);
        conditions.push(`strategy = $${params.length}`);
      }
      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const orderClause = buildOrderClause(sortObj);
      const result = await db.query(
        `SELECT id, symbol, token, strategy, drop_percentage, recovery_time_days, times_recovered, last_price, date::text AS date
         FROM shortlisted_stocks
         ${whereClause}
         ${orderClause}`,
        params
      );
      return result.rows.map(mapShortlistedRow);
    },
  }),

  deleteMany: async (query = {}) => {
    const db = getPool();
    const params = [];
    const conditions = [];
    if (query && query.date) {
      params.push(query.date);
      conditions.push(`date = $${params.length}`);
    }
    if (query && query.strategy) {
      params.push(query.strategy);
      conditions.push(`strategy = $${params.length}`);
    }
    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    await db.query(`DELETE FROM shortlisted_stocks ${whereClause}`, params);
  },

  create: async (stockData) => {
    const db = getPool();
    const result = await db.query(
      `INSERT INTO shortlisted_stocks (
        symbol, token, strategy, drop_percentage, recovery_time_days, times_recovered, last_price, date
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      RETURNING id, symbol, token, strategy, drop_percentage, recovery_time_days, times_recovered, last_price, date::text AS date`,
      [
        stockData.symbol,
        String(stockData.token),
        stockData.strategy || 'strategy1',
        stockData.dropPercentage,
        stockData.recoveryTimeDays,
        stockData.timesRecovered,
        stockData.lastPrice,
        stockData.date,
      ]
    );
    return mapShortlistedRow(result.rows[0]);
  },
};

const Wallet = {
  get: async () => {
    const db = getPool();
    const res = await db.query(
      'SELECT id, initial_balance, balance, updated_at FROM wallet WHERE id = 1'
    );
    return res.rows[0] ? mapWalletRow(res.rows[0]) : null;
  },

  reset: async ({ initialBalance = INITIAL_WALLET_BALANCE, clearTrades = false } = {}) =>
    withTransaction(async (client) => {
      if (!clearTrades) {
        const openRes = await client.query(
          "SELECT COUNT(*)::int AS cnt FROM trades WHERE status = 'OPEN'"
        );
        if (openRes.rows[0].cnt > 0) {
          const err = new Error('Close all open trades before resetting the wallet');
          err.statusCode = 400;
          throw err;
        }
      } else {
        await client.query('DELETE FROM trades');
      }

      const res = await client.query(
        `INSERT INTO wallet (id, initial_balance, balance, updated_at)
         VALUES (1, $1, $1, NOW())
         ON CONFLICT (id) DO UPDATE
         SET initial_balance = EXCLUDED.initial_balance,
             balance = EXCLUDED.balance,
             updated_at = NOW()
         RETURNING id, initial_balance, balance, updated_at`,
        [initialBalance]
      );
      return mapWalletRow(res.rows[0]);
    }),
};

const Trade = {
  findAll: async ({ limit = 100 } = {}) => {
    const db = getPool();
    const res = await db.query(
      `SELECT * FROM trades ORDER BY buy_time DESC, id DESC LIMIT $1`,
      [limit]
    );
    return res.rows.map(mapTradeRow);
  },

  findOpen: async ({ strategy } = {}) => {
    const db = getPool();
    if (strategy) {
      const res = await db.query(
        `SELECT * FROM trades WHERE status = 'OPEN' AND strategy = $1 ORDER BY buy_time ASC, id ASC`,
        [strategy]
      );
      return res.rows.map(mapTradeRow);
    }
    const res = await db.query(
      `SELECT * FROM trades WHERE status = 'OPEN' ORDER BY buy_time ASC, id ASC`
    );
    return res.rows.map(mapTradeRow);
  },

  getHistory: async ({ fromDate, toDate, status, symbol, strategy, limit = 500 } = {}) => {
    const db = getPool();
    const conditions = [];
    const params = [];

    if (fromDate) {
      params.push(fromDate);
      conditions.push(`DATE(COALESCE(sell_time, buy_time) AT TIME ZONE 'Asia/Kolkata') >= $${params.length}`);
    }
    if (toDate) {
      params.push(toDate);
      conditions.push(`DATE(COALESCE(sell_time, buy_time) AT TIME ZONE 'Asia/Kolkata') <= $${params.length}`);
    }
    if (status && (status === 'OPEN' || status === 'CLOSED')) {
      params.push(status);
      conditions.push(`status = $${params.length}`);
    }
    if (strategy) {
      params.push(strategy);
      conditions.push(`strategy = $${params.length}`);
    }
    if (symbol && symbol.trim()) {
      params.push(`%${symbol.trim().toUpperCase()}%`);
      conditions.push(`UPPER(symbol) LIKE $${params.length}`);
    }

    params.push(Math.min(Math.max(Number(limit) || 500, 1), 2000));
    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const res = await db.query(
      `SELECT * FROM trades
       ${whereClause}
       ORDER BY COALESCE(sell_time, buy_time) DESC, id DESC
       LIMIT $${params.length}`,
      params
    );
    return res.rows.map(mapTradeRow);
  },

  getDailyPnl: async ({ fromDate, toDate, symbol, strategy } = {}) => {
    const db = getPool();
    const conditions = [];
    const params = [];

    if (fromDate) {
      params.push(fromDate);
      conditions.push(`DATE(COALESCE(sell_time, buy_time) AT TIME ZONE 'Asia/Kolkata') >= $${params.length}`);
    }
    if (toDate) {
      params.push(toDate);
      conditions.push(`DATE(COALESCE(sell_time, buy_time) AT TIME ZONE 'Asia/Kolkata') <= $${params.length}`);
    }
    if (strategy) {
      params.push(strategy);
      conditions.push(`strategy = $${params.length}`);
    }
    if (symbol && symbol.trim()) {
      params.push(`%${symbol.trim().toUpperCase()}%`);
      conditions.push(`UPPER(symbol) LIKE $${params.length}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const res = await db.query(
      `SELECT
         DATE(COALESCE(sell_time, buy_time) AT TIME ZONE 'Asia/Kolkata')::text AS trade_date,
         COUNT(*)::int AS total_trades,
         COUNT(*) FILTER (WHERE status = 'CLOSED')::int AS closed_trades,
         COUNT(*) FILTER (WHERE status = 'OPEN')::int AS open_trades,
         COUNT(*) FILTER (WHERE status = 'CLOSED' AND pnl > 0)::int AS winning_trades,
         COUNT(*) FILTER (WHERE status = 'CLOSED' AND pnl < 0)::int AS losing_trades,
         COUNT(*) FILTER (WHERE sell_reason IN ('TARGET_0_5PCT', 'TARGET_1PCT'))::int AS target_hits,
         COUNT(*) FILTER (WHERE sell_reason = 'TIMEOUT_10M')::int AS timeouts,
         COALESCE(SUM(invested_amount), 0) AS total_invested,
         COALESCE(SUM(pnl) FILTER (WHERE status = 'CLOSED'), 0) AS realized_pnl
       FROM trades
       ${whereClause}
       GROUP BY trade_date
       ORDER BY trade_date DESC`,
      params
    );

    return res.rows.map((row) => {
      const closedTrades = Number(row.closed_trades);
      const winningTrades = Number(row.winning_trades);
      const totalInvested = Number(row.total_invested);
      const realizedPnl = Number(Number(row.realized_pnl).toFixed(2));
      return {
        date: row.trade_date,
        totalTrades: Number(row.total_trades),
        closedTrades,
        openTrades: Number(row.open_trades),
        winningTrades,
        losingTrades: Number(row.losing_trades),
        targetHits: Number(row.target_hits),
        timeouts: Number(row.timeouts),
        totalInvested: Number(totalInvested.toFixed(2)),
        realizedPnl,
        winRate: closedTrades > 0 ? Number(((winningTrades / closedTrades) * 100).toFixed(1)) : 0,
        roiPct: totalInvested > 0 ? Number(((realizedPnl / totalInvested) * 100).toFixed(2)) : 0,
      };
    });
  },

  executeBuyBatch: async (orders, { holdMinutes = 10, strategy = 'strategy1' } = {}) =>
    withTransaction(async (client) => {
      const walletRes = await client.query(
        'SELECT id, initial_balance, balance FROM wallet WHERE id = 1 FOR UPDATE'
      );
      if (!walletRes.rows[0]) {
        throw new Error('Wallet not initialized');
      }
      const currentBalance = Number(walletRes.rows[0].balance);
      const totalCost = orders.reduce((sum, o) => sum + o.investedAmount, 0);

      if (totalCost <= 0) {
        const err = new Error('Calculated order cost must be greater than zero');
        err.statusCode = 400;
        throw err;
      }
      if (totalCost > currentBalance + 0.01) {
        const err = new Error(
          `Insufficient wallet balance: need ₹${totalCost.toFixed(2)}, have ₹${currentBalance.toFixed(2)}`
        );
        err.statusCode = 400;
        throw err;
      }

      const createdTrades = [];
      for (const order of orders) {
        const insertRes = await client.query(
          `INSERT INTO trades (
            symbol, token, strategy, quantity, buy_price, target_price, invested_amount, status, buy_time, expires_at
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, 'OPEN', NOW(), NOW() + ($8 * INTERVAL '1 minute')
          )
          RETURNING *`,
          [
            order.symbol,
            String(order.token),
            order.strategy || strategy,
            order.quantity,
            order.buyPrice,
            order.targetPrice,
            order.investedAmount,
            holdMinutes,
          ]
        );
        createdTrades.push(mapTradeRow(insertRes.rows[0]));
      }

      const newBalance = Number((currentBalance - totalCost).toFixed(2));
      const updatedWalletRes = await client.query(
        `UPDATE wallet SET balance = $1, updated_at = NOW() WHERE id = 1
         RETURNING id, initial_balance, balance, updated_at`,
        [newBalance]
      );

      return {
        wallet: mapWalletRow(updatedWalletRes.rows[0]),
        trades: createdTrades,
      };
    }),

  closeTrade: async ({ tradeId, sellPrice, sellReason }) =>
    withTransaction(async (client) => {
      const tradeRes = await client.query(
        `SELECT * FROM trades WHERE id = $1 AND status = 'OPEN' FOR UPDATE`,
        [tradeId]
      );
      if (!tradeRes.rows[0]) {
        return null;
      }
      const row = tradeRes.rows[0];
      const quantity = Number(row.quantity);
      const investedAmount = Number(row.invested_amount);
      const proceeds = Number((quantity * sellPrice).toFixed(2));
      const pnl = Number((proceeds - investedAmount).toFixed(2));

      const updatedTradeRes = await client.query(
        `UPDATE trades
         SET status = 'CLOSED',
             sell_price = $1,
             sell_reason = $2,
             pnl = $3,
             sell_time = NOW()
         WHERE id = $4
         RETURNING *`,
        [sellPrice, sellReason, pnl, tradeId]
      );

      const walletRes = await client.query(
        `UPDATE wallet
         SET balance = ROUND((balance + $1)::numeric, 2)::double precision,
             updated_at = NOW()
         WHERE id = 1
         RETURNING id, initial_balance, balance, updated_at`,
        [proceeds]
      );

      return {
        trade: mapTradeRow(updatedTradeRes.rows[0]),
        wallet: mapWalletRow(walletRes.rows[0]),
      };
    }),
};

module.exports = {
  INITIAL_WALLET_BALANCE,
  initDB,
  closeDB,
  getPool,
  setPool,
  ShortlistedStock,
  Wallet,
  Trade,
};
