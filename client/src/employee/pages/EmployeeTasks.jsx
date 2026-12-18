import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "react-hot-toast";
import {
  Plus, Search, ListChecks, Calendar, Flag, Link2, Pencil, Trash2, Send, MessageSquareWarning, UserCog, User,
  ChevronLeft, ChevronRight, History, ExternalLink,
} from "lucide-react";
import { format } from "date-fns";
import { internFetch } from "../../config/api";
import {
  PageHeader, Card, Button, Badge, Skeleton, EmptyState, ErrorState, Tabs, Drawer, Modal, ConfirmDialog, Field,
  inputClass, ProgressBar,
} from "../ui";
import { taskBucket, taskState, PRIORITY, fmtDue, fmtDate, fmtRelative, canSubmit, isTaskCompleted } from "../lib/format";

const PAGE_SIZE = 12;
const EMPTY_FORM = { title: "", description: "", type: "Daily", priority: "medium", dueDate: "", notes: "" };

const TAB_DEFS = [
  { value: "active", label: "Active", test: (b) => !["completed", "in_review"].includes(b) },
  { value: "today", label: "Today", test: (b) => b === "today" },
  { value: "upcoming", label: "Upcoming", test: (b) => b === "upcoming" },
  { value: "overdue", label: "Overdue", test: (b) => b === "overdue" },
  { value: "in_review", label: "In review", test: (b) => b === "in_review" },
  { value: "completed", label: "Completed", test: (b) => b === "completed" },
];

/* ---------------- Submission form ---------------- */
export const SubmitForm = ({ task, onSubmitted }) => {
  const [text, setText] = useState("");
  const [link, setLink] = useState("");
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    const next = {};
    if (!text.trim() && !link.trim()) next.text = "Describe what you did or add a link to your work.";
    if (link.trim() && !/^https?:\/\/\S+\.\S+/.test(link.trim())) next.link = "Use a full link starting with https://";
    setErrors(next);
    if (Object.keys(next).length) return;

    setSaving(true);
    try {
      const res = await internFetch(`/employee/my/tasks/${task._id}/submit`, { method: "POST", body: { text, link } });
      toast.success(res.message || "Submitted");
      setText("");
      setLink("");
      onSubmitted(res.task);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const isResubmit = task.reviewStatus === "Rejected";
  return (
    <form onSubmit={submit} className="space-y-3 rounded-xl border border-slate-200 p-4" noValidate>
      <div>
        <p className="text-sm font-semibold text-slate-900">{isResubmit ? "Resubmit your work" : "Submit your work"}</p>
        <p className="mt-0.5 text-xs text-slate-500">
          {task.assignedBy === "admin" ? "Your coordinator will review it and leave feedback." : "Submitting marks this personal task as completed."}
        </p>
      </div>
      <Field label="What did you do?" htmlFor="sub-text" error={errors.text}>
        <textarea id="sub-text" rows={4} value={text} onChange={(e) => setText(e.target.value)} className={inputClass}
          placeholder="Summarise your work, decisions, and anything the reviewer should know." maxLength={5000} />
      </Field>
      <Field label="Link to your work" htmlFor="sub-link" error={errors.link} hint="GitHub, Google Drive, Figma, deployed URL…">
        <input id="sub-link" type="url" value={link} onChange={(e) => setLink(e.target.value)} className={inputClass} placeholder="https://" />
      </Field>
      <Button type="submit" icon={Send} loading={saving} className="w-full sm:w-auto">
        {isResubmit ? "Resubmit for review" : task.assignedBy === "admin" ? "Submit for review" : "Submit & complete"}
      </Button>
    </form>
  );
};

export const SubmissionHistory = ({ submissions = [] }) => {
  if (!submissions.length) return null;
  const tone = { Submitted: "violet", Approved: "green", Rejected: "red" };
  return (
    <div>
      <p className="mb-2 flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-slate-400"><History className="h-3.5 w-3.5" /> Submission history</p>
      <ol className="space-y-3">
        {[...submissions].reverse().map((s, i) => (
          <li key={s._id || i} className="rounded-lg border border-slate-200 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-slate-500">Attempt {submissions.length - i} · {fmtDate(s.submittedAt, "d MMM yyyy, h:mm a")}</span>
              <Badge tone={tone[s.reviewStatus] || "slate"}>{s.reviewStatus === "Submitted" ? "Awaiting review" : s.reviewStatus}</Badge>
            </div>
            {s.text && <p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-700">{s.text}</p>}
            {s.link && (
              <a href={s.link} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex max-w-full items-center gap-1 truncate text-sm text-violet-700 hover:underline">
                <ExternalLink className="h-3.5 w-3.5 shrink-0" /> <span className="truncate">{s.link}</span>
              </a>
            )}
            {s.feedback && (
              <div className="mt-2 rounded-md bg-slate-50 p-2 text-sm text-slate-700">
                <span className="text-xs font-medium text-slate-500">Feedback: </span>{s.feedback}
              </div>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
};

/* ---------------- Task detail ---------------- */
const TaskDetail = ({ task, onChange, onEdit, onDelete }) => {
  const [progress, setProgress] = useState(task.progress || 0);
  const [notes, setNotes] = useState(task.notes || "");
  const [saving, setSaving] = useState(false);
  const state = taskState(task);
  const pr = PRIORITY[task.priority] || PRIORITY.medium;
  const completed = isTaskCompleted(task);
  const fromAdmin = task.assignedBy === "admin";

  useEffect(() => {
    setProgress(task.progress || 0);
    setNotes(task.notes || "");
  }, [task._id, task.progress, task.notes]);

  const saveProgress = async () => {
    setSaving(true);
    try {
      const res = await internFetch(`/employee/task/${task._id}`, { method: "PATCH", body: { progress: Number(progress), notes } });
      toast.success("Progress saved");
      onChange({ ...task, ...res.task, employeeId: task.employeeId });
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const maxProgress = fromAdmin ? 99 : 100;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={state.tone}>{state.label}</Badge>
        <Badge tone={pr.tone}><Flag className="h-3 w-3" />{pr.label}</Badge>
        <Badge>{task.type}</Badge>
        <Badge tone={fromAdmin ? "violet" : "slate"}>
          {fromAdmin ? <UserCog className="h-3 w-3" /> : <User className="h-3 w-3" />}{fromAdmin ? "Assigned by coordinator" : "Personal task"}
        </Badge>
      </div>

      <dl className="grid grid-cols-2 gap-4 text-sm">
        <div><dt className="text-xs text-slate-500">Due</dt><dd className={`mt-0.5 font-medium ${state.label === "Overdue" ? "text-rose-600" : "text-slate-800"}`}>{task.dueDate ? fmtDate(task.dueDate, "EEE, d MMM yyyy") : "No due date"}</dd></div>
        <div><dt className="text-xs text-slate-500">Created</dt><dd className="mt-0.5 font-medium text-slate-800">{fmtDate(task.createdAt)}</dd></div>
      </dl>

      {task.reviewStatus === "Rejected" && task.feedback && (
        <div className="flex gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4">
          <MessageSquareWarning className="h-5 w-5 shrink-0 text-rose-600" />
          <div>
            <p className="text-sm font-medium text-rose-800">Changes requested</p>
            <p className="mt-1 whitespace-pre-wrap text-sm text-rose-700">{task.feedback}</p>
          </div>
        </div>
      )}
      {task.reviewStatus === "Approved" && task.feedback && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
          <p className="font-medium">Approved</p>
          <p className="mt-1 whitespace-pre-wrap">{task.feedback}</p>
        </div>
      )}

      <section>
        <p className="mb-1.5 text-xs font-medium uppercase tracking-wider text-slate-400">Description</p>
        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-700">{task.description || "No description provided."}</p>
      </section>

      {task.requirements && (
        <section>
          <p className="mb-1.5 text-xs font-medium uppercase tracking-wider text-slate-400">What to submit</p>
          <p className="whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-3 text-sm leading-relaxed text-slate-700">{task.requirements}</p>
        </section>
      )}

      {!completed && task.reviewStatus !== "Submitted" && (
        <section className="space-y-3 rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between">
            <label htmlFor="progress" className="text-sm font-semibold text-slate-900">Progress</label>
            <span className="text-sm font-medium text-slate-700">{progress}%</span>
          </div>
          <input id="progress" type="range" min={0} max={maxProgress} step={5} value={Math.min(progress, maxProgress)}
            onChange={(e) => setProgress(Number(e.target.value))} className="w-full accent-violet-600" />
          {fromAdmin && <p className="text-xs text-slate-500">This task is completed when your submission is approved.</p>}
          <Field label="Notes (only you and your coordinator see these)" htmlFor="notes">
            <textarea id="notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className={inputClass} maxLength={2000} />
          </Field>
          <Button variant="secondary" size="sm" onClick={saveProgress} loading={saving}>Save progress</Button>
        </section>
      )}

      {task.reviewStatus === "Submitted" && (
        <div className="rounded-xl border border-violet-200 bg-violet-50 p-4 text-sm text-violet-800">
          Submitted {fmtRelative(task.submittedAt)}. You'll be notified when it's reviewed.
        </div>
      )}

      {canSubmit(task) && <SubmitForm task={task} onSubmitted={(t) => onChange({ ...task, ...t })} />}

      <SubmissionHistory submissions={task.submissions} />

      {!fromAdmin && !completed && (
        <div className="flex gap-2 border-t border-slate-100 pt-4">
          <Button variant="secondary" size="sm" icon={Pencil} onClick={() => onEdit(task)}>Edit</Button>
          <Button variant="ghost" size="sm" icon={Trash2} className="text-rose-600 hover:bg-rose-50 hover:text-rose-700" onClick={() => onDelete(task)}>Delete</Button>
        </div>
      )}
    </div>
  );
};

/* ---------------- Page ---------------- */
const MyTasks = () => {
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("active");
  const [query, setQuery] = useState("");
  const [priority, setPriority] = useState("all");
  const [page, setPage] = useState(1);
  const [params, setParams] = useSearchParams();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [toDelete, setToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);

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

  const withBucket = useMemo(() => tasks.map((t) => ({ ...t, bucket: taskBucket(t) })), [tasks]);
  const counts = useMemo(
    () => Object.fromEntries(TAB_DEFS.map((d) => [d.value, withBucket.filter((t) => d.test(t.bucket)).length])),
    [withBucket]
  );

  const filtered = useMemo(() => {
    const def = TAB_DEFS.find((d) => d.value === tab);
    const q = query.trim().toLowerCase();
    const order = { overdue: 0, today: 1, upcoming: 2, in_review: 3, completed: 4 };
    return withBucket
      .filter((t) => def.test(t.bucket))
      .filter((t) => priority === "all" || t.priority === priority)
      .filter((t) => !q || t.title.toLowerCase().includes(q) || (t.description || "").toLowerCase().includes(q))
      .sort((a, b) => {
        if (tab === "completed") return new Date(b.completedAt || b.updatedAt) - new Date(a.completedAt || a.updatedAt);
        const o = (order[a.bucket] ?? 9) - (order[b.bucket] ?? 9);
        if (o) return o;
        if (a.dueDate && b.dueDate) return new Date(a.dueDate) - new Date(b.dueDate);
        if (a.dueDate) return -1;
        if (b.dueDate) return 1;
        return new Date(b.createdAt) - new Date(a.createdAt);
      });
  }, [withBucket, tab, query, priority]);

  useEffect(() => setPage(1), [tab, query, priority]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const visible = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const openId = params.get("task");
  const openTask = tasks.find((t) => t._id === openId);
  const openDetail = (id) => setParams((p) => { p.set("task", id); return p; });
  const closeDetail = () => setParams((p) => { p.delete("task"); return p; });

  const updateLocal = (t) => setTasks((list) => list.map((x) => (x._id === t._id ? { ...x, ...t } : x)));

  const openCreate = () => { setEditing(null); setForm(EMPTY_FORM); setFormError(""); setFormOpen(true); };
  const openEdit = (t) => {
    setEditing(t);
    setForm({
      title: t.title || "", description: t.description || "", type: t.type || "Daily", priority: t.priority || "medium",
      dueDate: t.dueDate ? format(new Date(t.dueDate), "yyyy-MM-dd") : "", notes: t.notes || "",
    });
    setFormError("");
    setFormOpen(true);
  };

  const saveTask = async (e) => {
    e.preventDefault();
    if (!form.title.trim()) { setFormError("Give the task a title."); return; }
    setSaving(true);
    try {
      const body = { ...form, dueDate: form.dueDate || undefined };
      if (editing) {
        const res = await internFetch(`/employee/task/${editing._id}`, { method: "PATCH", body });
        updateLocal(res.task);
        toast.success("Task updated");
      } else {
        const res = await internFetch("/employee/task", { method: "POST", body });
        setTasks((list) => [res.task, ...list]);
        toast.success("Task created");
      }
      setFormOpen(false);
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    setDeleting(true);
    try {
      await internFetch(`/employee/task/${toDelete._id}`, { method: "DELETE" });
      setTasks((list) => list.filter((t) => t._id !== toDelete._id));
      if (openId === toDelete._id) closeDetail();
      toast.success("Task deleted");
      setToDelete(null);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="My Tasks"
        description="Everything assigned to you, plus your personal to-dos."
        actions={<Button icon={Plus} onClick={openCreate}>Personal task</Button>}
      />

      <Tabs tabs={TAB_DEFS.map((d) => ({ value: d.value, label: d.label, count: counts[d.value] }))} value={tab} onChange={setTab} className="mb-4" />

      <div className="mb-4 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search tasks"
            className={`${inputClass} pl-9`} aria-label="Search tasks" />
        </div>
        <select value={priority} onChange={(e) => setPriority(e.target.value)} className={`${inputClass} sm:w-44`} aria-label="Filter by priority">
          <option value="all">All priorities</option>
          {Object.entries(PRIORITY).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
      </div>

      {error && !tasks.length ? (
        <ErrorState message={error} onRetry={load} />
      ) : (
        <Card>
          {loading && !tasks.length ? (
            <ul className="divide-y divide-slate-100">
              {[0, 1, 2, 3, 4].map((i) => (
                <li key={i} className="flex items-center gap-4 px-5 py-4"><Skeleton className="h-4 flex-1" /><Skeleton className="h-5 w-20" /></li>
              ))}
            </ul>
          ) : visible.length === 0 ? (
            <EmptyState
              icon={ListChecks}
              title={query || priority !== "all" ? "No tasks match your filters" : tab === "completed" ? "No completed tasks yet" : "No tasks here"}
              description={query || priority !== "all" ? "Try a different search or priority." : "New tasks from your coordinator will appear here."}
            />
          ) : (
            <ul className="divide-y divide-slate-100">
              {visible.map((t) => {
                const state = taskState(t);
                const pr = PRIORITY[t.priority] || PRIORITY.medium;
                return (
                  <li key={t._id}>
                    <button onClick={() => openDetail(t._id)} className="flex w-full flex-col gap-2 px-5 py-4 text-left transition-colors hover:bg-slate-50 sm:flex-row sm:items-center sm:gap-4">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <p className="truncate text-sm font-medium text-slate-900">{t.title}</p>
                          {t.assignedBy !== "admin" && <span className="hidden text-[11px] text-slate-400 sm:inline">Personal</span>}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                          <span className={`inline-flex items-center gap-1 ${t.bucket === "overdue" ? "text-rose-600" : ""}`}><Calendar className="h-3.5 w-3.5" />{fmtDue(t.dueDate)}</span>
                          <span>{t.type}</span>
                          {t.submissions?.length > 0 && <span className="inline-flex items-center gap-1"><Link2 className="h-3.5 w-3.5" />{t.submissions.length} submission{t.submissions.length > 1 ? "s" : ""}</span>}
                        </div>
                        {!isTaskCompleted(t) && t.progress > 0 && <ProgressBar value={t.progress} className="mt-2 max-w-xs" label="Progress" />}
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge tone={pr.tone}>{pr.label}</Badge>
                        <Badge tone={state.tone}>{state.label}</Badge>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {pages > 1 && (
            <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3 text-sm">
              <span className="text-slate-500">Page {page} of {pages} · {filtered.length} tasks</span>
              <div className="flex gap-1">
                <Button variant="secondary" size="sm" icon={ChevronLeft} disabled={page === 1} onClick={() => setPage((p) => p - 1)} aria-label="Previous page" />
                <Button variant="secondary" size="sm" icon={ChevronRight} disabled={page === pages} onClick={() => setPage((p) => p + 1)} aria-label="Next page" />
              </div>
            </div>
          )}
        </Card>
      )}

      <Drawer open={!!openTask} onClose={closeDetail} title={openTask?.title || "Task"}>
        {openTask && <TaskDetail task={openTask} onChange={updateLocal} onEdit={openEdit} onDelete={setToDelete} />}
      </Drawer>

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? "Edit personal task" : "New personal task"}
        footer={
          <>
            <Button variant="secondary" onClick={() => setFormOpen(false)} disabled={saving}>Cancel</Button>
            <Button type="submit" form="task-form" loading={saving}>{editing ? "Save changes" : "Create task"}</Button>
          </>
        }
      >
        <form id="task-form" onSubmit={saveTask} className="space-y-4" noValidate>
          {formError && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{formError}</p>}
          <Field label="Title" htmlFor="t-title" required>
            <input id="t-title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className={inputClass} maxLength={200} autoFocus />
          </Field>
          <Field label="Description" htmlFor="t-desc">
            <textarea id="t-desc" rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className={inputClass} />
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field label="Type" htmlFor="t-type">
              <select id="t-type" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} className={inputClass}>
                {["Daily", "Weekly", "Monthly", "Project"].map((v) => <option key={v}>{v}</option>)}
              </select>
            </Field>
            <Field label="Priority" htmlFor="t-pr">
              <select id="t-pr" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} className={inputClass}>
                {Object.entries(PRIORITY).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
            </Field>
            <Field label="Due date" htmlFor="t-due">
              <input id="t-due" type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} className={inputClass} />
            </Field>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!toDelete}
        title="Delete task?"
        message={`"${toDelete?.title}" will be permanently deleted.`}
        confirmLabel="Delete"
        loading={deleting}
        onConfirm={confirmDelete}
        onClose={() => setToDelete(null)}
      />
    </div>
  );
};

export default MyTasks;
