// Standalone background worker (optional). Deploy as a Render "Background
// Worker" with the same environment as the web service, and set
// JOBS_INLINE_WORKER=false on the web service so jobs only run here.
import "dotenv/config";
import mongoose from "mongoose";
import connectDB from "../config/db.js";
import { startJobWorker, stopJobWorker } from "./worker.js";
import { log } from "../utils/logger.js";

await connectDB();
startJobWorker();

const shutdown = async (signal) => {
  log.info("worker shutting down", { signal });
  setTimeout(() => process.exit(1), 25_000).unref();
  await stopJobWorker();
  await mongoose.connection.close().catch(() => {});
  process.exit(0);
};
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
