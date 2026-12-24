// The COMMON intern database view, shared by the admin and employer dashboards.
// `api` is adminFetch or employerFetch; the server decides what each role may do.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "react-hot-toast";
import {
  Plus, Search, Users, Pencil, Trash2, Eye, ChevronLeft, ChevronRight, Download, Mail, Phone, GraduationCap, History,
} from "lucide-react";
import { formatDistanceToNowStrict } from "date-fns";
import {
  PageHeader, Card, Button, Badge, Skeleton, EmptyState, ErrorState, Modal, Drawer, ConfirmDialog, Field, inputClass,
} from "../employee/ui";
import { DEPARTMENTS } from "../constants/departments";
import { WORK_MODES, workModeInfo } from "../constants/workModes";
import { TECHNOLOGIES, OTHER, listedTechnology } from "../constants/technologies";
import { toDDMMYYYY } from "./dateFormats";
import CredentialsDialog from "./CredentialsDialog";
import { exportInterns } from "./fileUtils";
import { newIdempotencyKey } from "../config/api";

const PAGE_SIZE = 20;
const deptName = (id) => DEPARTMENTS.find((d) => d.id === Number(id))?.name || "—";
const MODE_TONE = { WFO: "blue", WFH: "green", Hybrid: "violet" };
const day = (d) => (d ? toDDMMYYYY(d) : "—");
const toInput = (d) => (d ? String(d).slice(0, 10) : "");

const EMPTY = {
  name: "", email: "", phone: "", department: "3", position: "", joiningDate: new Date().toISOString().slice(0, 10),
  internshipEndDate: "", workMode: "WFO", batch: "", college: "", degree: "", branch: "", graduationYear: "", program: "",
};

// Same rules as the server (server/utils/internData.js)
const NAME_RE = /^[\p{L}][\p{L}\p{M}\s.'-]*$/u;
const letters = (v) => (v.match(/\p{L}/gu) || []).length;
const EMAIL_RE = /^[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
const mobileError = (raw) => {
  const v = raw.trim();
  if (!v) return "Mobile number is required";
  if (!/^\+?[\d\s()-]+$/.test(v)) return "Mobile number can contain only digits, spaces, ( ) - and a leading +";
  const digits = v.replace(/\D/g, "");
  if (v.startsWith("+") && !digits.startsWith("91")) return digits.length >= 8 && digits.length <= 15 ? "" : "Enter a valid international number (+ country code and number)";
  const national = digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits.length === 11 && digits.startsWith("0") ? digits.slice(1) : digits;
  return /^[6-9]\d{9}$/.test(national) ? "" : "Enter a valid 10-digit Indian mobile number (or + and country code)";
};

/* ---------------- Add / edit form ---------------- */
const InternForm = ({ open, onClose, initial, onSaved, api }) => {
  const editing = !!initial?._id;
  const [form, setForm] = useState(EMPTY);
  // Development / Technology: a listed option, or "Other" + the typed technology
  const [tech, setTech] = useState("");
  const [otherTech, setOtherTech] = useState("");
  const [errors, setErrors] = useState([]);
  const [saving, setSaving] = useState(false);
  // Same key for every click of this dialog's submission -> created once
  const idemKey = useRef(newIdempotencyKey());

  useEffect(() => {
    if (!open) return;
    idemKey.current = newIdempotencyKey();
    setErrors([]);
    setForm(editing ? {
      ...EMPTY, ...Object.fromEntries(Object.keys(EMPTY).map((k) => [k, initial[k] ?? ""])),
      department: String(initial.department || 3), joiningDate: toInput(initial.joiningDate),
      internshipEndDate: toInput(initial.internshipEndDate), workMode: initial.workMode || "WFO",
      graduationYear: initial.graduationYear ? String(initial.graduationYear) : "",
    } : EMPTY);
    const saved = editing ? String(initial.program || "").trim() : "";
    const listed = listedTechnology(saved);
    setTech(listed || (saved ? OTHER : ""));
    setOtherTech(listed ? "" : saved);
  }, [open, editing, initial]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    const local = [];
    const program = tech === OTHER ? otherTech.trim() : tech;
    // Older records keep values saved under earlier rules until they are changed
    const changed = (k, v) => !editing || String(v).trim() !== String(initial[k] ?? "").trim();
    const name = form.name.trim();
    if (changed("name", name)) {
      if (!name) local.push("Full name is required");
      else if (!NAME_RE.test(name) || letters(name) < 2) local.push("Full name must have at least 2 letters (letters, spaces, . ' - only)");
    }
    if (!EMAIL_RE.test(form.email.trim())) local.push("A valid email address is required (it is the intern's login)");
    if (changed("phone", form.phone)) {
      const m = mobileError(form.phone);
      if (m) local.push(m);
    }
    // Optional: the intern can fill it in from their profile
    if (tech && changed("program", program)) {
      if (tech === OTHER && !program) local.push("Type the technology for “Other”");
      else if (tech === OTHER && (letters(program) < 2 || !/^[\p{L}\p{N}][\p{L}\p{N}\s.+#/&()-]*$/u.test(program))) local.push("Enter a valid technology name (at least 2 letters)");
      else if (tech === OTHER && /^other$/i.test(program)) local.push("Type the actual technology instead of “Other”");
    }
    if (form.internshipEndDate && form.joiningDate && form.internshipEndDate < form.joiningDate) local.push("End date is before the joining date");
    setErrors(local);
    if (local.length) return;

    setSaving(true);
    try {
      const body = {
        ...form, program, internshipEndDate: form.internshipEndDate || (editing ? null : undefined), graduationYear: form.graduationYear || undefined,
      };
      const res = editing
        ? await api(`/interns/${initial._id}`, { method: "PATCH", body })
        : await api("/interns", { method: "POST", body, idempotencyKey: idemKey.current });
      toast.success(editing ? "Intern updated" : "Intern added");
      onSaved(res, editing);
      onClose(true);
    } catch (err) {
      idemKey.current = newIdempotencyKey(); // corrected resubmission is a new request
      setErrors(err.data?.errors || [err.message]);
    } finally {
      setSaving(false);
    }
  };

  const cancel = () => onClose(false);

  return (
    <Modal
      open={open}
      onClose={cancel}
      size="lg"
      title={editing ? `Edit ${initial.name}` : "Add intern"}
      footer={
        <>
          <Button variant="secondary" onClick={cancel} disabled={saving}>Cancel</Button>
          <Button type="submit" form="intern-form" loading={saving}>{editing ? "Save changes" : "Add intern"}</Button>
        </>
      }
    >
      <form id="intern-form" onSubmit={submit} noValidate className="space-y-4">
        {errors.length > 0 && (
          <ul className="list-inside list-disc rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
            {errors.map((er) => <li key={er}>{er}</li>)}
          </ul>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" htmlFor="f-name" required><input id="f-name" value={form.name} onChange={set("name")} className={inputClass} maxLength={100} /></Field>
          <Field label="Email" htmlFor="f-email" required><input id="f-email" type="email" value={form.email} onChange={set("email")} className={inputClass} /></Field>
          <Field label="Mobile" htmlFor="f-phone" required><input id="f-phone" type="tel" value={form.phone} onChange={set("phone")} className={inputClass} placeholder="9876543210" /></Field>
          <Field label="Department" htmlFor="f-dept" hint="Optional — Development if not chosen">
            <select id="f-dept" value={form.department} onChange={set("department")} className={inputClass}>
              {DEPARTMENTS.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </Field>
          <Field label="Position / role" htmlFor="f-pos"><input id="f-pos" value={form.position} onChange={set("position")} className={inputClass} placeholder="Intern" /></Field>
          <Field label="Work mode" htmlFor="f-mode">
            <select id="f-mode" value={form.workMode} onChange={set("workMode")} className={inputClass}>
              {WORK_MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </Field>
          <Field label="Joining date" htmlFor="f-join"><input id="f-join" type="date" value={form.joiningDate} onChange={set("joiningDate")} className={inputClass} /></Field>
          <Field label="Internship end date" htmlFor="f-end"><input id="f-end" type="date" value={form.internshipEndDate} onChange={set("internshipEndDate")} className={inputClass} /></Field>
          <Field label="Development / Technology" htmlFor="f-tech" hint="Optional — the intern can add it later">
            <select id="f-tech" value={tech} onChange={(e) => setTech(e.target.value)} className={inputClass}>
              <option value="">Not specified</option>
              {TECHNOLOGIES.map((t) => <option key={t} value={t}>{t}</option>)}
              <option value={OTHER}>Other (type it)</option>
            </select>
          </Field>
          {tech === OTHER && (
            <Field label="Technology name" htmlFor="f-tech-other" required>
              <input id="f-tech-other" value={otherTech} onChange={(e) => setOtherTech(e.target.value)} className={inputClass} maxLength={60} placeholder="e.g. Rust, Salesforce, Blockchain" autoFocus />
            </Field>
          )}
          <Field label="Batch" htmlFor="f-batch"><input id="f-batch" value={form.batch} onChange={set("batch")} className={inputClass} placeholder="Jan-2027" /></Field>
          <Field label="College (optional)" htmlFor="f-college"><input id="f-college" value={form.college} onChange={set("college")} className={inputClass} /></Field>
          <Field label="Degree / course" htmlFor="f-degree"><input id="f-degree" value={form.degree} onChange={set("degree")} className={inputClass} /></Field>
          <Field label="Branch" htmlFor="f-branch"><input id="f-branch" value={form.branch} onChange={set("branch")} className={inputClass} maxLength={100} placeholder="e.g. Computer Science" /></Field>
          <Field label="Graduation year" htmlFor="f-grad"><input id="f-grad" type="number" min="1990" max="2100" value={form.graduationYear} onChange={set("graduationYear")} className={inputClass} /></Field>
        </div>
        {!editing && <p className="text-xs text-slate-500">The intern logs in with this email address. A password is generated automatically and shown after saving.</p>}
      </form>
    </Modal>
  );
};

/* ---------------- Details drawer ---------------- */
const InternDetails = ({ id, api, onClose }) => {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!id) return;
    setData(null);
    setError("");
    api(`/interns/${id}`).then(setData).catch((e) => setError(e.message));
  }, [id, api]);

  const i = data?.intern;
  const rows = i ? [
    ["Department", deptName(i.department)], ["Position", i.position || "—"], ["Work mode", workModeInfo(i.workMode).label],
    ["Joined", day(i.joiningDate)], ["Internship ends", day(i.internshipEndDate)], ["Internship status", i.internshipStatus || "Ongoing"],
    ["Batch", i.batch || "—"], ["Development / Technology", i.program || "—"], ["College", i.college || "—"], ["Degree", i.degree || "—"], ["Branch", i.branch || "—"],
    ["Graduation year", i.graduationYear || "—"], ["Login", i.loginId || i.email], ["Account", i.status],
    ["Added", `${day(i.createdAt)}${i.createdBy?.name ? ` by ${i.createdBy.name} (${i.createdBy.role})` : ""}`],
  ] : [];

  return (
    <Drawer open={!!id} onClose={onClose} title={i?.name || "Intern"}>
      {error ? <ErrorState message={error} /> : !i ? (
        <div className="space-y-3">{[0, 1, 2, 3].map((n) => <Skeleton key={n} className="h-10" />)}</div>
      ) : (
        <div className="space-y-6">
          <div className="space-y-1 text-sm text-slate-600">
            <p className="flex items-center gap-2"><Mail className="h-4 w-4" />{i.email}</p>
            {i.phone && <p className="flex items-center gap-2"><Phone className="h-4 w-4" />{i.phone}</p>}
            {i.address && <p className="flex items-center gap-2"><GraduationCap className="h-4 w-4" />{i.address}</p>}
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            {rows.map(([k, v]) => (
              <div key={k} className="min-w-0"><dt className="text-xs text-slate-500">{k}</dt><dd className="truncate font-medium text-slate-800">{v}</dd></div>
            ))}
          </dl>
          <div>
            <p className="mb-2 flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-slate-400"><History className="h-3.5 w-3.5" />History</p>
            {data.history.length === 0 ? <p className="text-sm text-slate-500">No changes recorded yet.</p> : (
              <ol className="space-y-2">
                {data.history.map((h) => (
                  <li key={h._id} className="rounded-lg border border-slate-200 px-3 py-2 text-sm">
                    <p className="text-slate-800">{h.summary}</p>
                    <p className="text-xs text-slate-500">{h.actor?.name || h.actor?.email || h.actor?.role} · {h.actor?.role} · {formatDistanceToNowStrict(new Date(h.createdAt), { addSuffix: true })}</p>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      )}
    </Drawer>
  );
};

/* ---------------- Page ---------------- */
// startWithAdd: open the "Add intern" form immediately (the "Add New Intern" menu item);
// onAddClosed runs when that form closes, e.g. to go back to the list.
const InternDirectory = ({ api, title = "Interns", description, startWithAdd = false, onAddClosed }) => {
  const [list, setList] = useState({ interns: [], total: 0, pages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState({ department: "", workMode: "", status: "", internshipStatus: "" });
  const [formOpen, setFormOpen] = useState(startWithAdd);
  const [editing, setEditing] = useState(null);
  const [viewId, setViewId] = useState(null);
  const [toDelete, setToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [creds, setCreds] = useState(null);
  const [exporting, setExporting] = useState(false);

  // Debounce search typing
  useEffect(() => {
    const t = setTimeout(() => { setQuery(q.trim()); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const params = useCallback((extra = {}) => {
    const p = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE), ...extra });
    if (query) p.set("q", query);
    Object.entries(filters).forEach(([k, v]) => v && p.set(k, v));
    return p.toString();
  }, [page, query, filters]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setList(await api(`/interns?${params()}`));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [api, params]);
  useEffect(() => { load(); }, [load]);

  const setFilter = (k) => (e) => { setFilters((f) => ({ ...f, [k]: e.target.value })); setPage(1); };

  const onSaved = (res, wasEdit) => {
    if (!wasEdit && res.credentials) setCreds([res.credentials]);
    load();
  };

  const confirmDelete = async () => {
    setDeleting(true);
    try {
      await api(`/interns/${toDelete._id}`, { method: "DELETE" });
      toast.success(`${toDelete.name} deleted`);
      setToDelete(null);
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDeleting(false);
    }
  };

  const doExport = async (format) => {
    setExporting(true);
    try {
      const all = await api(`/interns?${params({ limit: "all", page: "1" })}`);
      exportInterns(all.interns, format);
      toast.success(`Exported ${all.interns.length} interns`);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setExporting(false);
    }
  };

  const anyFilter = query || Object.values(filters).some(Boolean);

  return (
    <div>
      <PageHeader
        title={title}
        description={description || "One shared intern database — every employer and admin sees the same records."}
        actions={
          <>
            <Button variant="secondary" icon={Download} loading={exporting} onClick={() => doExport("xlsx")}>Export</Button>
            <Button icon={Plus} onClick={() => { setEditing(null); setFormOpen(true); }}>Add intern</Button>
          </>
        }
      />

      <Card className="mb-4 p-3">
        <div className="flex flex-col gap-2 lg:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email, mobile, college…" className={`${inputClass} pl-9`} aria-label="Search interns" />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:flex">
            <select value={filters.department} onChange={setFilter("department")} className={`${inputClass} lg:w-40`} aria-label="Department">
              <option value="">All departments</option>
              {DEPARTMENTS.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
            <select value={filters.workMode} onChange={setFilter("workMode")} className={`${inputClass} lg:w-40`} aria-label="Work mode">
              <option value="">All work modes</option>
              {WORK_MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
            <select value={filters.internshipStatus} onChange={setFilter("internshipStatus")} className={`${inputClass} lg:w-40`} aria-label="Internship status">
              <option value="">Any internship</option>
              {["Ongoing", "Completed", "Discontinued"].map((s) => <option key={s}>{s}</option>)}
            </select>
            <select value={filters.status} onChange={setFilter("status")} className={`${inputClass} lg:w-36`} aria-label="Account status">
              <option value="">Any account</option>
              <option>Active</option><option>Inactive</option>
            </select>
          </div>
        </div>
      </Card>

      {error && !list.interns.length ? <ErrorState message={error} onRetry={load} /> : (
        <Card>
          {loading && !list.interns.length ? (
            <div className="space-y-3 p-4">{[0, 1, 2, 3, 4].map((n) => <Skeleton key={n} className="h-12" />)}</div>
          ) : list.interns.length === 0 ? (
            <EmptyState icon={Users} title={anyFilter ? "No interns match these filters" : "No interns yet"}
              description={anyFilter ? "Try a different search or clear the filters." : "Add interns one by one or use Bulk Import."} />
          ) : (
            <>
              {/* Table on wide screens */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-sm">
                  <thead className="border-b border-slate-100 bg-slate-50/60 text-left text-xs font-medium text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Intern</th><th className="px-4 py-2.5">Mobile</th><th className="px-4 py-2.5">Department</th>
                      <th className="px-4 py-2.5">Work mode</th><th className="px-4 py-2.5">Technology</th><th className="px-4 py-2.5">Joined</th>
                      <th className="px-4 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y divide-slate-100 ${loading ? "opacity-60" : ""}`}>
                    {list.interns.map((i) => (
                      <tr key={i._id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <button onClick={() => setViewId(i._id)} className="text-left">
                            <p className="font-medium text-slate-900 hover:text-violet-700">{i.name}</p>
                            <p className="text-xs text-slate-500">{i.email}</p>
                          </button>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-slate-700">{i.phone || "—"}</td>
                        <td className="px-4 py-3 text-slate-700">{deptName(i.department)}</td>
                        <td className="px-4 py-3"><Badge tone={MODE_TONE[i.workMode] || "slate"}>{workModeInfo(i.workMode).short}</Badge></td>
                        <td className="px-4 py-3 text-slate-700">{i.program || "—"}</td>
                        <td className="whitespace-nowrap px-4 py-3 text-slate-700">{day(i.joiningDate)}</td>
                        <td className="px-4 py-3">
                          <div className="flex justify-end gap-1">
                            <Button size="sm" variant="ghost" icon={Eye} onClick={() => setViewId(i._id)} aria-label={`View ${i.name}`} />
                            <Button size="sm" variant="ghost" icon={Pencil} onClick={() => { setEditing(i); setFormOpen(true); }} aria-label={`Edit ${i.name}`} />
                            <Button size="sm" variant="ghost" icon={Trash2} className="text-rose-600 hover:bg-rose-50" onClick={() => setToDelete(i)} aria-label={`Delete ${i.name}`} />
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {/* Cards on phones */}
              <ul className={`divide-y divide-slate-100 md:hidden ${loading ? "opacity-60" : ""}`}>
                {list.interns.map((i) => (
                  <li key={i._id} className="flex items-start gap-3 px-4 py-3">
                    <button onClick={() => setViewId(i._id)} className="min-w-0 flex-1 text-left">
                      <p className="truncate font-medium text-slate-900">{i.name}</p>
                      <p className="truncate text-xs text-slate-500">{i.email}{i.phone ? ` · ${i.phone}` : ""}</p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        <Badge tone={MODE_TONE[i.workMode] || "slate"}>{workModeInfo(i.workMode).short}</Badge>
                        <Badge>{deptName(i.department)}</Badge>
                      </div>
                    </button>
                    <div className="flex shrink-0 gap-1">
                      <Button size="sm" variant="ghost" icon={Pencil} onClick={() => { setEditing(i); setFormOpen(true); }} aria-label={`Edit ${i.name}`} />
                      <Button size="sm" variant="ghost" icon={Trash2} className="text-rose-600" onClick={() => setToDelete(i)} aria-label={`Delete ${i.name}`} />
                    </div>
                  </li>
                ))}
              </ul>
              <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-sm">
                <span className="text-slate-500">{list.total} intern{list.total === 1 ? "" : "s"}</span>
                <div className="flex items-center gap-2">
                  <span className="text-slate-500">Page {page} of {Math.max(1, list.pages)}</span>
                  <Button size="sm" variant="secondary" icon={ChevronLeft} disabled={page <= 1} onClick={() => setPage((p) => p - 1)} aria-label="Previous page" />
                  <Button size="sm" variant="secondary" icon={ChevronRight} disabled={page >= list.pages} onClick={() => setPage((p) => p + 1)} aria-label="Next page" />
                </div>
              </div>
            </>
          )}
        </Card>
      )}

      <InternForm
        open={formOpen}
        // Cancelled "Add New Intern" -> back to the list. After a save we stay
        // until the login-details dialog is closed, so the password isn't lost.
        onClose={(saved) => { setFormOpen(false); if (startWithAdd && !editing && !saved) onAddClosed?.(); }}
        initial={editing}
        onSaved={onSaved}
        api={api}
      />
      <InternDetails id={viewId} api={api} onClose={() => setViewId(null)} />
      <ConfirmDialog
        open={!!toDelete}
        title="Delete intern?"
        message={`${toDelete?.name} will be removed from the intern list and can no longer log in. Their tasks and attendance are kept, and an admin can restore the record.`}
        confirmLabel="Delete"
        loading={deleting}
        onConfirm={confirmDelete}
        onClose={() => setToDelete(null)}
      />
      <CredentialsDialog open={!!creds} credentials={creds || []} onClose={() => { setCreds(null); if (startWithAdd) onAddClosed?.(); }} title="Intern added — login details" />
    </div>
  );
};

export default InternDirectory;
