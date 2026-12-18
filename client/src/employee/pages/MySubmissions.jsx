import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Send, ExternalLink, RotateCcw, Calendar } from "lucide-react";
import { internFetch } from "../../config/api";
import { PageHeader, Card, Badge, Button, Skeleton, EmptyState, ErrorState, Tabs, Drawer } from "../ui";
import { SubmitForm, SubmissionHistory } from "./EmployeeTasks";
import { fmtDate, fmtDue, canSubmit } from "../lib/format";

const REVIEW = {
  "Not Submitted": { label: "Not submitted", tone: "slate" },
  Submitted: { label: "Awaiting review", tone: "violet" },
  Approved: { label: "Approved", tone: "green" },
  Rejected: { label: "Changes requested", tone: "red" },
};

const TABS = [
  { value: "all", label: "All" },
  { value: "Not Submitted", label: "To submit" },
  { value: "Submitted", label: "Awaiting review" },
  { value: "Rejected", label: "Changes requested" },
  { value: "Approved", label: "Approved" },
];

const MySubmissions = () => {
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("all");
  const [active, setActive] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await internFetch("/employee/my/tasks");
      setTasks(res.data || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  // Reviewed work = admin-assigned tasks, plus any personal task with a submission
  const rows = useMemo(
    () => tasks
      .filter((t) => t.assignedBy === "admin" || t.submissions?.length)
      .map((t) => ({ ...t, review: t.reviewStatus || "Not Submitted" }))
      .sort((a, b) => new Date(b.submittedAt || b.createdAt) - new Date(a.submittedAt || a.createdAt)),
    [tasks]
  );
  const counts = useMemo(() => {
    const c = { all: rows.length };
    rows.forEach((r) => { c[r.review] = (c[r.review] || 0) + 1; });
    return c;
  }, [rows]);
  const visible = tab === "all" ? rows : rows.filter((r) => r.review === tab);

  const onSubmitted = (t) => {
    setTasks((list) => list.map((x) => (x._id === t._id ? { ...x, ...t } : x)));
    setActive((a) => (a && a._id === t._id ? { ...a, ...t } : a));
  };

  return (
    <div>
      <PageHeader title="Submissions" description="Hand in assigned work and follow its review." />
      <Tabs tabs={TABS.map((t) => ({ ...t, count: counts[t.value] || 0 }))} value={tab} onChange={setTab} className="mb-4" />

      {error && !tasks.length ? <ErrorState message={error} onRetry={load} /> : (
        <Card>
          {loading && !tasks.length ? (
            <div className="space-y-3 p-5">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-14" />)}</div>
          ) : visible.length === 0 ? (
            <EmptyState icon={Send} title="Nothing here" description="Tasks assigned by your coordinator and your submissions will be listed here." />
          ) : (
            <ul className="divide-y divide-slate-100">
              {visible.map((t) => {
                const r = REVIEW[t.review] || REVIEW["Not Submitted"];
                const last = t.submissions?.[t.submissions.length - 1];
                return (
                  <li key={t._id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-slate-900">{t.title}</p>
                      <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                        {last ? <span>Submitted {fmtDate(last.submittedAt, "d MMM, h:mm a")}</span> : <span className="inline-flex items-center gap-1"><Calendar className="h-3.5 w-3.5" />{fmtDue(t.dueDate)}</span>}
                        {t.submissions?.length > 1 && <span>{t.submissions.length} attempts</span>}
                        {last?.link && (
                          <a href={last.link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-violet-700 hover:underline">
                            <ExternalLink className="h-3 w-3" />Link
                          </a>
                        )}
                      </p>
                      {t.feedback && t.review !== "Submitted" && (
                        <p className="mt-2 line-clamp-2 rounded-md bg-slate-50 px-2 py-1.5 text-xs text-slate-600"><span className="font-medium">Feedback:</span> {t.feedback}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge tone={r.tone}>{r.label}</Badge>
                      {canSubmit(t) ? (
                        <Button size="sm" variant={t.review === "Rejected" ? "primary" : "secondary"} icon={t.review === "Rejected" ? RotateCcw : Send} onClick={() => setActive(t)}>
                          {t.review === "Rejected" ? "Resubmit" : "Submit"}
                        </Button>
                      ) : (
                        <Button size="sm" variant="ghost" onClick={() => setActive(t)}>Details</Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      )}

      <Drawer open={!!active} onClose={() => setActive(null)} title={active?.title || ""}>
        {active && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={(REVIEW[active.reviewStatus] || REVIEW["Not Submitted"]).tone}>{(REVIEW[active.reviewStatus] || REVIEW["Not Submitted"]).label}</Badge>
              <span className="text-xs text-slate-500">{fmtDue(active.dueDate)}</span>
            </div>
            {active.requirements && (
              <div>
                <p className="mb-1.5 text-xs font-medium uppercase tracking-wider text-slate-400">What to submit</p>
                <p className="whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm text-slate-700">{active.requirements}</p>
              </div>
            )}
            {active.reviewStatus === "Rejected" && active.allowResubmission === false && (
              <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">Resubmission is closed for this task.</p>
            )}
            {canSubmit(active) && <SubmitForm task={active} onSubmitted={onSubmitted} />}
            <SubmissionHistory submissions={active.submissions} />
            <Link to={`/employee/dashboard/my/tasks?task=${active._id}`} className="inline-block text-sm font-medium text-violet-700 hover:text-violet-800">Open full task</Link>
          </div>
        )}
      </Drawer>
    </div>
  );
};

export default MySubmissions;
