const { SmartAPI } = require('smartapi-javascript');
const { TOTP } = require('totp-generator');
const axios = require('axios');
require('dotenv').config();

let smart_api = null;

const getSmartApi = () => {
  if (!smart_api) {
    smart_api = new SmartAPI({
      api_key: process.env.API_KEY,
    });
  }
  return smart_api;
};

let instrumentsList = [];

const login = async () => {
  try {
    const { otp: totp } = await TOTP.generate(process.env.TOTP_SECRET);
    const session = await getSmartApi().generateSession(
      process.env.CLIENT_CODE,
      process.env.PASSWORD,
      totp
    );
    if (session.status) {
      console.log('Angel One login successful');
      return true;
    } else {
      console.error('Login failed:', session.message);
      return false;
    }
  } catch (error) {
    console.error('Angel One login error:', error);
    return false;
  }
};

const fetchInstruments = async () => {
  if (instrumentsList.length > 0) return instrumentsList;
  try {
    const response = await axios.get('https://margincalculator.angelbroking.com/OpenAPI_File/files/OpenAPIScripMaster.json');
    instrumentsList = response.data;
    return instrumentsList;
  } catch (error) {
    console.error('Error fetching instruments:', error);
    return [];
  }
};

const getHistoricalData = async (token, fromDate, toDate, interval = 'ONE_DAY', exchange = 'NSE') => {
  try {
    const data = await getSmartApi().getCandleData({
      exchange: exchange,
      symboltoken: token,
      interval: interval,
      fromdate: fromDate, // "yyyy-mm-dd hh:mm"
      todate: toDate
    });
    if (data && data.status) {
      return data.data; // Array of [timestamp, open, high, low, close, volume]
    }
    console.error(`Angel One getCandleData failed for token ${token}. Response:`, data);
    return null;
  } catch (error) {
    console.error(`Error fetching historical data for ${token}:`, error);
    return null;
  }
};

const getLTP = async (exchange, symboltoken) => {
  try {
    const data = await getSmartApi().marketData({
      mode: 'OHLC',
      exchangeTokens: {
        [exchange]: [String(symboltoken)],
      },
    });
    if (data && data.status && data.data && Array.isArray(data.data.fetched) && data.data.fetched.length > 0) {
      return data.data.fetched[0];
    }
    return null;
  } catch (error) {
    console.error(`Error fetching LTP for ${symboltoken}:`, error);
    return null;
  }
};

module.exports = {
  login,
  fetchInstruments,
  getHistoricalData,
  getLTP
};
