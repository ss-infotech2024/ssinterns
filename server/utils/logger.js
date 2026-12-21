// src/utils/logger.js
// Structured JSON logs (one line per event) and alerting.
// Never log request bodies, passwords, tokens or connection strings.
const write = (level, msg, fields = {}) => {
  const line = JSON.stringify({ t: new Date().toISOString(), level, msg, ...fields });
  if (level === "error") console.error(line);
  else console.log(line);
};

export const log = {
  info: (msg, f) => write("info", msg, f),
  warn: (msg, f) => write("warn", msg, f),
  error: (msg, f) => write("error", msg, f),
};

// Alerts: always logged (level "alert", easy to filter in Render logs);
// optionally POSTed to ALERT_WEBHOOK_URL (Slack/Discord/Teams-compatible "text").
// The same alert is sent at most once per 5 minutes.
const lastSent = new Map();
export const recentAlerts = [];
export const alert = (key, message, fields = {}) => {
  const now = Date.now();
  write("alert", message, { alert: key, ...fields });
  recentAlerts.unshift({ key, message, at: new Date(now).toISOString(), ...fields });
  recentAlerts.length = Math.min(recentAlerts.length, 50);
  if (now - (lastSent.get(key) || 0) < 5 * 60_000) return;
  lastSent.set(key, now);
  const url = process.env.ALERT_WEBHOOK_URL;
  if (!url) return;
  fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: `[Intern CRM] ${message}` }),
    signal: AbortSignal.timeout(5000),
  }).catch((err) => write("warn", "alert webhook failed", { error: err.message }));
};
