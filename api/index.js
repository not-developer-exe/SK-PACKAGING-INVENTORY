const { app, mongoose } = require('../Server/src/server');
const connectDB = require('../Server/src/config/db');

let databaseConnection;

const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
const isTransientDatabaseError = error => /server selection|serverSelection|timed? ?out|timeout|ECONN|ENOTFOUND|MongoNetwork|TopologyClosed|connection.*closed|socket|not primary/i.test(String(error?.message || error));

mongoose.connection.on('disconnected', () => {
  // A warm serverless instance may outlive its MongoDB socket. Clear the
  // resolved promise so the next request is allowed to reconnect.
  databaseConnection = null;
});
mongoose.connection.on('close', () => { databaseConnection = null; });

function restoreExpressPath(req) {
  // Vercel's standalone Functions support a single dynamic path segment, not
  // Next.js-style catch-all files. vercel.json rewrites /api/* to this exact
  // /api function and carries the remaining URL in this private query key.
  const requestUrl = new URL(req.url || '/api', 'http://vercel.internal');
  const routePath = requestUrl.searchParams.get('__vercel_path');

  if (routePath === null) return;

  const segments = routePath.split('/').filter(Boolean);
  if (segments.some((segment) => segment === '.' || segment === '..')) {
    const error = new Error('Invalid API path');
    error.statusCode = 400;
    throw error;
  }

  const pathname = segments.length
    ? '/api/' + segments.map((segment) => encodeURIComponent(segment)).join('/')
    : '/api';

  requestUrl.searchParams.delete('__vercel_path');
  const query = requestUrl.searchParams.toString();
  req.url = pathname + (query ? '?' + query : '');
}

async function connectServerlessDatabase() {
  const maxAttempts = 3;
  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      if (mongoose.connection.readyState === 1) return mongoose.connection;
      return await connectDB({ syncAccounts: false });
    } catch (error) {
      lastError = error;
      if (attempt === maxAttempts || !isTransientDatabaseError(error)) throw error;
      console.warn('[VERCEL API] transient MongoDB connection failure; retrying', {
        attempt, maxAttempts, message: error.message
      });
      await delay(400 * (2 ** (attempt - 1)));
    }
  }
  throw lastError || new Error('MongoDB connection could not be established');
}

async function ensureDatabase() {
  if (mongoose.connection.readyState === 1) return;

  if (!databaseConnection) {
    databaseConnection = connectServerlessDatabase().finally(() => {
      if (mongoose.connection.readyState !== 1) databaseConnection = null;
    });
  }

  await databaseConnection;
  if (mongoose.connection.readyState !== 1) {
    databaseConnection = null;
    throw new Error('MongoDB connection was not ready after retrying initialization');
  }
}

module.exports = async function handler(req, res) {
  try {
    restoreExpressPath(req);
    console.info('[VERCEL API] incoming request', { method: req.method, path: req.url });

    if (!process.env.JWT_SECRET) {
      res.statusCode = 500;
      return res.json({ status: 'error', message: 'Server configuration is incomplete' });
    }

    await ensureDatabase();
    console.info('[VERCEL API] database ready', { database: mongoose.connection.name });
    return app(req, res);
  } catch (error) {
    console.error('[VERCEL API INIT]', {
      name: error.name,
      message: error.message,
      databaseState: mongoose.connection.readyState
    });
    res.statusCode = error.statusCode || 503;
    return res.json({
      status: 'error',
      message: process.env.NODE_ENV === 'production'
        ? (error.statusCode ? error.message : 'Service temporarily unavailable')
        : error.message
    });
  }
};
