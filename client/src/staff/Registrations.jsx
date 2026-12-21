// Review public registration submissions: approve (creates the intern account) or reject.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "react-hot-toast";
import { Inbox, Search, Check, X, ExternalLink, ChevronLeft, ChevronRight } from "lucide-react";
import { format, formatDistanceToNowStrict } from "date-fns";
import {
  PageHeader, Card, Button, Badge, Skeleton, EmptyState, ErrorState, Tabs, Modal, Drawer, Field, inputClass,
} from "../employee/ui";
import { DEPARTMENTS } from "../constants/departments";
import { WORK_MODES, workModeInfo } from "../constants/workModes";
import CredentialsDialog from "./CredentialsDialog";
import { newIdempotencyKey } from "../config/api";

const STATUS = { pending: ["Pending", "amber"], processing: ["Pending", "amber"], approved: ["Approved", "green"], rejected: ["Rejected", "red"] };

const ApproveModal = ({ reg, api, onClose, onDone }) => {
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);
  const idemKey = useRef(newIdempotencyKey());
  useEffect(() => {
    idemKey.current = newIdempotencyKey();
    if (reg) setForm({ department: "3", joiningDate: new Date().toISOString().slice(0, 10), internshipEndDate: "", batch: "", workMode: reg.workMode || "WFO", position: reg.program || "Intern" });
  }, [reg]);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async () => {
    setSaving(true);
    try {
      const res = await api(`/registration/submissions/${reg._id}/approve`, {
        method: "POST", body: { ...form, internshipEndDate: form.internshipEndDate || undefined }, idempotencyKey: idemKey.current,
      });
      toast.success(`${reg.fullName} approved`);
      onDone(res.credentials);
    } catch (err) {
      idemKey.current = newIdempotencyKey();
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={!!reg} onClose={onClose} title={`Approve ${reg?.fullName || ""}`} footer={
      <>
        <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
        <Button variant="success" icon={Check} onClick={submit} loading={saving}>Approve & create account</Button>
      </>
    }>
      <p className="mb-4 text-sm text-slate-600">This creates an active intern account with a generated login. Set the internship details:</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Department" htmlFor="ap-dept">
          <select id="ap-dept" value={form.department || ""} onChange={set("department")} className={inputClass}>
            {DEPARTMENTS.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </Field>
        <Field label="Position" htmlFor="ap-pos"><input id="ap-pos" value={form.position || ""} onChange={set("position")} className={inputClass} /></Field>
        <Field label="Joining date" htmlFor="ap-join"><input id="ap-join" type="date" value={form.joiningDate || ""} onChange={set("joiningDate")} className={inputClass} /></Field>
        <Field label="Internship end date" htmlFor="ap-end"><input id="ap-end" type="date" value={form.internshipEndDate || ""} onChange={set("internshipEndDate")} className={inputClass} /></Field>
        <Field label="Work mode" htmlFor="ap-mode">
          <select id="ap-mode" value={form.workMode || "WFO"} onChange={set("workMode")} className={inputClass}>
            {WORK_MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
        </Field>
        <Field label="Batch" htmlFor="ap-batch"><input id="ap-batch" value={form.batch || ""} onChange={set("batch")} className={inputClass} /></Field>
      </div>
    </Modal>
  );
};

const RejectModal = ({ reg, api, onClose, onDone }) => {
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => setReason(""), [reg]);
  const submit = async () => {
    if (!reason.trim()) { toast.error("Please give a reason"); return; }
    setSaving(true);
    try {
      await api(`/registration/submissions/${reg._id}/reject`, { method: "POST", body: { reason } });
      toast.success("Application rejected");
      onDone();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal open={!!reg} onClose={onClose} title={`Reject ${reg?.fullName || ""}`} size="sm" footer={
      <>
        <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
        <Button variant="danger" onClick={submit} loading={saving}>Reject</Button>
      </>
    }>
      <Field label="Reason (kept for your records)" htmlFor="rj-reason" required>
        <textarea id="rj-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} className={inputClass} maxLength={1000} />
      </Field>
    </Modal>
  );
};

const Registrations = ({ api }) => {
  const [status, setStatus] = useState("pending");
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState(null);
  const [approving, setApproving] = useState(null);
  const [rejecting, setRejecting] = useState(null);
  const [creds, setCreds] = useState(null);

  useEffect(() => {
    const t = setTimeout(() => { setQuery(q.trim()); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const p = new URLSearchParams({ status, page: String(page), limit: "20" });
      if (query) p.set("q", query);
      setData(await api(`/registration/submissions?${p}`));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [api, status, page, query]);
  useEffect(() => { load(); }, [load]);

  const items = data?.registrations || [];
  const counts = data?.counts || {};

  return (
    <div>
      <PageHeader title="Registrations" description="Applications from the public registration forms. Approving creates the intern's login." />
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <Tabs value={status} onChange={(v) => { setStatus(v); setPage(1); }} tabs={[
          { value: "pending", label: "Pending", count: counts.pending ?? 0 },
          { value: "approved", label: "Approved", count: counts.approved ?? 0 },
          { value: "rejected", label: "Rejected", count: counts.rejected ?? 0 },
        ]} />
        <div className="relative sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search applicants" className={`${inputClass} pl-9`} aria-label="Search applicants" />
        </div>
      </div>

      {error && !data ? <ErrorState message={error} onRetry={load} /> : (
        <Card>
          {loading && !data ? (
            <div className="space-y-3 p-4">{[0, 1, 2].map((n) => <Skeleton key={n} className="h-14" />)}</div>
          ) : items.length === 0 ? (
            <EmptyState icon={Inbox} title={status === "pending" ? "No applications waiting" : `No ${status} applications`} description="Share a registration QR code to receive applications." />
          ) : (
            <>
              <ul className={`divide-y divide-slate-100 ${loading ? "opacity-60" : ""}`}>
                {items.map((r) => {
                  const [label, tone] = STATUS[r.status] || ["—", "slate"];
                  return (
                    <li key={r._id} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center">
                      <button onClick={() => setView(r)} className="min-w-0 flex-1 text-left">
                        <p className="truncate font-medium text-slate-900 hover:text-violet-700">{r.fullName}</p>
                        <p className="truncate text-xs text-slate-500">{r.email} · {r.phone}</p>
                        <p className="truncate text-xs text-slate-500">{r.program} · {r.college} · {r.form?.title} · {formatDistanceToNowStrict(new Date(r.createdAt), { addSuffix: true })}</p>
                      </button>
                      <div className="flex shrink-0 items-center gap-2">
                        <Badge tone={tone}>{label}</Badge>
                        {(r.status === "pending") && (
                          <>
                            <Button size="sm" variant="success" icon={Check} onClick={() => setApproving(r)}>Approve</Button>
                            <Button size="sm" variant="secondary" icon={X} onClick={() => setRejecting(r)}>Reject</Button>
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
              {data.pages > 1 && (
                <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-4 py-3 text-sm">
                  <span className="text-slate-500">Page {page} of {data.pages}</span>
                  <Button size="sm" variant="secondary" icon={ChevronLeft} disabled={page <= 1} onClick={() => setPage((p) => p - 1)} aria-label="Previous page" />
                  <Button size="sm" variant="secondary" icon={ChevronRight} disabled={page >= data.pages} onClick={() => setPage((p) => p + 1)} aria-label="Next page" />
                </div>
              )}
            </>
          )}
        </Card>
      )}

      <Drawer open={!!view} onClose={() => setView(null)} title={view?.fullName || ""}>
        {view && (
          <div className="space-y-5 text-sm">
            <Badge tone={(STATUS[view.status] || [])[1]}>{(STATUS[view.status] || [])[0]}</Badge>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
              {[["Email", view.email], ["Mobile", view.phone], ["College", view.college], ["Degree", view.degree],
                ["Graduation year", view.graduationYear || "—"], ["Program", view.program], ["Preferred mode", workModeInfo(view.workMode).label],
                ["Form", view.form?.title || "—"], ["Applied", format(new Date(view.createdAt), "d MMM yyyy, h:mm a")]].map(([k, v]) => (
                <div key={k} className="min-w-0"><dt className="text-xs text-slate-500">{k}</dt><dd className="break-words font-medium text-slate-800">{v}</dd></div>
              ))}
            </dl>
            {view.address && <div><p className="text-xs text-slate-500">Address</p><p className="text-slate-800">{view.address}</p></div>}
            {view.resumeUrl && (
              <a href={view.resumeUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-violet-700 hover:underline">
                <ExternalLink className="h-4 w-4" /> Open resume
              </a>
            )}
            {view.reviewedAt && (
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Reviewed by {view.reviewedBy?.name} ({view.reviewedBy?.role}) on {format(new Date(view.reviewedAt), "d MMM yyyy")}</p>
                {view.reviewNote && <p className="mt-1 text-slate-700">{view.reviewNote}</p>}
              </div>
            )}
            {view.status === "pending" && (
              <div className="flex gap-2 border-t border-slate-100 pt-4">
                <Button variant="success" icon={Check} onClick={() => { setApproving(view); setView(null); }}>Approve</Button>
                <Button variant="secondary" icon={X} onClick={() => { setRejecting(view); setView(null); }}>Reject</Button>
              </div>
            )}
          </div>
        )}
      </Drawer>

      <ApproveModal reg={approving} api={api} onClose={() => setApproving(null)} onDone={(c) => { setApproving(null); setCreds([c]); load(); }} />
      <RejectModal reg={rejecting} api={api} onClose={() => setRejecting(null)} onDone={() => { setRejecting(null); load(); }} />
      <CredentialsDialog open={!!creds} credentials={creds || []} onClose={() => setCreds(null)} title="Intern account created" />
    </div>
  );
};

export default Registrations;
