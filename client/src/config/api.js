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
export const internFetch = async (path, { method = "GET", body, signal } = {}) => {
  const token = localStorage.getItem("employeeToken");
  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      signal,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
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
  if (!res.ok) throw new Error(data?.message || `Request failed (${res.status})`);
  return data;
};

// Same idea for admin pages
export const adminFetch = async (path, { method = "GET", body, signal } = {}) => {
  const token = localStorage.getItem("adminToken");
  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      signal,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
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
export const employerFetch = async (path, { method = "GET", body, signal } = {}) => {
  const token = localStorage.getItem("employerToken");
  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      signal,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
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
