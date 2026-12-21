// Admin: public registration forms and their QR codes.
import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast, Toaster } from "react-hot-toast";
import { Plus, QrCode, Copy, Pencil, Inbox } from "lucide-react";
import { format } from "date-fns";
import { PageHeader, Card, Button, Badge, Skeleton, EmptyState, ErrorState, Modal, Field, inputClass } from "../../employee/ui";
import { adminFetch } from "../../config/api";
import { DEPARTMENTS } from "../../constants/departments";
import QrShareModal, { registrationUrl } from "../../staff/QrShareModal";


const FormEditor = ({ open, initial, onClose, onSaved }) => {
  const editing = !!initial?._id;
  const [form, setForm] = useState({ title: "", description: "", programs: "", defaultDepartment: "3" });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!open) return;
    setError("");
    setForm(editing
      ? { title: initial.title, description: initial.description || "", programs: (initial.programs || []).join(", "), defaultDepartment: String(initial.defaultDepartment || 3) }
      : { title: "", description: "", programs: "", defaultDepartment: "3" });
  }, [open, editing, initial]);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    if (form.title.trim().length < 3) return setError("Give the form a title (3+ characters)");
    setSaving(true);
    try {
      const body = { ...form, programs: form.programs.split(",").map((p) => p.trim()).filter(Boolean) };
      await (editing ? adminFetch(`/registration/forms/${initial._id}`, { method: "PATCH", body }) : adminFetch("/registration/forms", { method: "POST", body }));
      toast.success(editing ? "Form updated" : "Form created");
      onSaved();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={editing ? "Edit registration form" : "New registration form"} footer={
      <>
        <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
        <Button type="submit" form="reg-form" loading={saving}>{editing ? "Save" : "Create form"}</Button>
      </>
    }>
      <form id="reg-form" onSubmit={submit} noValidate className="space-y-4">
        {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
        <Field label="Title" htmlFor="rf-title" required><input id="rf-title" value={form.title} onChange={set("title")} className={inputClass} placeholder="Winter Internship 2027" maxLength={150} /></Field>
        <Field label="Description (shown to students)" htmlFor="rf-desc"><textarea id="rf-desc" rows={3} value={form.description} onChange={set("description")} className={inputClass} maxLength={2000} /></Field>
        <Field label="Programs offered" htmlFor="rf-prog" hint="Comma-separated. Students pick one; leave blank to let them type.">
          <input id="rf-prog" value={form.programs} onChange={set("programs")} className={inputClass} placeholder="MERN Stack, Python, UI/UX" />
        </Field>
        <Field label="Department for approved interns" htmlFor="rf-dept">
          <select id="rf-dept" value={form.defaultDepartment} onChange={set("defaultDepartment")} className={inputClass}>
            {DEPARTMENTS.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </Field>
      </form>
    </Modal>
  );
};

const RegistrationFormsAdmin = () => {
  const [forms, setForms] = useState(null);
  const [error, setError] = useState("");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [qrFor, setQrFor] = useState(null);
  const [toggling, setToggling] = useState(null);

  const load = useCallback(async () => {
    setError("");
    try {
      setForms((await adminFetch("/registration/forms")).forms);
    } catch (err) {
      setError(err.message);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const toggle = async (f) => {
    setToggling(f._id);
    try {
      await adminFetch(`/registration/forms/${f._id}`, { method: "PATCH", body: { enabled: !f.enabled } });
      toast.success(f.enabled ? "Form disabled" : "Form enabled");
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setToggling(null);
    }
  };

  return (
    <div className="admin-page">
      <Toaster position="top-right" />
      <PageHeader title="QR registration" description="Public forms students fill without logging in. Every application waits for approval."
        actions={
          <>
            <Link to="/admin/dashboard/registrations" className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"><Inbox className="h-4 w-4" />Review submissions</Link>
            <Button icon={Plus} onClick={() => { setEditing(null); setEditorOpen(true); }}>New form</Button>
          </>
        } />

      {error && !forms ? <ErrorState message={error} onRetry={load} /> : !forms ? (
        <div className="grid gap-4 md:grid-cols-2">{[0, 1].map((n) => <Skeleton key={n} className="h-44 rounded-xl" />)}</div>
      ) : forms.length === 0 ? (
        <Card><EmptyState icon={QrCode} title="No registration forms yet" description="Create a form to get a shareable link and QR code."
          action={<Button icon={Plus} onClick={() => { setEditing(null); setEditorOpen(true); }}>New form</Button>} /></Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {forms.map((f) => (
            <Card key={f._id} className="flex flex-col p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="truncate text-base font-semibold text-slate-900">{f.title}</h2>
                  <p className="text-xs text-slate-500">Created {format(new Date(f.createdAt), "d MMM yyyy")}</p>
                </div>
                <Badge tone={f.enabled ? "green" : "slate"} dot>{f.enabled ? "Open" : "Closed"}</Badge>
              </div>
              <div className="mt-4 grid grid-cols-4 gap-2 text-center">
                {[["Total", f.stats.total, "text-slate-900"], ["Pending", f.stats.pending, "text-amber-700"], ["Approved", f.stats.approved, "text-emerald-700"], ["Rejected", f.stats.rejected, "text-rose-700"]].map(([k, v, c]) => (
                  <div key={k} className="rounded-lg bg-slate-50 py-2"><p className={`text-lg font-semibold ${c}`}>{v}</p><p className="text-[11px] text-slate-500">{k}</p></div>
                ))}
              </div>
              {f.programs?.length > 0 && <p className="mt-3 truncate text-xs text-slate-500">Programs: {f.programs.join(", ")}</p>}
              <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
                <Button size="sm" icon={QrCode} onClick={() => setQrFor(f)}>QR code</Button>
                <Button size="sm" variant="secondary" icon={Copy} onClick={async () => {
                  try { await navigator.clipboard.writeText(registrationUrl(f.formId)); toast.success("Link copied"); } catch { toast.error("Couldn't copy"); }
                }}>Copy link</Button>
                <Button size="sm" variant="secondary" icon={Pencil} onClick={() => { setEditing(f); setEditorOpen(true); }}>Edit</Button>
                <Button size="sm" variant={f.enabled ? "ghost" : "success"} loading={toggling === f._id} onClick={() => toggle(f)}>{f.enabled ? "Disable" : "Enable"}</Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <FormEditor open={editorOpen} initial={editing} onClose={() => setEditorOpen(false)} onSaved={load} />
      <QrShareModal form={qrFor} onClose={() => setQrFor(null)} />
    </div>
  );
};

export default RegistrationFormsAdmin;
