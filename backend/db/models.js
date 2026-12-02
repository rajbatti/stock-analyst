const fs = require('fs').promises;
const path = require('path');

const DATA_FILE = path.join(__dirname, 'data.json');

const initDB = async () => {
  try {
    await fs.access(DATA_FILE);
    console.log('Local DB ready');
  } catch (error) {
    if (error.code === 'ENOENT') {
      await fs.writeFile(DATA_FILE, JSON.stringify({ shortlisted: [] }, null, 2));
      console.log('Local DB initialized');
    } else {
      console.error('Local DB initialization error:', error);
    }
  }
};

const readData = async () => {
  try {
    const data = await fs.readFile(DATA_FILE, 'utf8');
    return JSON.parse(data);
  } catch (error) {
    console.error('Error reading local DB:', error);
    return { shortlisted: [] };
  }
};

const writeData = async (data) => {
  try {
    await fs.writeFile(DATA_FILE, JSON.stringify(data, null, 2));
  } catch (error) {
    console.error('Error writing to local DB:', error);
  }
};

const ShortlistedStock = {
  find: function(query) {
    return {
      sort: async function(sortObj) {
        const data = await readData();
        let results = data.shortlisted || [];
        if (query && query.date) {
          results = results.filter(s => s.date === query.date);
        }
        if (sortObj && sortObj.dropPercentage === -1) {
          results.sort((a, b) => b.dropPercentage - a.dropPercentage);
        }
        return results;
      }
    };
  },
  deleteMany: async function(query) {
    const data = await readData();
    if (query && query.date) {
      data.shortlisted = (data.shortlisted || []).filter(s => s.date !== query.date);
    } else {
      data.shortlisted = [];
    }
    await writeData(data);
  },
  create: async function(stockData) {
    const data = await readData();
    if (!data.shortlisted) data.shortlisted = [];
    data.shortlisted.push(stockData);
    await writeData(data);
  }
};

module.exports = {
  initDB,
  ShortlistedStock
};
