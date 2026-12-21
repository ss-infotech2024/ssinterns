// Admin: manage employer accounts.
import React, { useCallback, useEffect, useState } from "react";
import { toast, Toaster } from "react-hot-toast";
import { Plus, Search, Building2, Pencil, KeyRound, Power, Activity, Trash2, Mail, Phone } from "lucide-react";
import { format, formatDistanceToNowStrict } from "date-fns";
import {
  PageHeader, Card, Button, Badge, Skeleton, EmptyState, ErrorState, Modal, Drawer, ConfirmDialog, Field, inputClass,
} from "../../employee/ui";
import { adminFetch } from "../../config/api";
import CredentialsDialog from "../../staff/CredentialsDialog";

const EMPTY = { name: "", email: "", phone: "", organization: "", password: "" };

const EmployerForm = ({ open, initial, onClose, onSaved }) => {
  const editing = !!initial?._id;
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!open) return;
    setError("");
    setForm(editing ? { ...EMPTY, name: initial.name, email: initial.email, phone: initial.phone || "", organization: initial.organization || "" } : EMPTY);
  }, [open, editing, initial]);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    if (form.name.trim().length < 2) return setError("Name is required");
    if (!/^\S+@\S+\.\S{2,}$/.test(form.email.trim())) return setError("A valid email is required");
    if (!editing && form.password && form.password.length < 8) return setError("Password must be at least 8 characters (or leave blank to generate one)");
    setSaving(true);
    try {
      const { password, ...profile } = form;
      const res = editing
        ? await adminFetch(`/employers/${initial._id}`, { method: "PATCH", body: profile })
        : await adminFetch("/employers", { method: "POST", body: { ...profile, password: password || undefined } });
      toast.success(editing ? "Employer updated" : "Employer created");
      onSaved(res);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={editing ? "Edit employer" : "Add employer"} footer={
      <>
        <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
        <Button type="submit" form="employer-form" loading={saving}>{editing ? "Save" : "Create employer"}</Button>
      </>
    }>
      <form id="employer-form" onSubmit={submit} noValidate className="space-y-4">
        {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
        <Field label="Name" htmlFor="em-name" required><input id="em-name" value={form.name} onChange={set("name")} className={inputClass} maxLength={100} /></Field>
        <Field label="Email (login)" htmlFor="em-email" required><input id="em-email" type="email" value={form.email} onChange={set("email")} className={inputClass} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Phone" htmlFor="em-phone"><input id="em-phone" type="tel" value={form.phone} onChange={set("phone")} className={inputClass} /></Field>
          <Field label="Organization" htmlFor="em-org"><input id="em-org" value={form.organization} onChange={set("organization")} className={inputClass} /></Field>
        </div>
        {!editing && (
          <Field label="Password" htmlFor="em-pass" hint="Leave blank to generate a strong password (shown once).">
            <input id="em-pass" type="text" value={form.password} onChange={set("password")} className={inputClass} autoComplete="new-password" />
          </Field>
        )}
      </form>
    </Modal>
  );
};

const EmployerActivity = ({ employer, onClose }) => {
  const [data, setData] = useState(null);
  useEffect(() => {
    if (!employer) return;
    setData(null);
    adminFetch(`/employers/${employer._id}/activity`).then(setData).catch((e) => toast.error(e.message));
  }, [employer]);
  return (
    <Drawer open={!!employer} onClose={onClose} title={employer ? `${employer.name} — activity` : ""}>
      {!data ? <div className="space-y-2">{[0, 1, 2].map((n) => <Skeleton key={n} className="h-12" />)}</div> : (
        <div className="space-y-6">
          <section>
            <p className="mb-2 text-xs font-medium uppercase tracking-wider text-slate-400">Import history</p>
            {data.imports.length === 0 ? <p className="text-sm text-slate-500">No imports.</p> : (
              <ul className="space-y-2">
                {data.imports.map((b) => (
                  <li key={b._id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm">
                    <span className="min-w-0 truncate">{b.fileName}<span className="block text-xs text-slate-500">{format(new Date(b.createdAt), "d MMM yyyy, h:mm a")}</span></span>
                    <span className="shrink-0 text-xs"><Badge tone="green">{b.imported} ok</Badge> {b.failed > 0 && <Badge tone="red">{b.failed} failed</Badge>}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section>
            <p className="mb-2 text-xs font-medium uppercase tracking-wider text-slate-400">Recent activity</p>
            {data.activity.length === 0 ? <p className="text-sm text-slate-500">No activity yet.</p> : (
              <ol className="space-y-2">
                {data.activity.map((a) => (
                  <li key={a._id} className="rounded-lg border border-slate-200 px-3 py-2 text-sm">
                    <p className="text-slate-800">{a.summary}</p>
                    <p className="text-xs text-slate-500">{formatDistanceToNowStrict(new Date(a.createdAt), { addSuffix: true })}</p>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      )}
    </Drawer>
  );
};

const EmployersAdmin = () => {
  const [employers, setEmployers] = useState(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [creds, setCreds] = useState(null);
  const [activityFor, setActivityFor] = useState(null);
  const [confirm, setConfirm] = useState(null); // { kind, employer }
  const [working, setWorking] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try {
      setEmployers((await adminFetch("/employers")).employers);
    } catch (err) {
      setError(err.message);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const shown = (employers || []).filter((e) =>
    !q.trim() || [e.name, e.email, e.organization].some((v) => String(v || "").toLowerCase().includes(q.trim().toLowerCase())));

  const runConfirm = async () => {
    const { kind, employer } = confirm;
    setWorking(true);
    try {
      if (kind === "status") {
        const status = employer.status === "Active" ? "Inactive" : "Active";
        await adminFetch(`/employers/${employer._id}/status`, { method: "PATCH", body: { status } });
        toast.success(status === "Active" ? "Employer activated" : "Employer deactivated — signed out everywhere");
      } else if (kind === "reset") {
        const res = await adminFetch(`/employers/${employer._id}/reset-password`, { method: "POST", body: {} });
        setCreds([{ name: employer.name, email: res.credentials.email, loginId: res.credentials.email, password: res.credentials.password }]);
      } else if (kind === "delete") {
        await adminFetch(`/employers/${employer._id}`, { method: "DELETE" });
        toast.success("Employer deleted");
      }
      setConfirm(null);
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setWorking(false);
    }
  };

  const confirmText = confirm && {
    status: [confirm.employer.status === "Active" ? "Deactivate employer?" : "Activate employer?",
      confirm.employer.status === "Active" ? `${confirm.employer.name} will be signed out and can't log in until reactivated.` : `${confirm.employer.name} will be able to log in again.`,
      confirm.employer.status === "Active" ? "Deactivate" : "Activate"],
    reset: ["Reset password?", `A new password is generated for ${confirm.employer.name} and their current sessions end.`, "Reset password"],
    delete: ["Delete employer?", `${confirm.employer.name}'s account is removed. Interns they added stay in the common database, and the activity log keeps their history.`, "Delete"],
  }[confirm.kind];

  return (
    <div className="admin-page">
      <Toaster position="top-right" />
      <PageHeader title="Employers" description="Employers manage the common intern database. They can't see admin settings or each other's credentials."
        actions={<Button icon={Plus} onClick={() => { setEditing(null); setFormOpen(true); }}>Add employer</Button>} />

      <Card className="mb-4 p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search employers" className={`${inputClass} pl-9`} aria-label="Search employers" />
        </div>
      </Card>

      {error && !employers ? <ErrorState message={error} onRetry={load} /> : (
        <Card>
          {!employers ? (
            <div className="space-y-3 p-4">{[0, 1, 2].map((n) => <Skeleton key={n} className="h-14" />)}</div>
          ) : shown.length === 0 ? (
            <EmptyState icon={Building2} title={q ? "No employers match" : "No employers yet"} description="Add an employer to give them their own dashboard." />
          ) : (
            <ul className="divide-y divide-slate-100">
              {shown.map((e) => (
                <li key={e._id} className="flex flex-col gap-3 px-4 py-4 lg:flex-row lg:items-center">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium text-slate-900">{e.name}</p>
                      <Badge tone={e.status === "Active" ? "green" : "slate"} dot>{e.status}</Badge>
                      {e.organization && <span className="text-xs text-slate-500">{e.organization}</span>}
                    </div>
                    <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1"><Mail className="h-3 w-3" />{e.email}</span>
                      {e.phone && <span className="inline-flex items-center gap-1"><Phone className="h-3 w-3" />{e.phone}</span>}
                      <span>Last login: {e.lastLoginAt ? formatDistanceToNowStrict(new Date(e.lastLoginAt), { addSuffix: true }) : "never"}</span>
                    </p>
                    <p className="mt-1 text-xs text-slate-500">{e.stats.internsAdded} added · {e.stats.internsImported} imported in {e.stats.importBatches} file{e.stats.importBatches === 1 ? "" : "s"}</p>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <Button size="sm" variant="ghost" icon={Activity} onClick={() => setActivityFor(e)}>Activity</Button>
                    <Button size="sm" variant="ghost" icon={Pencil} onClick={() => { setEditing(e); setFormOpen(true); }}>Edit</Button>
                    <Button size="sm" variant="ghost" icon={KeyRound} onClick={() => setConfirm({ kind: "reset", employer: e })}>Reset password</Button>
                    <Button size="sm" variant="ghost" icon={Power} onClick={() => setConfirm({ kind: "status", employer: e })}>{e.status === "Active" ? "Deactivate" : "Activate"}</Button>
                    <Button size="sm" variant="ghost" icon={Trash2} className="text-rose-600 hover:bg-rose-50" onClick={() => setConfirm({ kind: "delete", employer: e })} aria-label={`Delete ${e.name}`} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      <EmployerForm open={formOpen} initial={editing} onClose={() => setFormOpen(false)} onSaved={(res) => {
        if (res.credentials) setCreds([{ name: res.employer.name, email: res.employer.email, loginId: res.employer.email, password: res.credentials.password }]);
        load();
      }} />
      <EmployerActivity employer={activityFor} onClose={() => setActivityFor(null)} />
      <ConfirmDialog open={!!confirm} title={confirmText?.[0]} message={confirmText?.[1]} confirmLabel={confirmText?.[2]}
        tone={confirm?.kind === "delete" || (confirm?.kind === "status" && confirm.employer.status === "Active") ? "danger" : "primary"}
        loading={working} onConfirm={runConfirm} onClose={() => setConfirm(null)} />
      <CredentialsDialog open={!!creds} credentials={creds || []} onClose={() => setCreds(null)} title="Employer login — share securely"
        note="Shown only once. The employer logs in at /employer/login with this email and can change the password from their account page." />
    </div>
  );
};

export default EmployersAdmin;
