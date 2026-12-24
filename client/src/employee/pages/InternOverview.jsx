import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ListChecks, CheckCircle2, Clock3, CalendarCheck, Hourglass, Send, ThumbsUp, ThumbsDown, ClipboardList,
  Megaphone, ArrowRight, TrendingUp, CalendarDays, AlertCircle, UserRound,
} from "lucide-react";
import { internFetch } from "../../config/api";
import { ATTENDANCE_EVENT } from "../lib/attendance";
import { Card, CardHeader, Badge, Skeleton, EmptyState, ErrorState, ProgressRing, ProgressBar, StatCard } from "../ui";
import { fmtDate, fmtDue, fmtRelative, fmtTime, taskState, PRIORITY, departmentName, workModeDisplay } from "../lib/format";

const BASE = "/employee/dashboard";

const greeting = () => {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
};

const STATUS_TONE = { Ongoing: "green", Completed: "violet", Discontinued: "slate" };

const ACTIVITY = {
  assigned: { icon: ClipboardList, tone: "text-slate-500 bg-slate-100", text: "New task assigned" },
  submitted: { icon: Send, tone: "text-violet-600 bg-violet-50", text: "You submitted" },
  approved: { icon: ThumbsUp, tone: "text-emerald-600 bg-emerald-50", text: "Approved" },
  rejected: { icon: ThumbsDown, tone: "text-rose-600 bg-rose-50", text: "Changes requested" },
};

const OverviewSkeleton = () => (
  <div className="space-y-6">
    <Skeleton className="h-36 w-full rounded-xl" />
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24 rounded-xl" />)}
    </div>
    <div className="grid gap-6 lg:grid-cols-3 [&>*]:min-w-0">
      <Skeleton className="h-72 rounded-xl lg:col-span-2" />
      <Skeleton className="h-72 rounded-xl" />
    </div>
  </div>
);

const TaskRow = ({ task }) => {
  const state = taskState(task);
  const pr = PRIORITY[task.priority] || PRIORITY.medium;
  return (
    <li>
      <Link
        to={`${BASE}/my/tasks?task=${task._id}`}
        className="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-slate-50"
      >
        <span
          className={`h-2 w-2 shrink-0 rounded-full ${task.priority === "urgent" ? "bg-rose-500" : task.priority === "high" ? "bg-amber-500" : task.priority === "low" ? "bg-slate-300" : "bg-sky-500"}`}
          title={`${pr.label} priority`}
          aria-label={`${pr.label} priority`}
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-slate-900">{task.title}</p>
          <p className={`text-xs ${state.label === "Overdue" ? "text-rose-600" : "text-slate-500"}`}>{fmtDue(task.dueDate)}</p>
        </div>
        <Badge tone={state.tone}>{state.label}</Badge>
      </Link>
    </li>
  );
};

// "7h 05m" from decimal hours
const fmtHours = (h) => {
  const mins = Math.round((Number(h) || 0) * 60);
  return `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, "0")}m`;
};

const TodayAttendance = ({ today }) => {
  const state = !today ? "none" : today.clockOut ? "out" : "in";
  const status = !today ? { label: "Not marked", tone: "slate" }
    : state === "in" ? { label: today.status || "Present", tone: "green" }
    : { label: today.status || "Present", tone: today.status === "Present" ? "green" : "amber" };
  const items = [
    { label: "Clock in", value: today?.clockIn ? fmtTime(today.clockIn) : "Not clocked in" },
    { label: "Clock out", value: today?.clockOut ? fmtTime(today.clockOut) : today ? "Not clocked out" : "—" },
    { label: "Status", value: <Badge tone={status.tone} dot>{status.label}</Badge> },
    { label: "Working duration", value: state === "in" ? "In progress" : state === "out" ? fmtHours(today.hoursWorked) : "—" },
  ];
  return (
    <Card>
      <CardHeader
        title="Today's attendance"
        subtitle={today?.autoClockIn ? "Clocked in automatically when you signed in" : undefined}
        action={<Link to={`${BASE}/attendance`} className="text-sm font-medium text-violet-700 hover:text-violet-900">Attendance →</Link>}
      />
      <dl className="grid grid-cols-2 gap-4 px-5 pb-5 sm:grid-cols-4">
        {items.map((it) => (
          <div key={it.label} className="min-w-0">
            <dt className="text-xs text-slate-500">{it.label}</dt>
            <dd className="mt-1 truncate text-sm font-semibold text-slate-900">{it.value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
};

const InternOverview = () => {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (signal) => {
    setLoading(true);
    setError("");
    try {
      const res = await internFetch("/employee/me/overview", { signal });
      setData(res);
    } catch (err) {
      if (err.name === "AbortError") return;
      setError(err.message);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    load(ctrl.signal);
    return () => ctrl.abort();
  }, [load]);

  // Refresh after the automatic (or a manual) clock-in
  useEffect(() => {
    const refresh = () => load();
    window.addEventListener(ATTENDANCE_EVENT, refresh);
    return () => window.removeEventListener(ATTENDANCE_EVENT, refresh);
  }, [load]);

  if (error && !data) return <ErrorState message={error} onRetry={() => load()} />;
  // Also covers an aborted first request (StrictMode remount) before data arrives
  if (!data) return <OverviewSkeleton />;

  const { profile, internship, tasks, attendance, performance, todayTasks, upcoming, recentActivity, announcements } = data;
  const firstName = profile.name?.split(" ")[0] || "there";
  const today = attendance.today;

  return (
    <div className="space-y-6">
      {/* Welcome + internship progress */}
      <Card className="overflow-hidden">
        <div className="flex flex-col gap-6 p-5 sm:p-6 md:flex-row md:items-center md:justify-between">
          <div className="min-w-0">
            <p className="text-sm text-slate-500">{greeting()},</p>
            <h1 className="mt-0.5 truncate text-2xl font-semibold tracking-tight text-slate-900">{firstName}</h1>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-slate-600">
              <span className="font-medium text-slate-800">{profile.position || "Intern"}</span>
              <span className="text-slate-300">·</span>
              <span>{departmentName(profile.department)}</span>
              {profile.batch && (<><span className="text-slate-300">·</span><span>Batch {profile.batch}</span></>)}
              <Badge tone={STATUS_TONE[internship.status] || "slate"} dot>{internship.status}</Badge>
            </div>
            <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm">
              <div>
                <p className="text-xs text-slate-500">Work mode</p>
                <p className="mt-0.5"><Badge tone={workModeDisplay(profile.workMode).tone}>{workModeDisplay(profile.workMode).label}</Badge></p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Started</p>
                <p className="font-medium text-slate-800">{fmtDate(internship.startDate)}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Ends</p>
                <p className="font-medium text-slate-800">{internship.endDate ? fmtDate(internship.endDate) : "Not set yet"}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Today</p>
                <p className="font-medium text-slate-800">
                  {today ? (today.clockOut ? `Clocked out ${fmtTime(today.clockOut)}` : `Clocked in ${fmtTime(today.clockIn)}`) : "Not clocked in"}
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-5 rounded-xl bg-slate-50 p-4 md:min-w-[260px]">
            <ProgressRing value={internship.percentage ?? 0} size={88}>
              <span className="text-lg font-semibold text-slate-900">{internship.percentage ?? "—"}{internship.percentage !== null && "%"}</span>
            </ProgressRing>
            <div>
              <p className="text-sm font-medium text-slate-900">Internship progress</p>
              {internship.daysRemaining !== null ? (
                <p className="mt-1 text-sm text-slate-500">
                  {internship.status === "Completed" ? "Completed" : `${internship.daysRemaining} day${internship.daysRemaining === 1 ? "" : "s"} remaining`}
                </p>
              ) : (
                <p className="mt-1 text-sm text-slate-500">Day {(internship.daysElapsed ?? 0) + 1} · end date not set</p>
              )}
            </div>
          </div>
        </div>
      </Card>

      <TodayAttendance today={today} />

      {/* Key numbers */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Completed tasks" value={tasks.completed} hint={`of ${tasks.total} total`} icon={CheckCircle2} tone="green" />
        <StatCard
          label="Pending tasks" value={tasks.pending}
          hint={tasks.overdue ? `${tasks.overdue} overdue` : tasks.inReview ? `${tasks.inReview} in review` : "Nothing overdue"}
          icon={Clock3} tone={tasks.overdue ? "red" : "amber"}
        />
        <StatCard
          label="Attendance this month" value={attendance.month.percentage === null ? "—" : `${attendance.month.percentage}%`}
          hint={`${attendance.month.daysAttended} of ${attendance.month.workingDays} working days`} icon={CalendarCheck} tone="blue"
        />
        <StatCard
          label="Days remaining" value={internship.daysRemaining ?? "—"}
          hint={internship.endDate ? `Ends ${fmtDate(internship.endDate, "d MMM")}` : "End date not set"} icon={Hourglass} tone="violet"
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-3 [&>*]:min-w-0">
        {/* Today's tasks */}
        <Card className="lg:col-span-2">
          <CardHeader
            title="Today's focus"
            subtitle="Due today, overdue, and today's daily tasks"
            action={<Link to={`${BASE}/my/tasks`} className="inline-flex items-center gap-1 text-xs font-medium text-violet-700 hover:text-violet-800">All tasks <ArrowRight className="h-3.5 w-3.5" /></Link>}
          />
          {todayTasks.length ? (
            <ul className="divide-y divide-slate-100">{todayTasks.map((t) => <TaskRow key={t._id} task={t} />)}</ul>
          ) : (
            <EmptyState icon={ListChecks} title="Nothing due today" description="You're on top of things. Check upcoming tasks to get ahead." />
          )}
          {upcoming.length > 0 && (
            <>
              <p className="border-t border-slate-100 px-5 pb-1 pt-4 text-xs font-medium uppercase tracking-wider text-slate-400">Coming up this week</p>
              <ul className="divide-y divide-slate-100 pb-1">{upcoming.map((t) => <TaskRow key={t._id} task={t} />)}</ul>
            </>
          )}
        </Card>

        {/* Right column */}
        <div className="space-y-6">
          <Card>
            <CardHeader title="Quick actions" />
            <div className="grid grid-cols-2 gap-2 p-3">
              {[
                { to: "my/tasks", label: "My tasks", icon: ListChecks },
                { to: "submissions", label: "Submit work", icon: Send },
                { to: "attendance", label: "Attendance", icon: CalendarDays },
                { to: "performance", label: "Progress", icon: TrendingUp },
              ].map((a) => (
                <Link key={a.to} to={`${BASE}/${a.to}`} className="flex flex-col items-start gap-2 rounded-lg border border-slate-200 p-3 text-sm font-medium text-slate-700 transition-colors hover:border-violet-200 hover:bg-violet-50/50">
                  <a.icon className="h-4 w-4 text-violet-600" />
                  {a.label}
                </Link>
              ))}
            </div>
          </Card>

          <Card>
            <CardHeader title="Performance" action={<Badge tone={performance.score >= 70 ? "green" : performance.score >= 50 ? "amber" : "red"}>{performance.level}</Badge>} />
            <div className="space-y-3 p-5">
              <div>
                <div className="mb-1 flex justify-between text-xs"><span className="text-slate-500">Task completion</span><span className="font-medium text-slate-800">{tasks.completionRate}%</span></div>
                <ProgressBar value={tasks.completionRate} tone="green" label="Task completion" />
              </div>
              <div>
                <div className="mb-1 flex justify-between text-xs"><span className="text-slate-500">Overall attendance</span><span className="font-medium text-slate-800">{attendance.overall.percentage ?? 0}%</span></div>
                <ProgressBar value={attendance.overall.percentage ?? 0} label="Attendance" />
              </div>
              <div>
                <div className="mb-1 flex justify-between text-xs"><span className="text-slate-500">Submission approval</span><span className="font-medium text-slate-800">{tasks.approvalRate === null ? "—" : `${tasks.approvalRate}%`}</span></div>
                <ProgressBar value={tasks.approvalRate ?? 0} tone="amber" label="Approval rate" />
              </div>
            </div>
          </Card>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
        <Card>
          <CardHeader title="Recent activity" action={<Link to={`${BASE}/submissions`} className="text-xs font-medium text-violet-700 hover:text-violet-800">Submissions</Link>} />
          {recentActivity.length ? (
            <ul className="divide-y divide-slate-100">
              {recentActivity.map((a, i) => {
                const meta = ACTIVITY[a.kind];
                return (
                  <li key={`${a.taskId}-${a.kind}-${i}`} className="flex gap-3 px-5 py-3">
                    <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${meta.tone}`}><meta.icon className="h-4 w-4" /></span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-slate-800"><span className="text-slate-500">{meta.text}: </span>{a.title}</p>
                      {a.feedback && <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">"{a.feedback}"</p>}
                      <p className="mt-0.5 text-[11px] text-slate-400">{fmtRelative(a.at)}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState icon={AlertCircle} title="No activity yet" description="Submissions and reviews will show up here." />
          )}
        </Card>

        <Card>
          <CardHeader title="Announcements" action={<Link to={`${BASE}/announcements`} className="text-xs font-medium text-violet-700 hover:text-violet-800">View all</Link>} />
          {announcements.length ? (
            <ul className="divide-y divide-slate-100">
              {announcements.map((a) => (
                <li key={a._id} className="px-5 py-3">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-sm font-medium text-slate-900">{a.title}</p>
                    {a.priority === "important" && <Badge tone="red">Important</Badge>}
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-sm text-slate-600">{a.body}</p>
                  <p className="mt-1 text-[11px] text-slate-400">{fmtRelative(a.createdAt)}</p>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={Megaphone} title="No announcements" description="Updates from your coordinators will appear here." />
          )}
        </Card>
      </div>

      {!profile.phone && (
        <Card className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-amber-600"><UserRound className="h-4 w-4" /></span>
            <p className="text-sm text-slate-700">Add a phone number so your coordinator can reach you.</p>
          </div>
          <Link to={`${BASE}/profile`} className="text-sm font-medium text-violet-700 hover:text-violet-800">Complete profile</Link>
        </Card>
      )}
    </div>
  );
};

export default InternOverview;
