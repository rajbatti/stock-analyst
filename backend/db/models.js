const { Pool } = require('pg');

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

const mapRow = (row) => ({
  id: row.id,
  symbol: row.symbol,
  token: row.token,
  dropPercentage: Number(row.drop_percentage),
  recoveryTimeDays: Number(row.recovery_time_days),
  timesRecovered: Number(row.times_recovered),
  lastPrice: Number(row.last_price),
  date: typeof row.date === 'string' ? row.date.slice(0, 10) : row.date,
});

const initDB = async () => {
  const db = getPool();
  await db.query(`
    CREATE TABLE IF NOT EXISTS shortlisted_stocks (
      id SERIAL PRIMARY KEY,
      symbol TEXT NOT NULL,
      token TEXT NOT NULL,
      drop_percentage DOUBLE PRECISION NOT NULL,
      recovery_time_days DOUBLE PRECISION NOT NULL,
      times_recovered INTEGER NOT NULL,
      last_price DOUBLE PRECISION NOT NULL,
      date DATE NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_shortlisted_stocks_date
      ON shortlisted_stocks (date);
  `);
  console.log('PostgreSQL DB ready');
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
      let whereClause = '';
      if (query && query.date) {
        params.push(query.date);
        whereClause = 'WHERE date = $1';
      }
      const orderClause = buildOrderClause(sortObj);
      const result = await db.query(
        `SELECT id, symbol, token, drop_percentage, recovery_time_days, times_recovered, last_price, date::text AS date
         FROM shortlisted_stocks
         ${whereClause}
         ${orderClause}`,
        params
      );
      return result.rows.map(mapRow);
    },
  }),

  deleteMany: async (query = {}) => {
    const db = getPool();
    if (query && query.date) {
      await db.query('DELETE FROM shortlisted_stocks WHERE date = $1', [query.date]);
    } else {
      await db.query('DELETE FROM shortlisted_stocks');
    }
  },

  create: async (stockData) => {
    const db = getPool();
    const result = await db.query(
      `INSERT INTO shortlisted_stocks (
        symbol, token, drop_percentage, recovery_time_days, times_recovered, last_price, date
      ) VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING id, symbol, token, drop_percentage, recovery_time_days, times_recovered, last_price, date::text AS date`,
      [
        stockData.symbol,
        String(stockData.token),
        stockData.dropPercentage,
        stockData.recoveryTimeDays,
        stockData.timesRecovered,
        stockData.lastPrice,
        stockData.date,
      ]
    );
    return mapRow(result.rows[0]);
  },
};

module.exports = {
  initDB,
  closeDB,
  getPool,
  setPool,
  ShortlistedStock,
};
