const axios = require('axios');

const getBaseUrl = () => (process.env.DATA_LOADER_URL || 'http://127.0.0.1:8001').replace(/\/+$/, '');

const buildHeaders = () => {
  const headers = { 'Content-Type': 'application/json' };
  if (process.env.DATA_LOADER_SECRET) {
    headers['X-Control-Secret'] = process.env.DATA_LOADER_SECRET;
  }
  return headers;
};

const requestDataLoader = async (method, endpoint, data) => {
  try {
    const response = await axios({
      method,
      url: `${getBaseUrl()}${endpoint}`,
      data,
      headers: buildHeaders(),
      timeout: 15000,
    });
    return response.data;
  } catch (error) {
    if (error.response) {
      const upstreamError = new Error(
        error.response.data?.detail || error.response.data?.error || 'data-loader request failed'
      );
      upstreamError.statusCode = error.response.status;
      throw upstreamError;
    }
    const connError = new Error(`Unable to reach data-loader at ${getBaseUrl()}: ${error.message}`);
    connError.statusCode = 502;
    throw connError;
  }
};

const startStream = ({ tokens, exchangeType = 1, mode = 2 }) =>
  requestDataLoader('POST', '/stream/start', {
    tokens,
    exchange_type: exchangeType,
    mode,
  });

const stopStream = () => requestDataLoader('POST', '/stream/stop');

const subscribeTokens = ({ tokens, exchangeType, mode }) =>
  requestDataLoader('POST', '/stream/subscribe', {
    tokens,
    ...(exchangeType !== undefined ? { exchange_type: exchangeType } : {}),
    ...(mode !== undefined ? { mode } : {}),
  });

const unsubscribeTokens = ({ tokens, exchangeType, mode }) =>
  requestDataLoader('POST', '/stream/unsubscribe', {
    tokens,
    ...(exchangeType !== undefined ? { exchange_type: exchangeType } : {}),
    ...(mode !== undefined ? { mode } : {}),
  });

const getStreamStatus = () => requestDataLoader('GET', '/stream/status');

module.exports = {
  startStream,
  stopStream,
  subscribeTokens,
  unsubscribeTokens,
  getStreamStatus,
};
