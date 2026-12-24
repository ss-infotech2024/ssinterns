import React, { useCallback, useEffect, useState } from "react";
import { toast } from "react-hot-toast";
import { Mail, Phone, Briefcase, Building2, CalendarDays, Hourglass, KeyRound, Eye, EyeOff, Lock, Users, MapPin, UserCheck } from "lucide-react";
import { internFetch } from "../../config/api";
import { PageHeader, Card, CardHeader, Button, Badge, Skeleton, ErrorState, Field, inputClass } from "../ui";
import { fmtDate, departmentName, workModeDisplay } from "../lib/format";
import { TECHNOLOGIES, OTHER, listedTechnology } from "../../constants/technologies";
import InternshipDetailsCard from "../components/InternshipDetailsCard";

// Editable profile fields (strings, as held by the form)
const toForm = (e) => {
  const program = String(e.program || "").trim();
  const listed = listedTechnology(program);
  return {
    name: e.name || "", email: e.email || "", phone: e.phone || "",
    tech: listed || (program ? OTHER : ""), otherTech: listed ? "" : program,
    college: e.college || "", degree: e.degree || "", graduationYear: e.graduationYear ? String(e.graduationYear) : "",
  };
};
const programOf = (f) => (f.tech === OTHER ? f.otherTech.trim() : f.tech);
const THIS_YEAR = new Date().getFullYear();
const YEARS = Array.from({ length: 16 }, (_, i) => THIS_YEAR + 4 - i);

const STATUS_TONE = { Ongoing: "green", Completed: "violet", Discontinued: "slate" };
const initials = (name = "") => name.split(" ").filter(Boolean).slice(0, 2).map((s) => s[0]?.toUpperCase()).join("") || "?";

const durationLabel = (start, end) => {
  if (!start || !end) return "—";
  const days = Math.round((new Date(end) - new Date(start)) / 86400000);
  if (days < 0) return "—";
  const months = Math.round(days / 30);
  return months >= 1 ? `${months} month${months > 1 ? "s" : ""} (${days} days)` : `${days} days`;
};

const PasswordInput = ({ id, value, onChange, autoComplete }) => {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input id={id} type={show ? "text" : "password"} value={value} onChange={onChange} autoComplete={autoComplete} className={`${inputClass} pr-10`} />
      <button type="button" onClick={() => setShow((s) => !s)} className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-slate-400 hover:text-slate-600" aria-label={show ? "Hide password" : "Show password"}>
        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
};

const Profile = () => {
  const [me, setMe] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [form, setForm] = useState(toForm({}));
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [pw, setPw] = useState({ currentPassword: "", newPassword: "", confirmPassword: "" });
  const [pwErrors, setPwErrors] = useState({});
  const [pwSaving, setPwSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await internFetch("/employee/me");
      setMe(res.employee);
      setForm(toForm(res.employee));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const dirty = me && JSON.stringify(form) !== JSON.stringify(toForm(me));
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const saveProfile = async (e) => {
    e.preventDefault();
    const next = {};
    if (!form.name.trim()) next.name = "Name is required";
    if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) next.email = "Enter a valid email";
    if (form.phone.trim() && !/^[+\d][\d\s-]{6,19}$/.test(form.phone.trim())) next.phone = "Enter a valid phone number";
    if (form.tech === OTHER && !form.otherTech.trim()) next.otherTech = "Type your technology";
    setErrors(next);
    if (Object.keys(next).length) return;

    setSaving(true);
    try {
      const body = {
        name: form.name, email: form.email, phone: form.phone, program: programOf(form),
        college: form.college, degree: form.degree, graduationYear: form.graduationYear || null,
      };
      const res = await internFetch("/employee/update-profile", { method: "PATCH", body });
      const updated = { ...me, ...res.employee };
      setMe(updated);
      try {
        const stored = JSON.parse(localStorage.getItem("employeeData") || "{}");
        localStorage.setItem("employeeData", JSON.stringify({ ...stored, name: updated.name, email: updated.email, phone: updated.phone }));
        localStorage.setItem("employeeEmail", updated.email);
      } catch {
        // storage unavailable
      }
      window.dispatchEvent(new CustomEvent("intern-profile-updated", { detail: { profileMissing: updated.profileMissing || [] } }));
      toast.success(updated.profileMissing?.length ? "Profile updated" : "Profile complete — thank you!");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const changePassword = async (e) => {
    e.preventDefault();
    const next = {};
    if (!pw.currentPassword) next.currentPassword = "Enter your current password";
    if (pw.newPassword.length < 6) next.newPassword = "Use at least 6 characters";
    else if (pw.newPassword === pw.currentPassword) next.newPassword = "Choose a different password";
    if (pw.confirmPassword !== pw.newPassword) next.confirmPassword = "Passwords don't match";
    setPwErrors(next);
    if (Object.keys(next).length) return;

    setPwSaving(true);
    try {
      await internFetch("/employee/me/change-password", { method: "PATCH", body: pw });
      toast.success("Password changed");
      setPw({ currentPassword: "", newPassword: "", confirmPassword: "" });
    } catch (err) {
      if (/current password/i.test(err.message)) setPwErrors({ currentPassword: err.message });
      else toast.error(err.message);
    } finally {
      setPwSaving(false);
    }
  };

  if (loading && !me) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-40 rounded-xl" />
        <Skeleton className="h-64 rounded-xl" />
      </div>
    );
  }
  if (error && !me) return <ErrorState message={error} onRetry={load} />;

  const status = me.internshipStatus || "Ongoing";
  const details = [
    { icon: Briefcase, label: "Role", value: me.position || "Intern" },
    { icon: Building2, label: "Department", value: departmentName(me.department) },
    { icon: Users, label: "Batch", value: me.batch || "—" },
    { icon: MapPin, label: "Work mode", value: workModeDisplay(me.workMode).label },
    { icon: CalendarDays, label: "Joined", value: fmtDate(me.joiningDate) },
    { icon: CalendarDays, label: "Internship ends", value: me.internshipEndDate ? fmtDate(me.internshipEndDate) : "Not set" },
    { icon: Hourglass, label: "Duration", value: durationLabel(me.joiningDate, me.internshipEndDate) },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title="My Profile" description="Your internship details and account settings." />

      {me.profileMissing?.length > 0 && (
        <div className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900" role="status">
          <UserCheck className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <div>
            <p className="font-medium">Please complete your profile</p>
            <p className="mt-0.5">Still missing: {me.profileMissing.map((m) => m.label).join(", ")}. Fill them in under “Personal details” below and save.</p>
          </div>
        </div>
      )}

      <Card className="p-5 sm:p-6">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
          <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-violet-100 text-xl font-semibold text-violet-700">{initials(me.name)}</span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-lg font-semibold text-slate-900">{me.name}</h2>
              <Badge tone={STATUS_TONE[status] || "slate"} dot>{status}</Badge>
              <Badge tone={workModeDisplay(me.workMode).tone}>{workModeDisplay(me.workMode).short}</Badge>
              {me.status !== "Active" && <Badge tone="red">Account inactive</Badge>}
            </div>
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-500">
              <span className="inline-flex items-center gap-1.5"><Mail className="h-3.5 w-3.5" />{me.email}</span>
              {me.phone && <span className="inline-flex items-center gap-1.5"><Phone className="h-3.5 w-3.5" />{me.phone}</span>}
              <span>Login: <span className="font-medium text-slate-700">{me.loginId}</span></span>
            </div>
          </div>
        </div>
        <dl className="mt-6 grid grid-cols-1 gap-4 border-t border-slate-100 pt-5 sm:grid-cols-2 lg:grid-cols-3">
          {details.map((d) => (
            <div key={d.label} className="flex items-start gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500"><d.icon className="h-4 w-4" /></span>
              <div className="min-w-0">
                <dt className="text-xs text-slate-500">{d.label}</dt>
                <dd className="truncate text-sm font-medium text-slate-800">{d.value}</dd>
              </div>
            </div>
          ))}
        </dl>
        <p className="mt-5 flex items-center gap-1.5 text-xs text-slate-500"><Lock className="h-3.5 w-3.5" />Role, department, batch and work mode are managed by your coordinator.</p>
      </Card>

      {me.employeeType === "Intern" && <InternshipDetailsCard />}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Personal details" subtitle="Keep your contact and academic details up to date" />
          <form onSubmit={saveProfile} className="space-y-4 p-5" noValidate>
            <Field label="Full name" htmlFor="p-name" error={errors.name} required>
              <input id="p-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputClass} maxLength={100} autoComplete="name" />
            </Field>
            <Field label="Email" htmlFor="p-email" error={errors.email} required>
              <input id="p-email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={inputClass} autoComplete="email" />
            </Field>
            <Field label="Phone" htmlFor="p-phone" error={errors.phone}>
              <input id="p-phone" type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={inputClass} placeholder="+91 98765 43210" autoComplete="tel" />
            </Field>
            {!me.program && <Field label="Development / Technology" htmlFor="p-tech">
              <select id="p-tech" value={form.tech} onChange={set("tech")} className={inputClass}>
                <option value="">Select technology…</option>
                {TECHNOLOGIES.map((t) => <option key={t} value={t}>{t}</option>)}
                <option value={OTHER}>Other (type it)</option>
              </select>
            </Field>}
            {!me.program && form.tech === OTHER && (
              <Field label="Your technology" htmlFor="p-tech-other" error={errors.otherTech}>
                <input id="p-tech-other" value={form.otherTech} onChange={set("otherTech")} className={inputClass} maxLength={60} placeholder="e.g. Rust, Salesforce" />
              </Field>
            )}
            {!me.college && <Field label="College" htmlFor="p-college">
              <input id="p-college" value={form.college} onChange={set("college")} className={inputClass} maxLength={150} />
            </Field>}
            <div className="grid gap-4 sm:grid-cols-2">
              {!me.degree && <Field label="Degree / course" htmlFor="p-degree">
                <input id="p-degree" value={form.degree} onChange={set("degree")} className={inputClass} maxLength={100} placeholder="e.g. B.Tech, BCA" />
              </Field>}
              <Field label="Graduation year" htmlFor="p-grad">
                <select id="p-grad" value={form.graduationYear} onChange={set("graduationYear")} className={inputClass}>
                  <option value="">Select year…</option>
                  {[...new Set([...YEARS, ...(form.graduationYear ? [Number(form.graduationYear)] : [])])].sort((a, b) => b - a).map((y) => <option key={y} value={y}>{y}</option>)}
                </select>
              </Field>
            </div>
            <div className="flex gap-2">
              <Button type="submit" loading={saving} disabled={!dirty}>Save changes</Button>
              {dirty && <Button variant="ghost" onClick={() => { setForm(toForm(me)); setErrors({}); }}>Discard</Button>}
            </div>
          </form>
        </Card>

        <Card>
          <CardHeader title="Change password" subtitle="Use at least 6 characters" />
          <form onSubmit={changePassword} className="space-y-4 p-5" noValidate>
            <Field label="Current password" htmlFor="pw-cur" error={pwErrors.currentPassword}>
              <PasswordInput id="pw-cur" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} autoComplete="current-password" />
            </Field>
            <Field label="New password" htmlFor="pw-new" error={pwErrors.newPassword}>
              <PasswordInput id="pw-new" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} autoComplete="new-password" />
            </Field>
            <Field label="Confirm new password" htmlFor="pw-conf" error={pwErrors.confirmPassword}>
              <PasswordInput id="pw-conf" value={pw.confirmPassword} onChange={(e) => setPw({ ...pw, confirmPassword: e.target.value })} autoComplete="new-password" />
            </Field>
            <Button type="submit" icon={KeyRound} loading={pwSaving}>Update password</Button>
          </form>
        </Card>
      </div>
    </div>
  );
};

export default Profile;
