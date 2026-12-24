import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { Routes, Route, NavLink, Link, useNavigate, useLocation, Navigate } from "react-router-dom";
import { Toaster, toast } from "react-hot-toast";
import {
  LayoutDashboard, ListChecks, Send, CalendarCheck, TrendingUp, Megaphone, FileText, UserRound,
  GraduationCap, QrCode, Users, Wallet, Bell, Menu, X, LogOut, ChevronDown, CheckCheck, Loader2, UserCheck, MapPinOff, RotateCcw,
} from "lucide-react";
import { clockInWithLocation, announceAttendanceChange } from "../lib/attendance";
import { Modal, Button } from "../ui";

// Pages
import InternOverview from "../pages/InternOverview";
import MyTasks from "../pages/EmployeeTasks";
import MySubmissions from "../pages/MySubmissions";
import InternAttendance from "../pages/EmployeeAttendance";
import Performance from "../pages/Performance";
import Announcements from "../pages/Announcements";
import Profile from "../pages/EmployeeSettings";
import Expense from "../pages/Expense";
import QRStudentAttendance from "../pages/QRStudentAttendance";
import StudentAttendance from "../pages/StudentAttendance";
import LeadManagement from "../pages/LeadManagement";
import LeaveApplicationForm from "../pages/LeaveApplicaationForm";
import { internFetch, clearInternSession } from "../../config/api";
import { fmtRelative, fmtTime, readStoredIntern } from "../lib/format";

const BASE = "/employee/dashboard";

// Navigation, grouped. `interns: false` = only for non-intern accounts (existing rule).
const NAV = [
  {
    group: "Internship",
    items: [
      { to: "", label: "Overview", icon: LayoutDashboard, end: true },
      { to: "my/tasks", label: "My Tasks", icon: ListChecks },
      { to: "submissions", label: "Submissions", icon: Send },
      { to: "attendance", label: "Attendance", icon: CalendarCheck },
      { to: "performance", label: "Performance", icon: TrendingUp },
    ],
  },
  {
    group: "Updates & requests",
    items: [
      { to: "announcements", label: "Announcements", icon: Megaphone },
      { to: "leaverequest", label: "Leave Requests", icon: FileText },
    ],
  },
  {
    group: "Workspace",
    items: [
      { to: "leadmanagement", label: "Lead Management", icon: Users },
      { to: "students", label: "Students Attendance", icon: GraduationCap, interns: false },
      { to: "QRstudentattendance", label: "Student QR Attendance", icon: QrCode, interns: false },
      { to: "expense", label: "Expenses", icon: Wallet },
    ],
  },
  {
    group: "Account",
    items: [{ to: "profile", label: "My Profile", icon: UserRound }],
  },
];

const MOBILE_TABS = [
  { to: "", label: "Overview", icon: LayoutDashboard, end: true },
  { to: "my/tasks", label: "Tasks", icon: ListChecks },
  { to: "attendance", label: "Attendance", icon: CalendarCheck },
  { to: "profile", label: "Profile", icon: UserRound },
];

// Paths an intern may open (sub-paths included). Mirrors the previous rule set.
const INTERN_ALLOWED = ["", "my/tasks", "submissions", "attendance", "performance", "announcements",
  "leaverequest", "leadmanagement", "expense", "profile", "settings", "task"];

const initials = (name = "") => name.split(" ").filter(Boolean).slice(0, 2).map((s) => s[0]?.toUpperCase()).join("") || "?";

/* ---------------- Notifications ---------------- */
const NotificationBell = () => {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(false);
  const ref = useRef(null);
  const navigate = useNavigate();

  const load = useCallback(async () => {
    try {
      const data = await internFetch("/employee/my/notifications?limit=15");
      setItems(data.notifications || []);
      setUnread(data.unread || 0);
    } catch {
      // the bell is non-critical; keep the last known state
    }
  }, []);

  useEffect(() => {
    load();
    // Notifications: refresh every minute while visible, and on returning to the tab
    const id = setInterval(() => { if (document.visibilityState === "visible") load(); }, 60_000);
    const onVisible = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onVisible);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", onVisible); };
  }, [load]);

  useEffect(() => {
    if (!open) return undefined;
    const onClick = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const markAll = async () => {
    setLoading(true);
    try {
      await internFetch("/employee/my/notifications/read", { method: "PATCH", body: {} });
      setItems((list) => list.map((n) => ({ ...n, read: true })));
      setUnread(0);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  const openItem = async (n) => {
    setOpen(false);
    if (!n.read) {
      setItems((list) => list.map((x) => (x._id === n._id ? { ...x, read: true } : x)));
      setUnread((u) => Math.max(0, u - 1));
      internFetch("/employee/my/notifications/read", { method: "PATCH", body: { id: n._id } }).catch(() => {});
    }
    if (n.link) navigate(n.link);
  };

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => { setOpen((o) => !o); if (!open) load(); }}
        className="relative flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
        aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}
        aria-expanded={open}
      >
        <Bell className="h-[18px] w-[18px]" />
        {unread > 0 && (
          <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-semibold text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="fixed inset-x-3 top-16 z-40 rounded-xl border border-slate-200 bg-white shadow-lg sm:absolute sm:inset-x-auto sm:right-0 sm:top-11 sm:w-96">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <p className="text-sm font-semibold text-slate-900">Notifications</p>
            {unread > 0 && (
              <button onClick={markAll} disabled={loading} className="inline-flex items-center gap-1 text-xs font-medium text-violet-700 hover:text-violet-800">
                {loading ? <Loader2 className="h-3 w-3 animate-spin" /> : <CheckCheck className="h-3.5 w-3.5" />} Mark all read
              </button>
            )}
          </div>
          <ul className="max-h-96 overflow-y-auto py-1">
            {items.length === 0 ? (
              <li className="px-4 py-10 text-center text-sm text-slate-500">You're all caught up.</li>
            ) : items.map((n) => (
              <li key={n._id}>
                <button onClick={() => openItem(n)} className="flex w-full gap-3 px-4 py-3 text-left hover:bg-slate-50">
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.read ? "bg-transparent" : "bg-violet-600"}`} aria-hidden />
                  <span className="min-w-0">
                    <span className={`block truncate text-sm ${n.read ? "text-slate-600" : "font-medium text-slate-900"}`}>{n.title}</span>
                    {n.message && <span className="mt-0.5 line-clamp-2 block text-xs text-slate-500">{n.message}</span>}
                    <span className="mt-1 block text-[11px] text-slate-400">{fmtRelative(n.createdAt)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

/* ---------------- Account menu ---------------- */
const AccountMenu = ({ employee, onLogout }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onClick = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 rounded-lg p-1 pr-2 hover:bg-slate-100"
        aria-expanded={open} aria-label="Account menu"
      >
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-violet-100 text-xs font-semibold text-violet-700">
          {initials(employee?.name)}
        </span>
        <span className="hidden max-w-[140px] truncate text-sm font-medium text-slate-700 md:block">{employee?.name}</span>
        <ChevronDown className="hidden h-4 w-4 text-slate-400 md:block" />
      </button>
      {open && (
        <div className="absolute right-0 top-11 z-40 w-56 rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
          <div className="border-b border-slate-100 px-4 py-3">
            <p className="truncate text-sm font-medium text-slate-900">{employee?.name}</p>
            <p className="truncate text-xs text-slate-500">{employee?.email}</p>
          </div>
          <Link to={`${BASE}/profile`} onClick={() => setOpen(false)} className="flex items-center gap-2 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50">
            <UserRound className="h-4 w-4" /> My profile
          </Link>
          <button onClick={onLogout} className="flex w-full items-center gap-2 px-4 py-2 text-sm text-rose-600 hover:bg-rose-50">
            <LogOut className="h-4 w-4" /> Log out
          </button>
        </div>
      )}
    </div>
  );
};

/* ---------------- Sidebar content (desktop + mobile drawer) ---------------- */
const SidebarNav = ({ groups, employee, isIntern, onNavigate }) => (
  <div className="flex h-full flex-col">
    <div className="flex h-16 items-center gap-2.5 px-5">
      <img src="/logo.jpg" alt="" className="h-8 w-8 rounded-lg object-cover" />
      <div className="leading-tight">
        <p className="text-sm font-semibold text-slate-900">SS Interns</p>
        <p className="text-[11px] text-slate-500">{isIntern ? "Intern portal" : "Team portal"}</p>
      </div>
    </div>
    <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-3" aria-label="Main">
      {groups.map((g) => (
        <div key={g.group}>
          <p className="mb-1 px-3 text-[11px] font-medium uppercase tracking-wider text-slate-400">{g.group}</p>
          <ul className="space-y-0.5">
            {g.items.map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to ? `${BASE}/${item.to}` : BASE}
                  end={item.end}
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    `flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${
                      isActive ? "bg-violet-50 font-medium text-violet-700" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                    }`
                  }
                >
                  <item.icon className="h-4 w-4 shrink-0" />
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
    {employee && (
      <div className="m-3 rounded-xl border border-slate-200 p-3">
        <p className="truncate text-sm font-medium text-slate-900">{employee.name}</p>
        <p className="truncate text-xs text-slate-500">{employee.position || (isIntern ? "Intern" : "Team member")}</p>
      </div>
    )}
  </div>
);

/* ==================== MAIN LAYOUT ==================== */
const DashboardEmployee = () => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const [employee, setEmployee] = useState(readStoredIntern);

  // Profile details the intern still has to fill in (from /employee/me)
  const [missing, setMissing] = useState([]);
  const [promptOpen, setPromptOpen] = useState(false);

  // Keep the header in sync when the profile page saves changes
  useEffect(() => {
    const sync = (e) => {
      setEmployee(readStoredIntern());
      if (Array.isArray(e?.detail?.profileMissing)) setMissing(e.detail.profileMissing);
    };
    window.addEventListener("intern-profile-updated", sync);
    return () => window.removeEventListener("intern-profile-updated", sync);
  }, []);

  const isIntern = employee?.employeeType === "Intern";

  // Automatic clock-in on the first sign-in of the day. The server creates
  // today's record only once (refreshes / other tabs just get it back) and
  // decides from the work mode whether the office location is required.
  const [autoClock, setAutoClock] = useState({ state: "idle", message: "" });
  const runAutoClockIn = useCallback(async () => {
    setAutoClock({ state: "working", message: "" });
    try {
      const res = await clockInWithLocation("/attendance/auto-clock-in");
      setAutoClock({ state: "done", message: "" });
      if (res.created) {
        toast.success(`Clocked in automatically at ${fmtTime(res.attendance?.clockIn)}`);
        announceAttendanceChange();
      }
    } catch (err) {
      setAutoClock({ state: "error", message: err.message, retryable: !!(err.locationError || err.outsideOffice || err.data?.needsLocation) });
    }
  }, []);
  useEffect(() => {
    if (isIntern) runAutoClockIn();
  }, [isIntern, runAutoClockIn]);

  // After login, ask interns with an incomplete profile to complete it
  // (once per login session; a banner stays until it is complete)
  useEffect(() => {
    if (!isIntern) return;
    let cancelled = false;
    internFetch("/employee/me")
      .then((res) => {
        if (cancelled) return;
        const list = res.employee?.profileMissing || [];
        setMissing(list);
        if (!list.length) return;
        let key = "";
        try {
          key = `profilePrompted:${String(localStorage.getItem("employeeToken") || "").slice(-16)}`;
          if (sessionStorage.getItem(key)) return;
          sessionStorage.setItem(key, "1");
        } catch {
          // storage unavailable: still show the prompt
        }
        if (!location.pathname.startsWith(`${BASE}/profile`)) setPromptOpen(true);
      })
      .catch(() => {});
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isIntern]);
  const groups = useMemo(
    () => NAV.map((g) => ({ ...g, items: g.items.filter((i) => !(isIntern && i.interns === false)) })).filter((g) => g.items.length),
    [isIntern]
  );

  const subPath = location.pathname.replace(BASE, "").replace(/^\/|\/$/g, "");
  const allowed = !isIntern || INTERN_ALLOWED.some((p) => subPath === p || (p && subPath.startsWith(`${p}/`)));

  useEffect(() => setDrawerOpen(false), [location.pathname]);

  const handleLogout = () => {
    clearInternSession();
    navigate("/employee/login", { replace: true });
  };

  if (!localStorage.getItem("employeeToken")) return <Navigate to="/employee/login" replace />;
  if (!allowed) return <Navigate to={BASE} replace />;

  return (
    <div className="min-h-screen bg-slate-50">
      <Toaster position="top-right" toastOptions={{ className: "text-sm", duration: 3500 }} />
      <Modal
        open={promptOpen}
        onClose={() => setPromptOpen(false)}
        title="Complete your profile"
        footer={
          <>
            <Button variant="secondary" onClick={() => setPromptOpen(false)}>Later</Button>
            <Button icon={UserCheck} onClick={() => { setPromptOpen(false); navigate(`${BASE}/profile`); }}>Complete profile</Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">Welcome! Please add the following details to your profile:</p>
        <ul className="mt-3 list-inside list-disc space-y-1 text-sm text-slate-800">
          {missing.map((m) => <li key={m.field}>{m.label}</li>)}
        </ul>
      </Modal>

      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-slate-200 bg-white lg:block">
        <SidebarNav groups={groups} employee={employee} isIntern={isIntern} />
      </aside>

      {/* Mobile drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setDrawerOpen(false)} aria-hidden />
          <aside className="relative h-full w-72 max-w-[85vw] bg-white shadow-xl">
            <button
              onClick={() => setDrawerOpen(false)}
              className="absolute right-3 top-4 rounded-md p-1.5 text-slate-400 hover:bg-slate-100"
              aria-label="Close menu"
            >
              <X className="h-5 w-5" />
            </button>
            <SidebarNav groups={groups} employee={employee} isIntern={isIntern} onNavigate={() => setDrawerOpen(false)} />
          </aside>
        </div>
      )}

      <div className="lg:pl-64">
        {/* Top bar */}
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur sm:px-6">
          <button
            onClick={() => setDrawerOpen(true)}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 lg:hidden"
            aria-label="Open menu"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1">
            {employee?.internshipStatus && employee.internshipStatus !== "Ongoing" && (
              <span className="text-xs text-slate-500">Internship {employee.internshipStatus.toLowerCase()}</span>
            )}
          </div>
          <NotificationBell />
          <AccountMenu employee={employee} onLogout={handleLogout} />
        </header>

        <main className="mx-auto w-full max-w-6xl px-4 pb-24 pt-6 sm:px-6 lg:pb-10">
          {/* Staff ("Employee") accounts don't manage interns here: that's the
              separate Employer portal with its own accounts. Point them to it. */}
          {!isIntern && subPath === "" && (
            <div className="mb-6 flex flex-col gap-3 rounded-xl border border-violet-200 bg-violet-50 p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
              <p className="text-violet-900">
                <span className="font-medium">Looking to add or manage interns?</span>{" "}
                That's done in the Employer portal, which uses a separate employer login created by the admin.
              </p>
              <Link to="/employer/login" className="shrink-0 font-medium text-violet-700 hover:text-violet-900 hover:underline">
                Go to employer sign-in →
              </Link>
            </div>
          )}
          {isIntern && autoClock.state === "error" && (
            <div className="mb-6 flex flex-col gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm sm:flex-row sm:items-center sm:justify-between" role="alert">
              <p className="flex gap-2 text-rose-900">
                <MapPinOff className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <span><span className="font-medium">Attendance not marked.</span> {autoClock.message}</span>
              </p>
              <button
                type="button"
                onClick={runAutoClockIn}
                className="inline-flex shrink-0 items-center gap-1.5 font-medium text-rose-700 hover:text-rose-900 hover:underline"
              >
                <RotateCcw className="h-4 w-4" /> Retry
              </button>
            </div>
          )}
          {isIntern && autoClock.state === "working" && (
            <p className="mb-4 flex items-center gap-2 text-xs text-slate-500" role="status">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Marking today's attendance…
            </p>
          )}
          {isIntern && missing.length > 0 && subPath !== "profile" && (
            <div className="mb-6 flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm sm:flex-row sm:items-center sm:justify-between" role="status">
              <p className="flex gap-2 text-amber-900">
                <UserCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <span><span className="font-medium">Complete your profile.</span> Missing: {missing.map((m) => m.label).join(", ")}.</span>
              </p>
              <Link to={`${BASE}/profile`} className="shrink-0 font-medium text-amber-800 hover:text-amber-950 hover:underline">
                Complete profile →
              </Link>
            </div>
          )}
          <Routes>
            <Route index element={<InternOverview />} />
            <Route path="my/tasks" element={<MyTasks />} />
            <Route path="submissions" element={<MySubmissions />} />
            <Route path="attendance" element={<InternAttendance />} />
            <Route path="performance" element={<Performance />} />
            <Route path="announcements" element={<Announcements />} />
            <Route path="profile" element={<Profile />} />
            <Route path="settings" element={<Navigate to={`${BASE}/profile`} replace />} />
            <Route path="task" element={<Navigate to={`${BASE}/my/tasks`} replace />} />
            <Route path="leaverequest" element={<LeaveApplicationForm />} />
            <Route path="leadmanagement" element={<LeadManagement />} />
            <Route path="expense" element={<Expense />} />
            {!isIntern && (
              <>
                <Route path="students" element={<StudentAttendance />} />
                <Route path="QRstudentattendance" element={<QRStudentAttendance />} />
              </>
            )}
            <Route path="*" element={<Navigate to={BASE} replace />} />
          </Routes>
        </main>
      </div>

      {/* Mobile bottom navigation */}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden" aria-label="Quick">
        <ul className="grid grid-cols-4">
          {MOBILE_TABS.map((t) => (
            <li key={t.to}>
              <NavLink
                to={t.to ? `${BASE}/${t.to}` : BASE}
                end={t.end}
                className={({ isActive }) =>
                  `flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${isActive ? "text-violet-700" : "text-slate-500"}`
                }
              >
                <t.icon className="h-5 w-5" />
                {t.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
};

export default DashboardEmployee;
