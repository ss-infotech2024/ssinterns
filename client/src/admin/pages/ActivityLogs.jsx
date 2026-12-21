// Admin: audit trail of intern, employer, import and registration activity.
import React, { useCallback, useEffect, useState } from "react";
import { toast, Toaster } from "react-hot-toast";
import { ScrollText, Search, RotateCcw, ChevronLeft, ChevronRight } from "lucide-react";
import { format } from "date-fns";
import { PageHeader, Card, Button, Badge, Skeleton, EmptyState, ErrorState, ConfirmDialog, inputClass } from "../../employee/ui";
import { adminFetch } from "../../config/api";

const ROLE_TONE = { admin: "violet", employer: "blue", public: "amber", system: "slate" };
const ENTITY_LABEL = { intern: "Interns", employer: "Employers", import: "Imports", registration: "Registrations", form: "QR forms" };

const ActivityLogs = () => {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const [entity, setEntity] = useState("");
  const [role, setRole] = useState("");
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [restoring, setRestoring] = useState(null);
  const [working, setWorking] = useState(false);
  const [restored, setRestored] = useState(() => new Set());

  useEffect(() => {
    const t = setTimeout(() => { setQuery(q.trim()); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const load = useCallback(async () => {
    setError("");
    try {
      const p = new URLSearchParams({ page: String(page), limit: "30" });
      if (entity) p.set("entity", entity);
      if (role) p.set("role", role);
      if (query) p.set("q", query);
      setData(await adminFetch(`/registration/activity?${p}`));
    } catch (err) {
      setError(err.message);
    }
  }, [page, entity, role, query]);
  useEffect(() => { load(); }, [load]);

  const restore = async () => {
    setWorking(true);
    try {
      await adminFetch(`/interns/${restoring.entityId}/restore`, { method: "POST" });
      toast.success("Intern restored");
      setRestored((s) => new Set(s).add(restoring._id));
      setRestoring(null);
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setWorking(false);
    }
  };

  return (
    <div className="admin-page">
      <Toaster position="top-right" />
      <PageHeader title="Activity log" description="Who added, changed, deleted or imported what — across admins, employers and public registrations." />

      <Card className="mb-4 p-3">
        <div className="flex flex-col gap-2 md:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search activity" className={`${inputClass} pl-9`} aria-label="Search activity" />
          </div>
          <select value={entity} onChange={(e) => { setEntity(e.target.value); setPage(1); }} className={`${inputClass} md:w-44`} aria-label="Area">
            <option value="">All areas</option>
            {Object.entries(ENTITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select value={role} onChange={(e) => { setRole(e.target.value); setPage(1); }} className={`${inputClass} md:w-40`} aria-label="Who">
            <option value="">Everyone</option>
            <option value="admin">Admins</option><option value="employer">Employers</option><option value="public">Public</option>
          </select>
        </div>
      </Card>

      {error && !data ? <ErrorState message={error} onRetry={load} /> : (
        <Card>
          {!data ? (
            <div className="space-y-2 p-4">{[0, 1, 2, 3].map((n) => <Skeleton key={n} className="h-12" />)}</div>
          ) : data.activity.length === 0 ? (
            <EmptyState icon={ScrollText} title="No activity found" />
          ) : (
            <>
              <ul className="divide-y divide-slate-100">
                {data.activity.map((a) => (
                  <li key={a._id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-slate-800">{a.summary}</p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <Badge tone={ROLE_TONE[a.actor?.role] || "slate"}>{a.actor?.role}</Badge>
                        <span>{a.actor?.name || a.actor?.email || "—"}</span>
                        <span>· {format(new Date(a.createdAt), "d MMM yyyy, h:mm a")}</span>
                      </p>
                    </div>
                    {a.action === "intern.delete" && a.entityId && !restored.has(a._id) && (
                      <Button size="sm" variant="secondary" icon={RotateCcw} onClick={() => setRestoring(a)}>Restore</Button>
                    )}
                  </li>
                ))}
              </ul>
              <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-sm">
                <span className="text-slate-500">{data.total} entries</span>
                <div className="flex items-center gap-2">
                  <span className="text-slate-500">Page {page} of {Math.max(1, data.pages)}</span>
                  <Button size="sm" variant="secondary" icon={ChevronLeft} disabled={page <= 1} onClick={() => setPage((p) => p - 1)} aria-label="Previous page" />
                  <Button size="sm" variant="secondary" icon={ChevronRight} disabled={page >= data.pages} onClick={() => setPage((p) => p + 1)} aria-label="Next page" />
                </div>
              </div>
            </>
          )}
        </Card>
      )}

      <ConfirmDialog open={!!restoring} tone="primary" title="Restore intern?" confirmLabel="Restore" loading={working}
        message="The intern reappears in every list and can log in again with their existing credentials."
        onConfirm={restore} onClose={() => setRestoring(null)} />
    </div>
  );
};

export default ActivityLogs;
