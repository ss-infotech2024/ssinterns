// k6 load scenarios for the Intern CRM (staging only).
// Run: k6 run -e BASE=http://localhost:5055 -e SCENARIO=<name> -e VUS=62 scenarios.js
import http from "k6/http";
import { check, sleep } from "k6";
import { Trend } from "k6/metrics";

const BASE = __ENV.BASE || "http://localhost:5055";
const VUS = Number(__ENV.VUS || 62);
const SCENARIO = __ENV.SCENARIO || "mixed";
const DURATION = __ENV.DURATION || "30s";
const JSON_H = { headers: { "Content-Type": "application/json" } };
const auth = (t) => ({ headers: { "Content-Type": "application/json", Authorization: `Bearer ${t}` } });

export const loginTime = new Trend("login_duration", true);

// "burst" = every VU fires once at the same moment (the 62-simultaneous case)
const burst = { executor: "per-vu-iterations", vus: VUS, iterations: 1, maxDuration: "120s" };
const sustained = { executor: "constant-vus", vus: VUS, duration: DURATION };
export const options = {
  scenarios: { main: SCENARIO.startsWith("burst") ? burst : sustained },
  summaryTrendStats: ["avg", "min", "med", "p(95)", "p(99)", "max"],
  thresholds: { http_req_failed: ["rate<0.01"] },
};

export function setup() {
  const admin = http.post(`${BASE}/api/admin/login`, JSON.stringify({ email: "admin@test.io", password: "secret123" }), JSON_H).json("token");
  const employer = http.post(`${BASE}/api/employers/login`, JSON.stringify({ email: "employer@test.io", password: "Employer#2027" }), JSON_H).json("token");
  // Pre-login a pool of interns so non-login scenarios don't measure login
  const interns = [];
  for (let i = 8; i < Math.min(8 + VUS, 250); i++) {
    const r = http.post(`${BASE}/api/employee/login`, JSON.stringify({ identifier: `load${i}`, password: "pass123" }), JSON_H);
    interns.push(r.json("token"));
  }
  return { admin, employer, interns };
}

const internFor = (data) => data.interns[(__VU - 1) % data.interns.length];

const actions = {
  internLogin: () => {
    const i = 8 + ((__VU - 1) % 240);
    const r = http.post(`${BASE}/api/employee/login`, JSON.stringify({ identifier: `load${i}`, password: "pass123" }), JSON_H);
    loginTime.add(r.timings.duration);
    check(r, { "login 200": (x) => x.status === 200 });
  },
  adminLogin: () => {
    const r = http.post(`${BASE}/api/admin/login`, JSON.stringify({ email: "admin@test.io", password: "secret123" }), JSON_H);
    loginTime.add(r.timings.duration);
    check(r, { "admin login 200": (x) => x.status === 200 });
  },
  internDashboard: (d) => {
    const r = http.get(`${BASE}/api/employee/me/overview`, auth(internFor(d)));
    check(r, { "overview 200": (x) => x.status === 200 });
  },
  adminDashboard: (d) => {
    const r = http.get(`${BASE}/api/employee/admin/overview`, auth(d.admin));
    check(r, { "admin overview 200": (x) => x.status === 200 });
  },
  internList: (d) => {
    const r = http.get(`${BASE}/api/interns?page=1&limit=20`, auth(d.employer));
    check(r, { "intern list 200": (x) => x.status === 200 });
  },
  adminInternList: (d) => {
    const r = http.get(`${BASE}/api/employee/get/employee`, auth(d.admin));
    check(r, { "admin intern list 200": (x) => x.status === 200 });
  },
  myTasks: (d) => {
    const r = http.get(`${BASE}/api/employee/my/tasks`, auth(internFor(d)));
    check(r, { "my tasks 200": (x) => x.status === 200 });
  },
  attendance: (d) => {
    // Each VU is a different intern; clock in, then out (office coordinates)
    const t = internFor(d);
    const a = http.post(`${BASE}/api/attendance/clock-in`, JSON.stringify({ latitude: 21.1458, longitude: 79.0882 }), auth(t));
    check(a, { "clock-in ok": (x) => x.status === 200 || x.status === 201 || x.status === 400 });
    const b = http.post(`${BASE}/api/attendance/clock-out`, null, auth(t));
    check(b, { "clock-out ok": (x) => x.status === 200 || x.status === 400 });
  },
  liveStatusPageNew: (d) => {
    // The fixed page: 1 list + 1 batched status call
    http.get(`${BASE}/api/employee/get/employee`, auth(d.admin));
    const r = http.get(`${BASE}/api/attendance/admin/live-status`, auth(d.admin));
    check(r, { "live status 200": (x) => x.status === 200 });
  },
  liveStatusPage: (d) => {
    // What the admin "Live Status" page does today: 1 list + 2 requests PER account
    const list = http.get(`${BASE}/api/employee/get/employee`, auth(d.admin)).json("employees") || [];
    const reqs = [];
    for (const e of list) {
      reqs.push(["GET", `${BASE}/api/status/${e._id}/today`, null, auth(d.admin)]);
      reqs.push(["GET", `${BASE}/api/attendance/${e._id}/today`, null, auth(d.admin)]);
    }
    http.batch(reqs);
  },
};

const MIX = [
  ["internDashboard", 30], ["myTasks", 20], ["internList", 15], ["adminDashboard", 5], ["adminInternList", 5],
  ["internLogin", 10], ["attendance", 10], ["adminLogin", 5],
];
// Realistic: users stay logged in (no admin logins mid-session)
const REALISTIC = [
  ["internDashboard", 30], ["myTasks", 25], ["internList", 15], ["adminDashboard", 5], ["adminInternList", 5],
  ["internLogin", 5], ["attendance", 15],
];
const pickFrom = (mix) => {
  let r = Math.random() * 100;
  for (const [name, w] of mix) { if ((r -= w) <= 0) return name; }
  return mix[0][0];
};
const pickMixed = () => {
  let r = Math.random() * 100;
  for (const [name, w] of MIX) { if ((r -= w) <= 0) return name; }
  return "internDashboard";
};

export default function (data) {
  const name = SCENARIO === "mixed" ? pickMixed() : SCENARIO === "realistic" ? pickFrom(REALISTIC) : SCENARIO.replace(/^burst-/, "");
  actions[name](data);
  if (!SCENARIO.startsWith("burst")) sleep(Math.random() * 1 + 0.5); // think time between actions
}
