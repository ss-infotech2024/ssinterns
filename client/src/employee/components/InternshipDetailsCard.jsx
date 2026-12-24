// "Internship details" on My Profile, with the intern's ONE-TIME self update.
// The server enforces the one-time rule; this only reflects it.
import React, { useCallback, useEffect, useState } from "react";
import { toast } from "react-hot-toast";
import { CalendarDays, GraduationCap, Hourglass, Layers, Pencil, Lock, Building2, BookOpen } from "lucide-react";
import { internFetch } from "../../config/api";
import { Card, CardHeader, Button, Modal, Field, inputClass, Skeleton } from "../ui";
import { fmtDate } from "../lib/format";
import { OTHER, listedTechnology } from "../../constants/technologies";

const USED_MESSAGE = "You have already used your one-time profile update. Contact the administrator for any further changes.";
const DAY_MS = 86400000;
const toInput = (d) => (d ? new Date(d).toISOString().slice(0, 10) : "");
// Same rule as the server: months = round(days / 30)
const monthsBetween = (start, end) => {
  if (!start || !end) return null;
  const days = Math.round((new Date(end) - new Date(start)) / DAY_MS);
  return days > 0 ? Math.max(1, Math.round(days / 30)) : null;
};
const addMonths = (iso, n) => {
  const [y, m, d] = iso.split("-").map(Number);
  const r = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(r.getUTCFullYear(), r.getUTCMonth() + 1, 0)).getUTCDate();
  r.setUTCDate(Math.min(d, last));
  return r.toISOString().slice(0, 10);
};
const monthsLabel = (n) => (n ? `${n} month${n > 1 ? "s" : ""}` : "—");

const toForm = (d) => {
  const listed = listedTechnology(d.domain);
  return {
    startDate: toInput(d.startDate), endDate: toInput(d.endDate), durationMonths: d.durationMonths ? String(d.durationMonths) : "",
    course: d.course || "", domain: listed || (d.domain ? OTHER : ""), otherDomain: listed ? "" : d.domain || "",
    college: d.college || "", branch: d.branch || "",
  };
};

const InternshipDetailsCard = () => {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState([]);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      setInfo(await internFetch("/employee/me/internship-details"));
      setError("");
    } catch (err) {
      setError(err.message);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  // Keep dates and duration consistent: a new start/duration moves the end date,
  // a new end date recalculates the duration
  const setStart = (e) => setForm((f) => {
    const startDate = e.target.value;
    const endDate = startDate && f.durationMonths ? addMonths(startDate, Number(f.durationMonths)) : f.endDate;
    return { ...f, startDate, endDate };
  });
  const setDuration = (e) => setForm((f) => {
    const durationMonths = e.target.value;
    return { ...f, durationMonths, endDate: f.startDate && durationMonths ? addMonths(f.startDate, Number(durationMonths)) : f.endDate };
  });
  const setEnd = (e) => setForm((f) => {
    const endDate = e.target.value;
    const m = monthsBetween(f.startDate, endDate);
    return { ...f, endDate, durationMonths: m ? String(m) : "" };
  });

  const openForm = () => { setForm(toForm(info.details)); setErrors([]); setOpen(true); };

  const save = async (e) => {
    e.preventDefault();
    const local = [];
    if (!form.startDate) local.push("Choose the internship start date");
    if (!form.endDate) local.push("Choose the internship end date or a duration");
    if (form.startDate && form.endDate && form.endDate <= form.startDate) local.push("The end date must be after the start date");
    if (form.domain === OTHER && !form.otherDomain.trim()) local.push("Type your domain");
    setErrors(local);
    if (local.length) return;

    // Only send what changed
    const before = toForm(info.details);
    const domain = form.domain === OTHER ? form.otherDomain.trim() : form.domain;
    const beforeDomain = before.domain === OTHER ? before.otherDomain : before.domain;
    const body = {};
    if (form.startDate !== before.startDate) body.startDate = form.startDate;
    if (form.endDate !== before.endDate) body.endDate = form.endDate;
    if (body.startDate || body.endDate) body.durationMonths = form.durationMonths ? Number(form.durationMonths) : undefined;
    for (const k of ["course", "college", "branch"]) if (form[k].trim() !== before[k]) body[k] = form[k];
    if (domain !== beforeDomain) body.domain = domain;
    if (!Object.keys(body).length) { setErrors(["Nothing has changed."]); return; }

    setSaving(true);
    try {
      const res = await internFetch("/employee/me/internship-details", { method: "PATCH", body });
      toast.success(res.message);
      setOpen(false);
      setInfo((i) => ({ ...i, details: res.details, canEdit: false, usedAt: res.usedAt, message: USED_MESSAGE }));
      window.dispatchEvent(new Event("intern-profile-updated"));
    } catch (err) {
      if (err.data?.alreadyUsed) {
        setOpen(false);
        load();
      }
      setErrors(err.data?.errors || [err.message]);
      if (err.data?.alreadyUsed) toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  if (error && !info) return <Card className="p-5 text-sm text-rose-700">{error}</Card>;
  if (!info) return <Skeleton className="h-48 rounded-xl" />;
  const d = info.details;
  const rows = [
    { icon: CalendarDays, label: "Start date", value: d.startDate ? fmtDate(d.startDate) : "—" },
    { icon: CalendarDays, label: "End date", value: d.endDate ? fmtDate(d.endDate) : "Not set" },
    { icon: Hourglass, label: "Duration", value: monthsLabel(d.durationMonths) },
    { icon: BookOpen, label: "Course", value: d.course || "—" },
    { icon: Layers, label: "Domain", value: d.domain || "—" },
    { icon: Building2, label: "College", value: d.college || "—" },
    { icon: GraduationCap, label: "Branch", value: d.branch || "—" },
  ];

  return (
    <Card>
      <CardHeader
        title="Internship details"
        subtitle={info.canEdit ? "You can correct these details once yourself" : "Managed by your coordinator"}
        action={info.canEdit && <Button size="sm" variant="secondary" icon={Pencil} onClick={openForm}>Update internship details</Button>}
      />
      <dl className="grid grid-cols-1 gap-4 px-5 pb-5 sm:grid-cols-2 lg:grid-cols-4">
        {rows.map((r) => (
          <div key={r.label} className="flex items-start gap-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500"><r.icon className="h-4 w-4" /></span>
            <div className="min-w-0">
              <dt className="text-xs text-slate-500">{r.label}</dt>
              <dd className="truncate text-sm font-medium text-slate-800">{r.value}</dd>
            </div>
          </div>
        ))}
      </dl>
      {!info.canEdit && info.message && (
        <p className="mx-5 mb-5 flex gap-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-600"><Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />{info.message}</p>
      )}

      <Modal
        open={open}
        onClose={() => !saving && setOpen(false)}
        size="lg"
        title="Update internship details"
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={saving}>Cancel</Button>
            <Button type="submit" form="internship-details-form" loading={saving}>Save — use my one-time update</Button>
          </>
        }
      >
        {form && (
          <form id="internship-details-form" onSubmit={save} noValidate className="space-y-4">
            <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
              You can update these details <strong>only once</strong>. After saving, further changes must be made by the administrator.
            </p>
            {errors.length > 0 && (
              <ul className="list-inside list-disc rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{errors.map((er) => <li key={er}>{er}</li>)}</ul>
            )}
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Start date" htmlFor="d-start" required><input id="d-start" type="date" value={form.startDate} onChange={setStart} className={inputClass} /></Field>
              <Field label="Duration" htmlFor="d-dur" hint="Sets the end date">
                <select id="d-dur" value={form.durationMonths} onChange={setDuration} className={inputClass}>
                  <option value="">Choose…</option>
                  {Array.from({ length: info.options.maxDurationMonths }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{monthsLabel(n)}</option>)}
                </select>
              </Field>
              <Field label="End date" htmlFor="d-end" required><input id="d-end" type="date" min={form.startDate || undefined} value={form.endDate} onChange={setEnd} className={inputClass} /></Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Course" htmlFor="d-course"><input id="d-course" value={form.course} onChange={set("course")} className={inputClass} maxLength={100} placeholder="e.g. B.Tech, BCA, MCA" /></Field>
              <Field label="Domain" htmlFor="d-domain">
                <select id="d-domain" value={form.domain} onChange={set("domain")} className={inputClass}>
                  <option value="">Select domain…</option>
                  {info.options.technologies.map((t) => <option key={t} value={t}>{t}</option>)}
                  <option value={OTHER}>Other (type it)</option>
                </select>
              </Field>
              {form.domain === OTHER && (
                <Field label="Your domain" htmlFor="d-domain-other"><input id="d-domain-other" value={form.otherDomain} onChange={set("otherDomain")} className={inputClass} maxLength={60} /></Field>
              )}
              <Field label="College name" htmlFor="d-college"><input id="d-college" value={form.college} onChange={set("college")} className={inputClass} maxLength={150} /></Field>
              <Field label="Branch" htmlFor="d-branch">
                <input id="d-branch" list="branch-options" value={form.branch} onChange={set("branch")} className={inputClass} maxLength={100} placeholder="e.g. Computer Science" />
                <datalist id="branch-options">{info.options.branches.map((b) => <option key={b} value={b} />)}</datalist>
              </Field>
            </div>
          </form>
        )}
      </Modal>
    </Card>
  );
};

export default InternshipDetailsCard;
