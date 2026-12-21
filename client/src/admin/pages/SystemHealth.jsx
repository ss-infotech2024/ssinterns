// Admin-only System Health: live server, database, request and queue metrics.
import React, { useCallback, useEffect, useState } from "react";
import { Activity, Cpu, MemoryStick, Database, Gauge, AlertTriangle, ListChecks, RefreshCw, Timer, Server } from "lucide-react";
import { formatDistanceToNowStrict } from "date-fns";
import { PageHeader, Card, CardHeader, Badge, Skeleton, ErrorState, Button } from "../../employee/ui";
import { adminFetch } from "../../config/api";

const REFRESH_MS = 10_000;
const fmtUptime = (s) => {
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return [d && `${d}d`, h && `${h}h`, `${m}m`].filter(Boolean).join(" ");
};
const tone = (v, warn, bad) => (v === null || v === undefined ? "slate" : v >= bad ? "red" : v >= warn ? "amber" : "green");

const Metric = ({ icon: Icon, label, value, hint, status }) => (
  <Card className="p-4">
    <div className="flex items-start justify-between gap-2">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${{ green: "bg-emerald-50 text-emerald-600", amber: "bg-amber-50 text-amber-600", red: "bg-rose-50 text-rose-600", slate: "bg-slate-100 text-slate-500" }[status || "slate"]}`}>
        <Icon className="h-3.5 w-3.5" />
      </span>
    </div>
    <p className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">{value}</p>
    {hint && <p className="mt-0.5 truncate text-xs text-slate-500">{hint}</p>}
  </Card>
);

const Row = ({ k, v }) => (
  <div className="flex justify-between gap-3 py-1.5 text-sm"><dt className="text-slate-500">{k}</dt><dd className="font-medium text-slate-800">{v}</dd></div>
);

const SystemHealth = () => {
  const [h, setH] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setH(await adminFetch("/system/health"));
      setError("");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(() => document.visibilityState === "visible" && load(), REFRESH_MS);
    return () => clearInterval(id);
  }, [load]);

  if (error && !h) return <div className="admin-page"><ErrorState message={error} onRetry={load} /></div>;
  if (!h) {
    return (
      <div className="admin-page">
        <Skeleton className="h-8 w-48" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[...Array(8)].map((_, i) => <Skeleton key={i} className="h-24 rounded-xl" />)}</div>
      </div>
    );
  }

  const r = h.requests, l5 = r.last5m, db = h.database, q = h.queue;
  const poolPct = db.pool.max ? Math.round((db.pool.checkedOut / db.pool.max) * 100) : 0;
  const memPct = h.memory.systemTotalMB ? Math.round(((h.memory.systemTotalMB - h.memory.systemFreeMB) / h.memory.systemTotalMB) * 100) : 0;

  return (
    <div className="admin-page">
      <PageHeader
        title="System health"
        description={`Instance ${h.instance} · Node ${h.node} · up ${fmtUptime(h.uptimeSec)} · refreshes every 10 s`}
        actions={<Button variant="secondary" icon={RefreshCw} loading={loading} onClick={load}>Refresh</Button>}
      />

      {(!db.connected || l5.errorRate > 5 || h.eventLoop.p99Ms > 500) && (
        <div className="mb-4 flex gap-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          <AlertTriangle className="h-5 w-5 shrink-0" />
          {!db.connected ? "Database disconnected." : l5.errorRate > 5 ? `High server error rate: ${l5.errorRate}% in the last 5 minutes.` : `Event loop is lagging (p99 ${h.eventLoop.p99Ms} ms) — the server is overloaded.`}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric icon={Cpu} label="CPU (this process)" value={h.cpu.processPercent === undefined ? "—" : `${h.cpu.processPercent}%`} hint={`${h.cpu.cores} cores · load ${h.cpu.loadAvg1m}`} status={tone(h.cpu.processPercent, 70, 90)} />
        <Metric icon={MemoryStick} label="Memory (RSS)" value={`${h.memory.rssMB} MB`} hint={`heap ${h.memory.heapUsedMB}/${h.memory.heapTotalMB} MB · system ${memPct}% used`} status={tone(memPct, 80, 92)} />
        <Metric icon={Timer} label="Event-loop delay p99" value={`${h.eventLoop.p99Ms} ms`} hint={`mean ${h.eventLoop.meanMs} ms · max ${h.eventLoop.maxMs} ms`} status={tone(h.eventLoop.p99Ms, 100, 500)} />
        <Metric icon={Activity} label="Active requests" value={r.active} hint={`${l5.perSecond}/s over 5 min`} status={tone(r.active, 100, 250)} />
        <Metric icon={Gauge} label="Response time p95" value={l5.p95Ms === null ? "—" : `${l5.p95Ms} ms`} hint={`p50 ${l5.p50Ms ?? "—"} · p99 ${l5.p99Ms ?? "—"} ms`} status={tone(l5.p95Ms, 1000, 3000)} />
        <Metric icon={AlertTriangle} label="5xx errors (5 min)" value={`${l5.errors5xx}`} hint={`${l5.errorRate}% · total 4xx ${r.errors4xx} / 5xx ${r.errors5xx} · timeouts ${r.timeouts}`} status={tone(l5.errorRate, 1, 5)} />
        <Metric icon={Database} label="DB pool in use" value={`${db.pool.checkedOut}/${db.pool.max}`} hint={`${db.pool.total} open · ${db.pool.checkoutFailures} checkout failures`} status={db.connected ? tone(poolPct, 70, 90) : "red"} />
        <Metric icon={ListChecks} label="Background jobs" value={q ? `${q.counts.pending + q.counts.processing}` : "—"} hint={q ? `${q.counts.pending} queued · ${q.counts.processing} running · ${q.counts.failed} failed` : "unavailable"} status={q && q.counts.failed ? "amber" : "green"} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3 [&>*]:min-w-0">
        <Card>
          <CardHeader title="Database" action={<Badge tone={db.connected ? "green" : "red"} dot>{db.state}</Badge>} />
          <dl className="px-5 py-3">
            <Row k="Ping" v={db.pingMs === null ? "—" : `${db.pingMs} ms`} />
            <Row k="Queries" v={db.queries.count.toLocaleString()} />
            <Row k="Avg / p95 query" v={`${db.queries.avgMs} / ${db.queries.p95Ms ?? "—"} ms`} />
            <Row k="Slow (>200 ms)" v={db.queries.slowOver200ms} />
            <Row k="Failed" v={db.queries.failed} />
            <Row k="Redis" v={h.redis} />
            <Row k="Password hashing" v={`${h.passwordHashing.native ? "native" : "JS fallback"} · ${h.passwordHashing.active} active, ${h.passwordHashing.waiting} waiting`} />
          </dl>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader title="Slowest routes" subtitle="Average since this instance started" />
          {r.slowestRoutes.length === 0 ? <p className="px-5 py-6 text-sm text-slate-500">No traffic yet.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-slate-500"><tr><th className="px-5 py-2">Route</th><th className="px-3 py-2 text-right">Calls</th><th className="px-3 py-2 text-right">Avg</th><th className="px-3 py-2 text-right">Max</th><th className="px-5 py-2 text-right">5xx</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {r.slowestRoutes.map((x) => (
                    <tr key={x.route}><td className="max-w-[18rem] truncate px-5 py-2 font-mono text-xs text-slate-700">{x.route}</td><td className="px-3 py-2 text-right">{x.count}</td><td className="px-3 py-2 text-right">{x.avgMs} ms</td><td className="px-3 py-2 text-right">{x.maxMs} ms</td><td className="px-5 py-2 text-right">{x.errors}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        <Card>
          <CardHeader title="Failed background jobs" />
          {!q?.recentFailed?.length ? <p className="px-5 py-6 text-sm text-slate-500">None.</p> : (
            <ul className="divide-y divide-slate-100">
              {q.recentFailed.map((j) => (
                <li key={j._id} className="px-5 py-3 text-sm">
                  <p className="font-medium text-slate-800">{j.type} <span className="text-xs font-normal text-slate-500">· {j.attempts} attempts · {j.createdBy?.name}</span></p>
                  <p className="truncate text-xs text-rose-600">{j.error}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <CardHeader title="Recent alerts" subtitle="Also sent to ALERT_WEBHOOK_URL when configured" />
          {!h.alerts.length ? <p className="px-5 py-6 text-sm text-slate-500">No alerts since this instance started.</p> : (
            <ul className="divide-y divide-slate-100">
              {h.alerts.map((a, i) => (
                <li key={`${a.at}-${i}`} className="flex gap-2 px-5 py-3 text-sm">
                  <Server className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
                  <div className="min-w-0"><p className="text-slate-800">{a.message}</p><p className="text-xs text-slate-500">{formatDistanceToNowStrict(new Date(a.at), { addSuffix: true })}</p></div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      <p className="mt-4 text-xs text-slate-500">Figures are for this server instance. With several instances, each one reports its own.</p>
    </div>
  );
};

export default SystemHealth;
