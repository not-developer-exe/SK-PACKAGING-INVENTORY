const mongoose = require('mongoose');
const { app } = require('../Server/src/server');
const connectDB = require('../Server/src/config/db');

let databaseConnection;

async function ensureDatabase() {
  if (mongoose.connection.readyState === 1) return;
  if (!databaseConnection) {
    databaseConnection = connectDB().catch((error) => {
      databaseConnection = null;
      throw error;
    });
  }
  await databaseConnection;
}

module.exports = async function handler(req, res) {
  try {
    if (!process.env.JWT_SECRET) {
      res.statusCode = 500;
      return res.json({ status: 'error', message: 'Server configuration is incomplete' });
    }
    await ensureDatabase();
    return app(req, res);
  } catch (error) {
    console.error('[VERCEL API INIT]', error);
    res.statusCode = 503;
    return res.json({
      status: 'error',
      message: process.env.NODE_ENV === 'production'
        ? 'Service temporarily unavailable'
        : error.message
    });
  }
};
