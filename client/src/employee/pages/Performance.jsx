import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { TrendingUp, CheckCircle2, Clock3, Send, ThumbsUp, AlertTriangle, CalendarCheck, Award } from "lucide-react";
import { internFetch } from "../../config/api";
import { PageHeader, Card, CardHeader, Badge, Skeleton, EmptyState, ErrorState, ProgressRing, ProgressBar, StatCard } from "../ui";
import { fmtDate } from "../lib/format";

const Performance = () => {
  const [overview, setOverview] = useState(null);
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [o, t] = await Promise.all([internFetch("/employee/me/overview"), internFetch("/employee/my/tasks")]);
      setOverview(o);
      setTasks(t.data || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  // Every reviewed submission is one evaluation
  const evaluations = useMemo(() => {
    const list = [];
    tasks.filter((t) => t.assignedBy === "admin").forEach((t) => {
      (t.submissions || []).forEach((s, i) => {
        if (s.reviewStatus === "Approved" || s.reviewStatus === "Rejected") {
          list.push({ key: `${t._id}-${i}`, taskId: t._id, title: t.title, attempt: i + 1, ...s });
        }
      });
    });
    return list.sort((a, b) => new Date(b.reviewedAt) - new Date(a.reviewedAt));
  }, [tasks]);

  if (loading && !overview) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-48 rounded-xl" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24 rounded-xl" />)}</div>
      </div>
    );
  }
  if (error && !overview) return <ErrorState message={error} onRetry={load} />;

  const { performance, tasks: ts, attendance, internship } = overview;
  const scoreTone = performance.score >= 70 ? "green" : performance.score >= 50 ? "amber" : "red";

  return (
    <div className="space-y-6">
      <PageHeader title="Performance" description="How your internship is going, based on your tasks and attendance." />

      <Card className="p-5 sm:p-6">
        <div className="flex flex-col gap-6 md:flex-row md:items-center">
          <div className="flex items-center gap-5">
            <ProgressRing value={performance.score} size={112} stroke={10}>
              <span className="text-2xl font-semibold text-slate-900">{performance.score}</span>
              <span className="text-[11px] text-slate-500">of 100</span>
            </ProgressRing>
            <div>
              <Badge tone={scoreTone}>{performance.level}</Badge>
              <p className="mt-2 max-w-xs text-sm text-slate-500">Score = 60% task completion + 40% attendance since you joined.</p>
            </div>
          </div>
          <div className="flex-1 space-y-4 md:border-l md:border-slate-100 md:pl-6">
            {[
              { label: "Task completion", value: ts.completionRate, tone: "green", detail: `${ts.completed} of ${ts.total} tasks` },
              { label: "Attendance (overall)", value: attendance.overall.percentage ?? 0, tone: "violet", detail: `${attendance.overall.daysAttended} of ${attendance.overall.workingDays} working days` },
              { label: "Submission approval", value: ts.approvalRate ?? 0, tone: "amber", detail: ts.approvalRate === null ? "No reviews yet" : `${ts.approvedSubmissions} approved · ${ts.rejectedSubmissions} sent back` },
              { label: "Internship completed", value: internship.percentage ?? 0, tone: "violet", detail: internship.daysRemaining !== null ? `${internship.daysRemaining} days remaining` : "End date not set" },
            ].map((m) => (
              <div key={m.label}>
                <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
                  <span className="text-slate-700">{m.label}</span>
                  <span className="text-xs text-slate-500"><span className="font-medium text-slate-800">{m.value}%</span> · {m.detail}</span>
                </div>
                <ProgressBar value={m.value} tone={m.tone} label={m.label} />
              </div>
            ))}
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Completed" value={ts.completed} icon={CheckCircle2} tone="green" />
        <StatCard label="Pending" value={ts.pending} hint={ts.overdue ? `${ts.overdue} overdue` : undefined} icon={Clock3} tone={ts.overdue ? "red" : "amber"} />
        <StatCard label="In review" value={ts.inReview} icon={Send} tone="violet" />
        <StatCard label="Hours this month" value={`${attendance.month.totalHours}h`} icon={CalendarCheck} tone="blue" />
      </div>

      <Card>
        <CardHeader title="Evaluation history" subtitle="Every review of your submitted work" />
        {evaluations.length === 0 ? (
          <EmptyState icon={Award} title="No evaluations yet" description="When your coordinator reviews a submission it will appear here."
            action={<Link to="/employee/dashboard/submissions" className="text-sm font-medium text-violet-700 hover:text-violet-800">Go to submissions</Link>} />
        ) : (
          <ul className="divide-y divide-slate-100">
            {evaluations.map((e) => (
              <li key={e.key} className="flex gap-3 px-5 py-3">
                <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${e.reviewStatus === "Approved" ? "bg-emerald-50 text-emerald-600" : "bg-rose-50 text-rose-600"}`}>
                  {e.reviewStatus === "Approved" ? <ThumbsUp className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link to={`/employee/dashboard/my/tasks?task=${e.taskId}`} className="truncate text-sm font-medium text-slate-900 hover:text-violet-700">{e.title}</Link>
                    <Badge tone={e.reviewStatus === "Approved" ? "green" : "red"}>{e.reviewStatus === "Approved" ? "Approved" : "Changes requested"}</Badge>
                  </div>
                  {e.feedback && <p className="mt-1 text-sm text-slate-600">{e.feedback}</p>}
                  <p className="mt-1 text-[11px] text-slate-400">Attempt {e.attempt} · reviewed {fmtDate(e.reviewedAt)}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {ts.total === 0 && (
        <p className="flex items-center gap-2 text-sm text-slate-500"><TrendingUp className="h-4 w-4" />Your score will grow as you complete tasks and attend regularly.</p>
      )}
    </div>
  );
};

export default Performance;
