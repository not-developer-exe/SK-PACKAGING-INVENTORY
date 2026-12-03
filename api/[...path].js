const mongoose = require('mongoose');
const { app } = require('../Server/src/server');
const connectDB = require('../Server/src/config/db');

let databaseConnection;

mongoose.connection.on('disconnected', () => {
  // A warm serverless instance may outlive its MongoDB socket. Clear the
  // resolved promise so the next request is allowed to reconnect.
  databaseConnection = null;
});

async function ensureDatabase() {
  if (mongoose.connection.readyState === 1) return;

  if (!databaseConnection) {
    databaseConnection = connectDB().catch((error) => {
      databaseConnection = null;
      throw error;
    });
  }

  await databaseConnection;
  if (mongoose.connection.readyState !== 1) {
    databaseConnection = null;
    throw new Error('MongoDB connection was not ready after initialization');
  }
}

module.exports = async function handler(req, res) {
  console.info('[VERCEL API] incoming request', { method: req.method, path: req.url });

  try {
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
    res.statusCode = 503;
    return res.json({
      status: 'error',
      message: process.env.NODE_ENV === 'production'
        ? 'Service temporarily unavailable'
        : error.message
    });
  }
};
