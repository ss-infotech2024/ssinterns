# Load testing (staging only)

Never point these at the production database or production users.

1. Start the API against a **staging** MongoDB (a copy or an empty database):
   `MONGO_URI=<staging-uri> LOGIN_LIMIT_PER_IP=1000000 API_LIMIT_PER_MIN=1000000 IP_LIMIT_PER_MIN=10000000 node server.js`
   (The raised limits are only because every k6 virtual user comes from one IP
   and shares a few staff tokens. Keep the defaults in real deployments.)
2. Seed production-sized synthetic data: `node loadtest/staging-seed.mjs <staging-uri>`
   (admin@test.io / secret123, employer@test.io / Employer#2027, interns load0..load249 / pass123)
3. Run a scenario with [k6](https://k6.io):
   `k6 run -e BASE=http://localhost:5000 -e SCENARIO=realistic -e VUS=100 -e DURATION=60s loadtest/k6-scenarios.js`

Scenarios: `realistic`, `mixed` (includes frequent admin logins = worst case),
`burst-<action>` (every VU fires once at the same moment, e.g. `burst-internLogin`,
`burst-adminDashboard`, `burst-attendance`, `burst-liveStatusPageNew`).
