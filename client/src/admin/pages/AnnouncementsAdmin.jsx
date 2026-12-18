// Admin: post announcements to all interns or one department.
import React, { useCallback, useEffect, useState } from "react";
import { toast, Toaster } from "react-hot-toast";
import { Megaphone, Trash2, Send, Loader2 } from "lucide-react";
import { formatDistanceToNowStrict } from "date-fns";
import { adminFetch } from "../../config/api";
import { DEPARTMENTS } from "../../constants/departments";

const input =
  "block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/20";
const EMPTY = { title: "", body: "", priority: "normal", department: "" };

const AnnouncementsAdmin = () => {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminFetch("/employee/admin/announcements");
      setItems(res.announcements || []);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const submit = async (e) => {
    e.preventDefault();
    const next = {};
    if (!form.title.trim()) next.title = "Title is required";
    if (!form.body.trim()) next.body = "Message is required";
    setErrors(next);
    if (Object.keys(next).length) return;
    setSaving(true);
    try {
      const res = await adminFetch("/employee/admin/announcements", {
        method: "POST",
        body: { ...form, department: form.department || null },
      });
      setItems((list) => [res.announcement, ...list]);
      setForm(EMPTY);
      toast.success("Announcement posted and interns notified");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (a) => {
    if (!window.confirm(`Delete "${a.title}"? Interns will no longer see it.`)) return;
    setDeleting(a._id);
    try {
      await adminFetch(`/employee/admin/announcements/${a._id}`, { method: "DELETE" });
      setItems((list) => list.filter((x) => x._id !== a._id));
      toast.success("Announcement deleted");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDeleting(null);
    }
  };

  return (
    <div className="admin-page">
      <Toaster position="top-right" />
      <div>
        <h1 className="admin-page-title">Announcements</h1>
        <p className="admin-page-subtitle">Interns see these in their portal and get a notification.</p>
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <form onSubmit={submit} className="admin-card space-y-4 p-4 lg:col-span-2" noValidate>
          <h2 className="text-sm font-semibold text-slate-900">New announcement</h2>
          <div>
            <label htmlFor="a-title" className="mb-1.5 block text-sm font-medium text-slate-700">Title</label>
            <input id="a-title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className={input} maxLength={200} />
            {errors.title && <p className="mt-1 text-xs text-rose-600">{errors.title}</p>}
          </div>
          <div>
            <label htmlFor="a-body" className="mb-1.5 block text-sm font-medium text-slate-700">Message</label>
            <textarea id="a-body" rows={6} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} className={input} maxLength={5000} />
            {errors.body && <p className="mt-1 text-xs text-rose-600">{errors.body}</p>}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="a-dept" className="mb-1.5 block text-sm font-medium text-slate-700">Audience</label>
              <select id="a-dept" value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} className={input}>
                <option value="">All interns</option>
                {DEPARTMENTS.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="a-pr" className="mb-1.5 block text-sm font-medium text-slate-700">Priority</label>
              <select id="a-pr" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} className={input}>
                <option value="normal">Normal</option>
                <option value="important">Important</option>
              </select>
            </div>
          </div>
          <button type="submit" disabled={saving} className="inline-flex items-center gap-2 rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium text-white hover:bg-violet-700 disabled:opacity-60">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Post announcement
          </button>
        </form>

        <div className="admin-card lg:col-span-3">
          <div className="border-b border-slate-100 px-4 py-3 text-sm font-semibold text-slate-900">Posted ({items.length})</div>
          {loading ? (
            <div className="space-y-3 p-4">{[0, 1, 2].map((i) => <div key={i} className="h-16 animate-pulse rounded bg-slate-100" />)}</div>
          ) : items.length === 0 ? (
            <div className="admin-empty">
              <Megaphone className="mb-2 h-6 w-6 text-slate-400" />
              <p className="text-sm text-slate-500">No announcements yet.</p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {items.map((a) => (
                <li key={a._id} className="flex gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-medium text-slate-900">{a.title}</p>
                      {a.priority === "important" && <span className="rounded-full bg-rose-50 px-2 py-0.5 text-xs font-medium text-rose-700">Important</span>}
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                        {a.department ? DEPARTMENTS.find((d) => d.id === a.department)?.name || "Department" : "All interns"}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-sm text-slate-600">{a.body}</p>
                    <p className="mt-1 text-xs text-slate-400">{formatDistanceToNowStrict(new Date(a.createdAt), { addSuffix: true })}</p>
                  </div>
                  <button onClick={() => remove(a)} disabled={deleting === a._id} className="self-start rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600" aria-label={`Delete ${a.title}`}>
                    {deleting === a._id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};

export default AnnouncementsAdmin;
