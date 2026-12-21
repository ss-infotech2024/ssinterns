// src/jobs/worker.js
// Polls the queue and runs one job at a time. Runs inside the API process by
// default (single Render instance), or as a separate process:
//   node jobs/run-worker.js   with JOBS_INLINE_WORKER=false on the web service
// so heavy imports/exports never compete with API requests.
import { claimNext, complete, fail, WORKER_ID } from "./queue.js";
import { handlers } from "./handlers.js";
import { log, alert } from "../utils/logger.js";

const IDLE_POLL_MS = Number(process.env.JOBS_POLL_MS) || 2000;
let running = false;
let current = null;
let timer = null;

const tick = async () => {
  if (!running) return;
  let job;
  try {
    job = await claimNext();
  } catch (err) {
    log.warn("job claim failed", { error: err.message });
  }
  if (!job) {
    timer = setTimeout(tick, IDLE_POLL_MS);
    return;
  }
  const started = Date.now();
  current = (async () => {
    try {
      const handler = handlers[job.type];
      if (!handler) throw new Error(`No handler for job type ${job.type}`);
      const out = await handler(job);
      await complete(job._id, out);
      log.info("job completed", { jobId: String(job._id), type: job.type, ms: Date.now() - started, attempt: job.attempts });
    } catch (err) {
      const final = await fail(job, err.message);
      log.error("job failed", { jobId: String(job._id), type: job.type, attempt: job.attempts, final, error: err.message });
      if (final) alert("job_failed", `Background job ${job.type} failed after ${job.attempts} attempts: ${err.message}`);
    }
  })();
  await current;
  current = null;
  setImmediate(tick); // look for the next job straight away
};

export const startJobWorker = () => {
  if (running) return;
  running = true;
  log.info("job worker started", { worker: WORKER_ID });
  timer = setTimeout(tick, 1000);
};

// Let a running job finish (up to the shutdown deadline) before exiting
export const stopJobWorker = async () => {
  running = false;
  clearTimeout(timer);
  if (current) await current;
};
