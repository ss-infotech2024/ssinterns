import React, { useCallback, useEffect, useState } from "react";
import { Megaphone } from "lucide-react";
import { internFetch } from "../../config/api";
import { PageHeader, Card, Badge, Button, Skeleton, EmptyState, ErrorState } from "../ui";
import { fmtDate, fmtRelative, departmentName } from "../lib/format";

const Announcements = () => {
  const [items, setItems] = useState([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async (p = 1) => {
    setLoading(true);
    setError("");
    try {
      const res = await internFetch(`/employee/my/announcements?page=${p}&limit=10`);
      setItems((prev) => (p === 1 ? res.announcements : [...prev, ...res.announcements]));
      setPage(res.page);
      setPages(res.pages || 1);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(1); }, [load]);

  return (
    <div>
      <PageHeader title="Announcements" description="Updates from your internship coordinators." />
      {error && !items.length ? <ErrorState message={error} onRetry={() => load(1)} /> : loading && !items.length ? (
        <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-28 rounded-xl" />)}</div>
      ) : items.length === 0 ? (
        <Card><EmptyState icon={Megaphone} title="No announcements yet" description="When your coordinators post an update, you'll see it here and get a notification." /></Card>
      ) : (
        <div className="space-y-3">
          {items.map((a) => (
            <Card key={a._id} as="article" className={`p-5 ${a.priority === "important" ? "border-l-4 border-l-rose-400" : ""}`}>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-slate-900">{a.title}</h2>
                {a.priority === "important" && <Badge tone="red">Important</Badge>}
                {a.department ? <Badge>{departmentName(a.department)}</Badge> : null}
              </div>
              <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-700">{a.body}</p>
              <p className="mt-3 text-xs text-slate-400" title={fmtDate(a.createdAt, "d MMM yyyy, h:mm a")}>{fmtRelative(a.createdAt)}</p>
            </Card>
          ))}
          {page < pages && (
            <div className="flex justify-center pt-2">
              <Button variant="secondary" loading={loading} onClick={() => load(page + 1)}>Load more</Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default Announcements;
