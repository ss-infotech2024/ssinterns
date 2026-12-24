// Single place for the backend origin. Set VITE_API_URL in a .env file to point
// the app at another backend (e.g. a local server); defaults to production.
export const API_ORIGIN = (import.meta.env.VITE_API_URL || "https://ssinternsbacknedv2.onrender.com").replace(/\/$/, "");
export const API_BASE = `${API_ORIGIN}/api`;

export const clearInternSession = () => {
  ["employeeToken", "employeeData", "userRole", "employeeId", "employeeEmail"].forEach((k) => {
    try {
      localStorage.removeItem(k);
    } catch {
      // storage unavailable
    }
  });
};

// fetch wrapper for intern pages: adds the token, parses JSON, throws readable
// errors, and sends the intern back to login when the session is no longer valid.
const rawInternFetch = async (path, { method = "GET", body, signal, idempotencyKey } = {}) => {
  const token = localStorage.getItem("employeeToken");
  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      signal,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    if (err.name === "AbortError") throw err;
    throw new Error(`Can't reach the server at ${API_ORIGIN}. Check your connection and try again.`);
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (res.status === 401) {
    clearInternSession();
    window.location.assign("/employee/login");
    throw new Error(data?.message || "Your session has expired. Please log in again.");
  }
  if (!res.ok) {
    const err = new Error(data?.message || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
};

// Same idea for admin pages
const rawAdminFetch = async (path, { method = "GET", body, signal, idempotencyKey } = {}) => {
  const token = localStorage.getItem("adminToken");
  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      signal,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    if (err.name === "AbortError") throw err;
    throw new Error(`Can't reach the server at ${API_ORIGIN}. Make sure the backend is running and try again.`);
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const err = new Error(data?.message || `Request failed (${res.status})`);
    err.data = data;
    throw err;
  }
  return data;
};

export const clearEmployerSession = () => {
  ["employerToken", "employerData"].forEach((k) => {
    try {
      localStorage.removeItem(k);
    } catch {
      // storage unavailable
    }
  });
  try {
    if (localStorage.getItem("userRole") === "employer") localStorage.removeItem("userRole");
  } catch {
    // storage unavailable
  }
};

// Employer pages: same contract as internFetch, with the employer's token
const rawEmployerFetch = async (path, { method = "GET", body, signal, idempotencyKey } = {}) => {
  const token = localStorage.getItem("employerToken");
  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      signal,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    if (err.name === "AbortError") throw err;
    throw new Error(`Can't reach the server at ${API_ORIGIN}. Check your connection and try again.`);
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (res.status === 401) {
    clearEmployerSession();
    window.location.assign("/employer/login");
    throw new Error(data?.message || "Your session has expired. Please log in again.");
  }
  if (!res.ok) {
    const err = new Error(data?.message || `Request failed (${res.status})`);
    err.data = data;
    throw err;
  }
  return data;
};

// ---- Request de-duplication -------------------------------------------------
// Identical GETs that are already in flight share one network request (mount
// effects, StrictMode double-invocation, repeated clicks, several components
// asking for the same data). Callers passing their own AbortSignal opt out.
const inflight = new Map();
const deduped = (fn, tokenKey) => (path, opts = {}) => {
  const method = String(opts.method || "GET").toUpperCase();
  if (method !== "GET" || opts.signal) return fn(path, opts);
  let token = "";
  try {
    token = localStorage.getItem(tokenKey) || "";
  } catch {
    token = "";
  }
  const key = `${token.slice(-16)}|${path}`;
  if (inflight.has(key)) return inflight.get(key);
  const p = fn(path, opts).finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
};

export const internFetch = deduped(rawInternFetch, "employeeToken");
export const adminFetch = deduped(rawAdminFetch, "adminToken");
export const employerFetch = deduped(rawEmployerFetch, "employerToken");
// Lets shared components (used by admin and employer) find the right token
adminFetch.tokenKey = "adminToken";
employerFetch.tokenKey = "employerToken";

// Download a file from an authenticated endpoint (e.g. a finished export job)
export const downloadWithAuth = async (api, path, fallbackName = "download") => {
  const token = localStorage.getItem(api.tokenKey || "adminToken");
  const res = await fetch(`${API_BASE}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.message || `Download failed (${res.status})`);
  }
  const blob = await res.blob();
  const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") || "")?.[1] || fallbackName;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return name;
};

// Poll a background job until it finishes. onUpdate(job) is called on every
// change; resolves with the final job payload ({ job, credentials? }).
export const waitForJob = async (api, jobId, onUpdate, { intervalMs = 1000, signal } = {}) => {
  for (;;) {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const data = await api(`/jobs/${jobId}`);
    onUpdate?.(data.job);
    if (data.job.status === "completed" || data.job.status === "failed") return data;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
};

// A key that stays the same for one user action (e.g. one dialog submission),
// so a double click or a network retry is processed once by the server.
export const newIdempotencyKey = () =>
  (globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^\w-]/g, "");
