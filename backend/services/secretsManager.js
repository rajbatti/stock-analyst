const { SecretsManagerClient, GetSecretValueCommand } = require('@aws-sdk/client-secrets-manager');

const mapSecretToEnv = (secretData) => {
  const smartapi = secretData.smartapi || {};
  const redis = secretData.redis || {};
  const postgres = secretData.postgres || {};
  const backend = secretData.backend || {};
  const dataLoader = secretData.data_loader || {};

  const mapped = {
    API_KEY: smartapi.api_key ?? secretData.API_KEY,
    CLIENT_CODE: smartapi.client_code ?? secretData.CLIENT_CODE,
    PASSWORD: smartapi.password ?? secretData.PASSWORD,
    TOTP_SECRET: smartapi.totp_secret ?? secretData.TOTP_SECRET,
    PORT: backend.port ?? secretData.PORT,
    DATA_LOADER_URL:
      backend.data_loader_url ??
      secretData.DATA_LOADER_URL ??
      (dataLoader.port ? `http://127.0.0.1:${dataLoader.port}` : undefined),
    DATA_LOADER_SECRET:
      backend.data_loader_secret ??
      dataLoader.control_secret ??
      secretData.DATA_LOADER_SECRET ??
      secretData.CONTROL_SECRET,
    MONGODB_URI: backend.mongodb_uri ?? secretData.MONGODB_URI,
    MEGABULL_API_KEY: backend.megabull_api_key ?? secretData.MEGABULL_API_KEY,
    REDIS_URL: redis.url ?? secretData.REDIS_URL,
    POSTGRES_DSN: postgres.dsn ?? secretData.POSTGRES_DSN,
  };

  return Object.fromEntries(
    Object.entries(mapped).filter(([, value]) => value !== undefined && value !== null && value !== '')
  );
};

const loadSecrets = async ({ clientFactory } = {}) => {
  const secretName = process.env.AWS_SECRET_NAME;
  const region = process.env.AWS_REGION;

  if (!secretName) {
    return {};
  }
  if (!region) {
    throw new Error('AWS_REGION must be set in .env alongside AWS_SECRET_NAME');
  }

  const client = clientFactory
    ? clientFactory({ region })
    : new SecretsManagerClient({ region });

  const response = await client.send(new GetSecretValueCommand({ SecretId: secretName }));

  let rawSecret;
  if (response.SecretString !== undefined) {
    rawSecret = response.SecretString;
  } else if (response.SecretBinary !== undefined) {
    rawSecret = Buffer.from(response.SecretBinary).toString('utf8');
  } else {
    throw new Error(`Secret '${secretName}' contains no SecretString or SecretBinary`);
  }

  const parsed = JSON.parse(rawSecret);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`Secret '${secretName}' must contain a JSON object`);
  }

  const envMap = mapSecretToEnv(parsed);
  for (const [key, value] of Object.entries(envMap)) {
    if (process.env[key] === undefined) {
      process.env[key] = String(value);
    }
  }

  console.log(`Loaded configuration from AWS Secrets Manager (${secretName} in ${region})`);
  return envMap;
};

module.exports = {
  loadSecrets,
  mapSecretToEnv,
};
