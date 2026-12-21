import mongoose from "mongoose";
import { metrics } from "../utils/metrics.js";
import { log, alert } from "../utils/logger.js";

// One shared connection pool per process (never a connection per request).
// Sized deliberately, not "as large as possible": Atlas M0/M2/M5 allow 500
// connections in total across all app instances, and a single Node process
// can't usefully drive more than a few dozen concurrent queries. Override with
// MONGO_MAX_POOL if a bigger instance / cluster tier justifies it.
const POOL = {
  maxPoolSize: Number(process.env.MONGO_MAX_POOL) || 20,
  minPoolSize: Number(process.env.MONGO_MIN_POOL) || 2,
  maxIdleTimeMS: 60_000,
  waitQueueTimeoutMS: 10_000,      // fail fast instead of hanging when the pool is exhausted
  serverSelectionTimeoutMS: 10_000,
  socketTimeoutMS: 45_000,
  maxConnecting: 4,
  monitorCommands: true,           // feeds query-duration metrics (no query bodies are logged)
};

const instrument = (client) => {
  client.on("connectionCheckedOut", () => metrics.pool.checkedOut++);
  client.on("connectionCheckedIn", () => metrics.pool.checkedOut = Math.max(0, metrics.pool.checkedOut - 1));
  client.on("connectionCreated", () => metrics.pool.total++);
  client.on("connectionClosed", () => metrics.pool.total = Math.max(0, metrics.pool.total - 1));
  client.on("connectionCheckOutFailed", (e) => {
    metrics.pool.checkoutFailures++;
    log.warn("mongo pool checkout failed", { reason: e.reason });
  });
  client.on("commandSucceeded", (e) => metrics.recordQuery(e.commandName, e.duration));
  client.on("commandFailed", (e) => metrics.recordQuery(e.commandName, e.duration, true));
};

const connectDB = async () => {
  mongoose.connection.on("disconnected", () => {
    metrics.db.connected = false;
    alert("database_disconnected", "MongoDB connection lost");
  });
  mongoose.connection.on("reconnected", () => {
    metrics.db.connected = true;
    log.info("MongoDB reconnected");
  });
  try {
    await mongoose.connect(process.env.MONGO_URI, POOL);
    metrics.db.connected = true;
    metrics.pool.max = POOL.maxPoolSize;
    instrument(mongoose.connection.getClient());
    log.info("MongoDB connected", { db: mongoose.connection.name, maxPoolSize: POOL.maxPoolSize });
  } catch (error) {
    log.error("MongoDB connection failed", { error: error.message });
    process.exit(1);
  }
};

export default connectDB;
