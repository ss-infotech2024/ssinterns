import React, { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "react-hot-toast";
import { LogIn, LogOut, ChevronLeft, ChevronRight, CalendarCheck, Clock, MapPin, CheckCircle2 } from "lucide-react";
import {
  format, addMonths, startOfMonth, endOfMonth, eachDayOfInterval, isSameDay, isToday, isWeekend, isAfter, startOfDay,
} from "date-fns";
import { internFetch } from "../../config/api";
import { PageHeader, Card, CardHeader, Button, Badge, Skeleton, EmptyState, ErrorState, StatCard, ConfirmDialog } from "../ui";
import { fmtTime, ATTENDANCE_TONE, ATTENDANCE_LABEL, readStoredIntern } from "../lib/format";

const DAY_STYLE = {
  Present: "bg-emerald-500 text-white",
  Late: "bg-amber-400 text-white",
  "Half Day": "bg-amber-200 text-amber-900",
  Absent: "bg-rose-200 text-rose-900",
};

const getPosition = () =>
  new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("Location isn't supported on this device."));
      return;
    }
    navigator.geolocation.getCurrentPosition(resolve, (err) => {
      const msg = err.code === 1
        ? "Location permission is blocked. Allow location access for this site and try again."
        : "Couldn't get your location. Move to an open area and try again.";
      reject(new Error(msg));
    }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 });
  });

const InternAttendance = () => {
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [clocking, setClocking] = useState("");
  const [confirmOut, setConfirmOut] = useState(false);
  const joining = readStoredIntern()?.joiningDate;

  const monthKey = format(month, "yyyy-MM");
  const isCurrentMonth = monthKey === format(new Date(), "yyyy-MM");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await internFetch(`/attendance/my/summary?month=${monthKey}`);
      setData(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [monthKey]);
  useEffect(() => { load(); }, [load]);

  const records = useMemo(() => data?.records || [], [data]);
  const todayRecord = isCurrentMonth ? records.find((r) => isToday(new Date(r.date))) : null;
  const clockedIn = !!(todayRecord?.clockIn && !todayRecord?.clockOut);

  const clockIn = async () => {
    setClocking("in");
    try {
      const pos = await getPosition();
      const res = await internFetch("/attendance/clock-in", {
        method: "POST",
        body: { latitude: pos.coords.latitude, longitude: pos.coords.longitude, locationName: "Current Location" },
      });
      toast.success(res.message || "Clocked in");
      if (!isCurrentMonth) setMonth(startOfMonth(new Date()));
      else load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setClocking("");
    }
  };

  const clockOut = async () => {
    setClocking("out");
    try {
      const res = await internFetch("/attendance/clock-out", { method: "POST" });
      toast.success(res.message || "Clocked out");
      setConfirmOut(false);
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setClocking("");
    }
  };

  const days = useMemo(() => eachDayOfInterval({ start: startOfMonth(month), end: endOfMonth(month) }), [month]);
  const leadingBlanks = (startOfMonth(month).getDay() + 6) % 7; // Monday-first grid
  const summary = data?.summary;

  return (
    <div>
      <PageHeader title="Attendance" description="Clock in from the office and track your monthly attendance." />

      {/* Today */}
      <Card className="mb-6 p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <span className={`flex h-11 w-11 items-center justify-center rounded-xl ${clockedIn ? "bg-emerald-50 text-emerald-600" : "bg-slate-100 text-slate-500"}`}>
              {todayRecord?.clockOut ? <CheckCircle2 className="h-5 w-5" /> : <Clock className="h-5 w-5" />}
            </span>
            <div>
              <p className="text-sm font-semibold text-slate-900">{format(new Date(), "EEEE, d MMMM")}</p>
              <p className="mt-0.5 text-sm text-slate-500">
                {!todayRecord && "You haven't clocked in today."}
                {clockedIn && `Clocked in at ${fmtTime(todayRecord.clockIn)}`}
                {todayRecord?.clockOut && `Done for today · ${todayRecord.hoursWorked || 0}h logged`}
              </p>
            </div>
          </div>
          <div className="flex gap-2">
            {clockedIn ? (
              <Button variant="danger" icon={LogOut} loading={clocking === "out"} onClick={() => setConfirmOut(true)} className="w-full sm:w-auto">Clock out</Button>
            ) : (
              <Button variant="success" icon={LogIn} loading={clocking === "in"} onClick={clockIn} className="w-full sm:w-auto">
                {todayRecord?.clockOut ? "Clock in again" : "Clock in"}
              </Button>
            )}
          </div>
        </div>
        <p className="mt-3 flex items-center gap-1.5 text-xs text-slate-500"><MapPin className="h-3.5 w-3.5" />Your location is checked against the office when you clock in.</p>
      </Card>

      {/* Month switcher */}
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-base font-semibold text-slate-900">{format(month, "MMMM yyyy")}</h2>
        <div className="flex gap-1">
          <Button variant="secondary" size="sm" icon={ChevronLeft} onClick={() => setMonth((m) => addMonths(m, -1))} aria-label="Previous month"
            disabled={joining && startOfMonth(new Date(joining)) >= month} />
          <Button variant="secondary" size="sm" onClick={() => setMonth(startOfMonth(new Date()))} disabled={isCurrentMonth}>This month</Button>
          <Button variant="secondary" size="sm" icon={ChevronRight} onClick={() => setMonth((m) => addMonths(m, 1))} aria-label="Next month" disabled={isCurrentMonth} />
        </div>
      </div>

      {error && !data ? <ErrorState message={error} onRetry={load} /> : (
        <>
          <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard loading={loading} label="Attendance" value={summary?.percentage === null || summary?.percentage === undefined ? "—" : `${summary.percentage}%`} hint="Mon–Fri working days" icon={CalendarCheck} tone="violet" />
            <StatCard loading={loading} label="Days attended" value={summary ? summary.daysAttended : "—"} hint={summary ? `of ${summary.workingDays} working days` : ""} icon={CheckCircle2} tone="green" />
            <StatCard loading={loading} label="Hours logged" value={summary ? `${summary.totalHours}h` : "—"} hint="This month" icon={Clock} tone="blue" />
            <StatCard loading={loading} label="Short / half days" value={summary ? (summary.counts?.Late || 0) + (summary.counts?.["Half Day"] || 0) : "—"} hint="Under 8 hours" icon={Clock} tone="amber" />
          </div>

          <div className="grid gap-6 lg:grid-cols-5">
            <Card className="lg:col-span-2">
              <CardHeader title="Calendar" />
              <div className="p-4">
                <div className="mb-2 grid grid-cols-7 text-center text-[11px] font-medium text-slate-400">
                  {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <span key={i}>{d}</span>)}
                </div>
                <div className="grid grid-cols-7 gap-1">
                  {Array.from({ length: leadingBlanks }).map((_, i) => <span key={`b${i}`} />)}
                  {days.map((d) => {
                    const rec = records.find((r) => isSameDay(new Date(r.date), d));
                    const future = isAfter(startOfDay(d), startOfDay(new Date()));
                    const style = rec ? DAY_STYLE[rec.status] : isWeekend(d) || future ? "text-slate-300" : "bg-slate-50 text-slate-500";
                    return (
                      <span
                        key={d.toISOString()}
                        title={rec ? `${format(d, "d MMM")}: ${ATTENDANCE_LABEL[rec.status]}` : format(d, "d MMM")}
                        className={`flex aspect-square items-center justify-center rounded-md text-xs font-medium ${style} ${isToday(d) ? "ring-2 ring-violet-500 ring-offset-1" : ""}`}
                      >
                        {format(d, "d")}
                      </span>
                    );
                  })}
                </div>
                <div className="mt-4 flex flex-wrap gap-3 text-xs text-slate-500">
                  {Object.entries(DAY_STYLE).filter(([k]) => k !== "Absent").map(([k, cls]) => (
                    <span key={k} className="inline-flex items-center gap-1.5"><span className={`h-3 w-3 rounded ${cls}`} />{ATTENDANCE_LABEL[k]}</span>
                  ))}
                </div>
              </div>
            </Card>

            <Card className="lg:col-span-3">
              <CardHeader title="Daily records" subtitle={`${records.length} day${records.length === 1 ? "" : "s"} recorded`} />
              {loading && !records.length ? (
                <div className="space-y-3 p-5">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12" />)}</div>
              ) : records.length === 0 ? (
                <EmptyState icon={CalendarCheck} title="No attendance this month" description={isCurrentMonth ? "Clock in when you reach the office." : "No records for this month."} />
              ) : (
                <ul className="divide-y divide-slate-100">
                  {records.map((r) => (
                    <li key={r._id} className="flex items-center gap-3 px-5 py-3">
                      <div className="w-12 shrink-0 text-center">
                        <p className="text-[11px] uppercase text-slate-400">{format(new Date(r.date), "EEE")}</p>
                        <p className="text-lg font-semibold leading-tight text-slate-900">{format(new Date(r.date), "d")}</p>
                      </div>
                      <div className="min-w-0 flex-1 text-sm">
                        <p className="text-slate-800">{fmtTime(r.clockIn)} – {r.clockOut ? fmtTime(r.clockOut) : <span className="text-emerald-600">in progress</span>}</p>
                        <p className="text-xs text-slate-500">{r.hoursWorked ? `${r.hoursWorked}h` : "—"}{r.location?.name ? ` · ${r.location.name}` : ""}</p>
                      </div>
                      <Badge tone={ATTENDANCE_TONE[r.status] || "slate"}>{ATTENDANCE_LABEL[r.status] || r.status}</Badge>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </>
      )}

      <ConfirmDialog
        open={confirmOut}
        title="Clock out now?"
        message={todayRecord ? `You clocked in at ${fmtTime(todayRecord.clockIn)}. Days under 8 hours are recorded as short days.` : ""}
        confirmLabel="Clock out"
        loading={clocking === "out"}
        onConfirm={clockOut}
        onClose={() => setConfirmOut(false)}
      />
    </div>
  );
};

export default InternAttendance;
