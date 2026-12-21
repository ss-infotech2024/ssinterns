// Employer dashboard: overview, common intern database, bulk import,
// registration review and own account. All data access is enforced server-side.
import React, { useCallback, useEffect, useState } from "react";
import { Routes, Route, NavLink, Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { Toaster, toast } from "react-hot-toast";
import {
  LayoutDashboard, Users, FileUp, FileDown, Inbox, QrCode, UserRound, LogOut, Menu, X, UserPlus, CalendarPlus, ArrowRight, KeyRound,
} from "lucide-react";
import { formatDistanceToNowStrict } from "date-fns";
import { employerFetch, clearEmployerSession } from "../config/api";
import { PageHeader, Card, CardHeader, Button, Badge, Skeleton, ErrorState, StatCard, Field, inputClass } from "../employee/ui";
import InternDirectory from "../staff/InternDirectory";
import BulkImport from "../staff/BulkImport";
import Registrations from "../staff/Registrations";
import ExportInterns from "../staff/ExportInterns";
import SharedQrForms from "../staff/SharedQrForms";
import { workModeInfo } from "../constants/workModes";

const BASE = "/employer/dashboard";
// Every item maps to a real route below
const NAV = [
  { group: null, items: [{ to: "", label: "Overview", icon: LayoutDashboard, end: true }] },
  {
    group: "Intern Management",
    items: [
      { to: "interns/new", label: "Add New Intern", icon: UserPlus },
      { to: "interns", label: "All Interns", icon: Users, end: true },
      { to: "import", label: "Bulk Import", icon: FileUp },
      { to: "export", label: "Export Interns", icon: FileDown },
    ],
  },
  {
    group: "Registrations",
    items: [
      { to: "registrations", label: "Applications", icon: Inbox },
      { to: "qr", label: "QR Registration", icon: QrCode },
    ],
  },
  { group: "Account", items: [{ to: "account", label: "My Account", icon: UserRound }] },
];

const readEmployer = () => {
  try {
    return JSON.parse(localStorage.getItem("employerData") || "null");
  } catch {
    return null;
  }
};

/* ---------------- Overview ---------------- */
const Overview = () => {
  const [stats, setStats] = useState(null);
  const [pending, setPending] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const [s, r] = await Promise.all([employerFetch("/interns/stats"), employerFetch("/registration/submissions?status=pending&limit=5")]);
      setStats(s);
      setPending(r);
    } catch (err) {
      setError(err.message);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  if (error && !stats) return <ErrorState message={error} onRetry={load} />;
  const me = readEmployer();
  return (
    <div className="space-y-6">
      <PageHeader title={`Welcome${me?.name ? `, ${me.name.split(" ")[0]}` : ""}`} description="The intern database is shared — every employer and admin sees the same interns." />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard loading={!stats} label="Total interns" value={stats?.total ?? "—"} icon={Users} tone="violet" />
        <StatCard loading={!stats} label="Active internships" value={stats?.active ?? "—"} icon={Users} tone="green" />
        <StatCard loading={!stats} label="Added this month" value={stats?.addedThisMonth ?? "—"} icon={CalendarPlus} tone="blue" />
        <StatCard loading={!pending} label="Pending applications" value={pending?.counts?.pending ?? "—"} icon={Inbox} tone={pending?.counts?.pending ? "amber" : "slate"} />
      </div>
      <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
        <Card>
          <CardHeader title="Recently added interns" action={<Link to={`${BASE}/interns`} className="inline-flex items-center gap-1 text-xs font-medium text-violet-700">All interns <ArrowRight className="h-3.5 w-3.5" /></Link>} />
          {!stats ? <div className="space-y-2 p-4">{[0, 1, 2].map((n) => <Skeleton key={n} className="h-10" />)}</div> : (
            <ul className="divide-y divide-slate-100">
              {stats.recent.map((i) => (
                <li key={i._id} className="flex items-center gap-3 px-5 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-900">{i.name}</p>
                    <p className="truncate text-xs text-slate-500">{i.createdBy?.name ? `by ${i.createdBy.name} · ` : ""}{formatDistanceToNowStrict(new Date(i.createdAt), { addSuffix: true })}</p>
                  </div>
                  <Badge tone={{ WFO: "blue", WFH: "green", Hybrid: "violet" }[i.workMode] || "blue"}>{workModeInfo(i.workMode).short}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <CardHeader title="Waiting for review" action={<Link to={`${BASE}/registrations`} className="inline-flex items-center gap-1 text-xs font-medium text-violet-700">Review <ArrowRight className="h-3.5 w-3.5" /></Link>} />
          {!pending ? <div className="space-y-2 p-4">{[0, 1].map((n) => <Skeleton key={n} className="h-10" />)}</div> : pending.registrations.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-slate-500">No pending applications.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {pending.registrations.map((r) => (
                <li key={r._id} className="px-5 py-3">
                  <p className="truncate text-sm font-medium text-slate-900">{r.fullName}</p>
                  <p className="truncate text-xs text-slate-500">{r.program} · {r.college} · {formatDistanceToNowStrict(new Date(r.createdAt), { addSuffix: true })}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      <div className="flex flex-wrap gap-2">
        <Link to={`${BASE}/interns/new`} className="inline-flex h-10 items-center gap-2 rounded-lg bg-violet-600 px-4 text-sm font-medium text-white hover:bg-violet-700"><UserPlus className="h-4 w-4" />Add intern</Link>
        <Link to={`${BASE}/import`} className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"><FileUp className="h-4 w-4" />Bulk import</Link>
      </div>
    </div>
  );
};

/* ---------------- Account ---------------- */
const Account = () => {
  const [me, setMe] = useState(readEmployer());
  const [profile, setProfile] = useState({ name: me?.name || "", phone: me?.phone || "", organization: me?.organization || "" });
  const [pw, setPw] = useState({ currentPassword: "", newPassword: "", confirm: "" });
  const [saving, setSaving] = useState(false);
  const [pwSaving, setPwSaving] = useState(false);

  useEffect(() => {
    employerFetch("/employers/me").then((r) => {
      setMe(r.employer);
      setProfile({ name: r.employer.name, phone: r.employer.phone || "", organization: r.employer.organization || "" });
    }).catch(() => {});
  }, []);

  const saveProfile = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const r = await employerFetch("/employers/me", { method: "PATCH", body: profile });
      setMe(r.employer);
      localStorage.setItem("employerData", JSON.stringify(r.employer));
      toast.success("Profile saved");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const changePassword = async (e) => {
    e.preventDefault();
    if (pw.newPassword.length < 8) return toast.error("New password must be at least 8 characters");
    if (pw.newPassword !== pw.confirm) return toast.error("Passwords don't match");
    setPwSaving(true);
    try {
      const r = await employerFetch("/employers/me/password", { method: "PATCH", body: { currentPassword: pw.currentPassword, newPassword: pw.newPassword } });
      if (r.token) localStorage.setItem("employerToken", r.token);
      setPw({ currentPassword: "", newPassword: "", confirm: "" });
      toast.success("Password changed");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setPwSaving(false);
    }
  };

  return (
    <div>
      <PageHeader title="My account" description={me?.email} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Profile" />
          <form onSubmit={saveProfile} className="space-y-4 p-5">
            <Field label="Name" htmlFor="ac-name"><input id="ac-name" value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} className={inputClass} /></Field>
            <Field label="Phone" htmlFor="ac-phone"><input id="ac-phone" value={profile.phone} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} className={inputClass} /></Field>
            <Field label="Organization" htmlFor="ac-org"><input id="ac-org" value={profile.organization} onChange={(e) => setProfile({ ...profile, organization: e.target.value })} className={inputClass} /></Field>
            <p className="text-xs text-slate-500">Your email and account status are managed by the administrator.</p>
            <Button type="submit" loading={saving}>Save profile</Button>
          </form>
        </Card>
        <Card>
          <CardHeader title="Change password" />
          <form onSubmit={changePassword} className="space-y-4 p-5">
            <Field label="Current password" htmlFor="ac-cur"><input id="ac-cur" type="password" autoComplete="current-password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} className={inputClass} /></Field>
            <Field label="New password" htmlFor="ac-new" hint="At least 8 characters"><input id="ac-new" type="password" autoComplete="new-password" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} className={inputClass} /></Field>
            <Field label="Confirm new password" htmlFor="ac-conf"><input id="ac-conf" type="password" autoComplete="new-password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} className={inputClass} /></Field>
            <Button type="submit" icon={KeyRound} loading={pwSaving}>Update password</Button>
          </form>
        </Card>
      </div>
    </div>
  );
};

/* ---------------- Layout ---------------- */
const SideNav = ({ onNavigate }) => {
  const me = readEmployer();
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center gap-2.5 px-5">
        <img src="/logo.jpg" alt="" className="h-8 w-8 rounded-lg object-cover" />
        <div className="leading-tight">
          <p className="text-sm font-semibold text-slate-900">SS Infotech</p>
          <p className="text-[11px] text-slate-500">Employer portal</p>
        </div>
      </div>
      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-3" aria-label="Main">
        {NAV.map((g) => (
          <div key={g.group || "top"}>
            {g.group && <p className="mb-1 px-3 text-[11px] font-medium uppercase tracking-wider text-slate-400">{g.group}</p>}
            <ul className="space-y-0.5">
              {g.items.map((item) => (
                <li key={item.to}>
                  <NavLink to={item.to ? `${BASE}/${item.to}` : BASE} end={item.end} onClick={onNavigate}
                    className={({ isActive }) => `flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${isActive ? "bg-violet-50 font-medium text-violet-700" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"}`}>
                    <item.icon className="h-4 w-4" />{item.label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      {me && (
        <div className="m-3 rounded-xl border border-slate-200 p-3">
          <p className="truncate text-sm font-medium text-slate-900">{me.name}</p>
          <p className="truncate text-xs text-slate-500">{me.organization || me.email}</p>
        </div>
      )}
    </div>
  );
};

const EmployerDashboard = () => {
  const [drawer, setDrawer] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => setDrawer(false), [location.pathname]);

  if (!localStorage.getItem("employerToken")) return <Navigate to="/employer/login" replace />;

  const logout = () => {
    clearEmployerSession();
    navigate("/employer/login", { replace: true });
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <Toaster position="top-right" toastOptions={{ className: "text-sm" }} />
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 border-r border-slate-200 bg-white lg:block"><SideNav /></aside>
      {drawer && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setDrawer(false)} aria-hidden />
          <aside className="relative h-full w-72 max-w-[85vw] bg-white shadow-xl">
            <button onClick={() => setDrawer(false)} className="absolute right-3 top-4 rounded-md p-1.5 text-slate-400 hover:bg-slate-100" aria-label="Close menu"><X className="h-5 w-5" /></button>
            <SideNav onNavigate={() => setDrawer(false)} />
          </aside>
        </div>
      )}
      <div className="lg:pl-60">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur sm:px-6">
          <button onClick={() => setDrawer(true)} className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 lg:hidden" aria-label="Open menu"><Menu className="h-5 w-5" /></button>
          <div className="flex-1" />
          <Button variant="ghost" size="sm" icon={LogOut} onClick={logout}>Log out</Button>
        </header>
        <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6">
          <Routes>
            <Route index element={<Overview />} />
            <Route path="interns" element={<InternDirectory api={employerFetch} />} />
            <Route path="interns/new" element={<InternDirectory api={employerFetch} startWithAdd onAddClosed={() => navigate(`${BASE}/interns`)} />} />
            <Route path="import" element={<BulkImport api={employerFetch} />} />
            <Route path="export" element={<ExportInterns api={employerFetch} />} />
            <Route path="registrations" element={<Registrations api={employerFetch} />} />
            <Route path="qr" element={<SharedQrForms api={employerFetch} applicationsPath={`${BASE}/registrations`} />} />
            <Route path="account" element={<Account />} />
            <Route path="*" element={<Navigate to={BASE} replace />} />
          </Routes>
        </main>
      </div>
    </div>
  );
};

export default EmployerDashboard;
