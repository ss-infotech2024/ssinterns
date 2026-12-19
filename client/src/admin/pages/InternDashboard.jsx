// Admin home: internship statistics computed on the server from real records.
import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Users, UserCheck, GraduationCap, CalendarClock, ClipboardList, Inbox, CalendarCheck, TrendingUp, AlertTriangle,
  RefreshCw, ArrowRight, BookOpen, FolderKanban, Building2, FileText, School,
} from "lucide-react";
import { formatDistanceToNowStrict, format } from "date-fns";
import { adminFetch } from "../../config/api";
import { DEPARTMENTS } from "../../constants/departments";

const BASE = "/admin/dashboard";
const dept = (id) => DEPARTMENTS.find((d) => d.id === Number(id))?.name || "—";
const ago = (d) => (d ? formatDistanceToNowStrict(new Date(d), { addSuffix: true }) : "");

const Stat = ({ label, value, hint, icon: Icon, to, tone = "slate" }) => {
  const toneCls = {
    slate: "bg-slate-100 text-slate-600", violet: "bg-violet-50 text-violet-600", green: "bg-emerald-50 text-emerald-600",
    amber: "bg-amber-50 text-amber-600", red: "bg-rose-50 text-rose-600", blue: "bg-sky-50 text-sky-600",
  }[tone];
  const body = (
    <div className="admin-card h-full p-4 transition-colors hover:border-slate-300">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium text-slate-500">{label}</p>
        <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${toneCls}`}><Icon className="h-3.5 w-3.5" /></span>
      </div>
      <p className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">{value}</p>
      {hint && <p className="mt-0.5 truncate text-xs text-slate-500">{hint}</p>}
    </div>
  );
  return to ? <Link to={to} className="block">{body}</Link> : body;
};

const Panel = ({ title, action, children }) => (
  <div className="admin-card">
    <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
      <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
      {action}
    </div>
    {children}
  </div>
);

const Empty = ({ text }) => <p className="px-4 py-8 text-center text-sm text-slate-500">{text}</p>;

const scoreTone = (s) => (s >= 70 ? "bg-emerald-50 text-emerald-700" : s >= 50 ? "bg-amber-50 text-amber-700" : "bg-rose-50 text-rose-700");

const InternDashboard = () => {
  const [data, setData] = useState(null);
  const [modules, setModules] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const overview = await adminFetch("/employee/admin/overview");
      setData(overview);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }

    // Counts for the other modules; each one is optional
    const count = (d, keys) => {
      if (!d) return null;
      if (typeof d.total === "number") return d.total;
      for (const k of keys) if (Array.isArray(d[k])) return d[k].length;
      return null;
    };
    const results = await Promise.allSettled([
      adminFetch("/students"), adminFetch("/courses"), adminFetch("/projects"), adminFetch("/clients"),
      adminFetch("/leaves/all?status=pending&limit=1"),
    ]);
    const val = (i) => (results[i].status === "fulfilled" ? results[i].value : null);
    setModules({
      students: count(val(0), ["data"]),
      courses: count(val(1), ["courses", "data"]),
      projects: count(val(2), ["projects", "data"]),
      clients: count(val(3), ["clients", "data"]),
      pendingLeaves: count(val(4), ["data"]),
    });
  }, []);

  useEffect(() => { load(); }, [load]);

  if (loading && !data) {
    return (
      <div className="admin-page">
        <div className="h-8 w-56 animate-pulse rounded bg-slate-200" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[...Array(8)].map((_, i) => <div key={i} className="h-24 animate-pulse rounded-lg bg-slate-200/70" />)}
        </div>
        <div className="grid gap-4 lg:grid-cols-3">
          {[0, 1, 2].map((i) => <div key={i} className="h-64 animate-pulse rounded-lg bg-slate-200/70" />)}
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="admin-page">
        <div className="admin-card admin-empty">
          <AlertTriangle className="mb-2 h-6 w-6 text-rose-500" />
          <p className="text-sm font-medium text-slate-800">Couldn't load the dashboard</p>
          <p className="mt-1 text-sm text-slate-500">{error}</p>
          <button onClick={load} className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-sm hover:bg-slate-50">
            <RefreshCw className="h-4 w-4" /> Try again
          </button>
        </div>
      </div>
    );
  }

  const { interns, tasks, attendance, performance, needsAttention, reviewQueue, recentActivity } = data;

  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <div>
          <h1 className="admin-page-title">Internship overview</h1>
          <p className="admin-page-subtitle">Live figures from intern, task and attendance records · updated {ago(data.generatedAt)}</p>
        </div>
        <button onClick={load} disabled={loading} className="inline-flex items-center gap-1.5 self-start rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-60">
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Refresh
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Registered interns" value={interns.total} hint={`${interns.inactive} inactive accounts`} icon={Users} to={`${BASE}/employees`} />
        <Stat label="Active internships" value={interns.active} hint={interns.byWorkMode ? `${interns.byWorkMode.WFO} WFO · ${interns.byWorkMode.WFH} WFH · ${interns.byWorkMode.Hybrid} Hybrid` : "Active account, ongoing internship"} icon={UserCheck} tone="green" to={`${BASE}/employees`} />
        <Stat label="Completed internships" value={interns.completed} icon={GraduationCap} tone="violet" />
        <Stat label="Ending in 14 days" value={interns.upcomingCompletions.length} hint={interns.upcomingCompletions[0] ? `Next: ${interns.upcomingCompletions[0].name}` : "None scheduled"} icon={CalendarClock} tone="amber" />
        <Stat label="Awaiting review" value={tasks.awaitingReview} hint="Submitted, needs your decision" icon={Inbox} tone={tasks.awaitingReview ? "red" : "slate"} to={`${BASE}/monitoring-task`} />
        <Stat label="Pending submissions" value={tasks.pendingSubmissions} hint={`${tasks.overdue} overdue`} icon={ClipboardList} tone="blue" to={`${BASE}/monitoring-task`} />
        <Stat label="Present today" value={attendance.activeInterns ? `${attendance.presentToday}/${attendance.activeInterns}` : "—"} hint={`${attendance.clockedInNow} clocked in now · ${attendance.monthAverage ?? "—"}% month avg`} icon={CalendarCheck} tone="green" />
        <Stat label="Avg. performance" value={performance.averageScore ?? "—"} hint={tasks.approvalRate !== null ? `${tasks.approvalRate}% submission approval` : "No reviews yet"} icon={TrendingUp} tone="violet" />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Review queue" action={<Link to={`${BASE}/monitoring-task`} className="inline-flex items-center gap-1 text-xs font-medium text-violet-700">Open tasks <ArrowRight className="h-3.5 w-3.5" /></Link>}>
          {reviewQueue.length ? (
            <ul className="divide-y divide-slate-100">
              {reviewQueue.map((t) => (
                <li key={t._id} className="px-4 py-3">
                  <p className="truncate text-sm font-medium text-slate-900">{t.title}</p>
                  <p className="text-xs text-slate-500">{t.employeeId?.name || "Unknown"} · submitted {ago(t.submittedAt)}</p>
                </li>
              ))}
            </ul>
          ) : <Empty text="No submissions waiting. 🎉" />}
        </Panel>

        <Panel title="Needs attention">
          {needsAttention.length ? (
            <ul className="divide-y divide-slate-100">
              {needsAttention.map((p) => (
                <li key={p._id} className="px-4 py-3">
                  <p className="truncate text-sm font-medium text-slate-900">{p.name}</p>
                  <p className="text-xs text-rose-600">{p.reasons.join(" · ")}</p>
                </li>
              ))}
            </ul>
          ) : <Empty text="Every active intern is on track." />}
        </Panel>

        <Panel title="Top performers">
          {performance.top.length ? (
            <ul className="divide-y divide-slate-100">
              {performance.top.map((p, i) => (
                <li key={p._id} className="flex items-center gap-3 px-4 py-3">
                  <span className="w-4 text-xs font-medium text-slate-400">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-900">{p.name}</p>
                    <p className="text-xs text-slate-500">{p.tasks.completed}/{p.tasks.total} tasks · {p.attendance ?? "—"}% attendance</p>
                  </div>
                  <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${scoreTone(p.score)}`}>{p.score}</span>
                </li>
              ))}
            </ul>
          ) : <Empty text="Scores appear once interns have tasks or attendance." />}
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Panel title="Recent task activity">
            {recentActivity.length ? (
              <ul className="divide-y divide-slate-100">
                {recentActivity.map((t) => {
                  const label = t.reviewStatus === "Approved" ? ["Approved", "text-emerald-700 bg-emerald-50"]
                    : t.reviewStatus === "Rejected" ? ["Changes requested", "text-rose-700 bg-rose-50"]
                    : t.reviewStatus === "Submitted" ? ["Submitted", "text-violet-700 bg-violet-50"]
                    : ["Assigned", "text-slate-700 bg-slate-100"];
                  return (
                    <li key={t._id} className="flex items-center gap-3 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm text-slate-900">{t.title}</p>
                        <p className="text-xs text-slate-500">{t.employeeId?.name || "Unknown"} · {ago(t.lastUpdated || t.createdAt)}</p>
                      </div>
                      <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${label[1]}`}>{label[0]}</span>
                    </li>
                  );
                })}
              </ul>
            ) : <Empty text="No task activity yet. Assign a task to get started." />}
          </Panel>
        </div>

        <Panel title="Upcoming completions">
          {interns.upcomingCompletions.length ? (
            <ul className="divide-y divide-slate-100">
              {interns.upcomingCompletions.map((i) => (
                <li key={i._id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900">{i.name}</p>
                    <p className="text-xs text-slate-500">{dept(i.department)}</p>
                  </div>
                  <span className="whitespace-nowrap text-xs text-slate-600">{format(new Date(i.internshipEndDate), "d MMM")}</span>
                </li>
              ))}
            </ul>
          ) : <Empty text="No internships end in the next 14 days." />}
        </Panel>
      </div>

      <div>
        <p className="mb-2 text-xs font-medium uppercase tracking-wider text-slate-400">Other modules</p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <Stat label="Students" value={modules?.students ?? "—"} icon={School} />
          <Stat label="Courses" value={modules?.courses ?? "—"} icon={BookOpen} to={`${BASE}/courses`} />
          <Stat label="Projects" value={modules?.projects ?? "—"} icon={FolderKanban} to={`${BASE}/project-management`} />
          <Stat label="Clients" value={modules?.clients ?? "—"} icon={Building2} to={`${BASE}/client-management`} />
          <Stat label="Pending leave requests" value={modules?.pendingLeaves ?? "—"} icon={FileText} tone={modules?.pendingLeaves ? "amber" : "slate"} to={`${BASE}/employeeLeaveStatus`} />
        </div>
      </div>
    </div>
  );
};

export default InternDashboard;
