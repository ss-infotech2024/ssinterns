// Intern portal design system: small, consistent primitives used by every page.
// Neutral slate surfaces, one violet accent, status colours only for meaning.
import React, { useEffect, useRef } from "react";
import { Loader2, X, AlertTriangle, RefreshCw } from "lucide-react";

const cx = (...c) => c.filter(Boolean).join(" ");

/* ---------- Layout ---------- */
export const PageHeader = ({ title, description, actions }) => (
  <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
    <div className="min-w-0">
      <h1 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">{title}</h1>
      {description && <p className="mt-1 text-sm text-slate-500">{description}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </div>
);

export const Card = ({ className, children, as: Tag = "div", ...rest }) => (
  <Tag className={cx("rounded-xl border border-slate-200 bg-white", className)} {...rest}>
    {children}
  </Tag>
);

export const CardHeader = ({ title, subtitle, action, className }) => (
  <div className={cx("flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4", className)}>
    <div className="min-w-0">
      <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
      {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
    </div>
    {action}
  </div>
);

/* ---------- Buttons ---------- */
const BTN_VARIANTS = {
  primary: "bg-violet-600 text-white hover:bg-violet-700 disabled:bg-violet-300",
  secondary: "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:text-slate-400",
  ghost: "text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:text-slate-300",
  danger: "bg-rose-600 text-white hover:bg-rose-700 disabled:bg-rose-300",
  success: "bg-emerald-600 text-white hover:bg-emerald-700 disabled:bg-emerald-300",
};
const BTN_SIZES = {
  sm: "h-8 px-3 text-xs gap-1.5",
  md: "h-10 px-4 text-sm gap-2",
};

export const Button = ({
  variant = "primary", size = "md", loading = false, icon: Icon, className, children, disabled, type = "button", ...rest
}) => (
  <button
    type={type}
    disabled={disabled || loading}
    className={cx(
      "inline-flex shrink-0 items-center justify-center rounded-lg font-medium transition-colors",
      "focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed",
      BTN_VARIANTS[variant], BTN_SIZES[size], className
    )}
    {...rest}
  >
    {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : Icon ? <Icon className="h-4 w-4" /> : null}
    {children}
  </button>
);

/* ---------- Badges ---------- */
const TONES = {
  slate: "bg-slate-100 text-slate-700 ring-slate-200",
  violet: "bg-violet-50 text-violet-700 ring-violet-200",
  blue: "bg-sky-50 text-sky-700 ring-sky-200",
  green: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  amber: "bg-amber-50 text-amber-800 ring-amber-200",
  red: "bg-rose-50 text-rose-700 ring-rose-200",
};

export const Badge = ({ tone = "slate", children, className, dot = false }) => (
  <span className={cx("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset", TONES[tone], className)}>
    {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />}
    {children}
  </span>
);

/* ---------- Feedback ---------- */
export const Skeleton = ({ className }) => (
  <div className={cx("animate-pulse rounded-md bg-slate-200/70", className)} aria-hidden />
);

export const EmptyState = ({ icon: Icon, title, description, action, className }) => (
  <div className={cx("flex flex-col items-center justify-center px-6 py-12 text-center", className)}>
    {Icon && (
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
        <Icon className="h-5 w-5" />
      </div>
    )}
    <p className="text-sm font-medium text-slate-800">{title}</p>
    {description && <p className="mt-1 max-w-sm text-sm text-slate-500">{description}</p>}
    {action && <div className="mt-4">{action}</div>}
  </div>
);

export const ErrorState = ({ message, onRetry }) => (
  <Card className="flex flex-col items-center px-6 py-12 text-center">
    <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
      <AlertTriangle className="h-5 w-5" />
    </div>
    <p className="text-sm font-medium text-slate-800">Something went wrong</p>
    <p className="mt-1 max-w-sm text-sm text-slate-500">{message}</p>
    {onRetry && (
      <Button variant="secondary" size="sm" icon={RefreshCw} className="mt-4" onClick={onRetry}>
        Try again
      </Button>
    )}
  </Card>
);

export const ProgressBar = ({ value = 0, tone = "violet", className, label }) => {
  const v = Math.max(0, Math.min(100, Math.round(value || 0)));
  const bar = { violet: "bg-violet-600", green: "bg-emerald-500", amber: "bg-amber-500", red: "bg-rose-500" }[tone];
  return (
    <div
      className={cx("h-1.5 w-full overflow-hidden rounded-full bg-slate-100", className)}
      role="progressbar" aria-valuenow={v} aria-valuemin={0} aria-valuemax={100} aria-label={label}
    >
      <div className={cx("h-full rounded-full transition-[width] duration-500", bar)} style={{ width: `${v}%` }} />
    </div>
  );
};

export const ProgressRing = ({ value, size = 96, stroke = 8, children }) => {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = value === null || value === undefined ? 0 : Math.max(0, Math.min(100, value));
  return (
    <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} stroke="currentColor" strokeWidth={stroke} fill="none" className="text-slate-100" />
        <circle
          cx={size / 2} cy={size / 2} r={r} stroke="currentColor" strokeWidth={stroke} fill="none" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c - (v / 100) * c}
          className="text-violet-600 transition-[stroke-dashoffset] duration-700"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">{children}</div>
    </div>
  );
};

export const StatCard = ({ label, value, hint, icon: Icon, tone = "slate", loading }) => {
  const iconTone = {
    slate: "bg-slate-100 text-slate-600", violet: "bg-violet-50 text-violet-600",
    green: "bg-emerald-50 text-emerald-600", amber: "bg-amber-50 text-amber-600", red: "bg-rose-50 text-rose-600",
    blue: "bg-sky-50 text-sky-600",
  }[tone];
  return (
    <Card className="p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium text-slate-500">{label}</p>
        {Icon && (
          <span className={cx("flex h-7 w-7 items-center justify-center rounded-lg", iconTone)}>
            <Icon className="h-3.5 w-3.5" />
          </span>
        )}
      </div>
      {loading ? <Skeleton className="mt-2 h-7 w-16" /> : (
        <p className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">{value}</p>
      )}
      {hint && <p className="mt-1 truncate text-xs text-slate-500">{hint}</p>}
    </Card>
  );
};

/* ---------- Segmented tabs ---------- */
export const Tabs = ({ tabs, value, onChange, className }) => (
  <div className={cx("-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0", className)}>
    <div role="tablist" className="inline-flex min-w-max gap-1 rounded-lg bg-slate-100 p-1">
      {tabs.map((t) => (
        <button
          key={t.value}
          role="tab"
          aria-selected={value === t.value}
          onClick={() => onChange(t.value)}
          className={cx(
            "inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors",
            value === t.value ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
          )}
        >
          {t.label}
          {t.count !== undefined && (
            <span className={cx("rounded-full px-1.5 text-xs", value === t.value ? "bg-slate-100 text-slate-700" : "bg-slate-200/70 text-slate-600")}>
              {t.count}
            </span>
          )}
        </button>
      ))}
    </div>
  </div>
);

/* ---------- Overlays ---------- */
const useOverlay = (open, onClose) => {
  const ref = useRef(null);
  // Latest onClose without re-running the effect: callers often pass a new
  // function each render, and re-running would steal focus from inputs
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return undefined;
    const prev = document.activeElement;
    const onKey = (e) => e.key === "Escape" && closeRef.current?.();
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // Move focus into the dialog for keyboard and screen-reader users
    const t = setTimeout(() => ref.current?.focus(), 0);
    return () => {
      clearTimeout(t);
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      prev?.focus?.();
    };
  }, [open]);
  return ref;
};

export const Modal = ({ open, onClose, title, children, footer, size = "md" }) => {
  const ref = useOverlay(open, onClose);
  if (!open) return null;
  const width = { sm: "sm:max-w-sm", md: "sm:max-w-lg", lg: "sm:max-w-2xl" }[size];
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <div className="absolute inset-0 bg-slate-900/40" onClick={onClose} aria-hidden />
      <div
        ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title}
        className={cx("relative flex max-h-[92vh] w-full flex-col rounded-t-2xl bg-white shadow-xl outline-none sm:rounded-2xl", width)}
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-900">{title}</h2>
          <button onClick={onClose} className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex flex-col-reverse gap-2 border-t border-slate-100 px-5 py-3 sm:flex-row sm:justify-end">{footer}</div>}
      </div>
    </div>
  );
};

export const Drawer = ({ open, onClose, title, children, footer }) => {
  const ref = useOverlay(open, onClose);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-slate-900/40" onClick={onClose} aria-hidden />
      <aside
        ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title}
        className="relative flex h-full w-full max-w-xl flex-col bg-white shadow-xl outline-none"
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <h2 className="truncate text-base font-semibold text-slate-900">{title}</h2>
          <button onClick={onClose} className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-5">{children}</div>
        {footer && <div className="border-t border-slate-100 px-5 py-3">{footer}</div>}
      </aside>
    </div>
  );
};

export const ConfirmDialog = ({ open, title, message, confirmLabel = "Confirm", tone = "danger", loading, onConfirm, onClose }) => (
  <Modal
    open={open} onClose={onClose} title={title} size="sm"
    footer={
      <>
        <Button variant="secondary" onClick={onClose} disabled={loading}>Cancel</Button>
        <Button variant={tone} onClick={onConfirm} loading={loading}>{confirmLabel}</Button>
      </>
    }
  >
    <p className="text-sm text-slate-600">{message}</p>
  </Modal>
);

/* ---------- Form fields ---------- */
export const Field = ({ label, htmlFor, hint, error, children, required }) => (
  <div>
    <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-medium text-slate-700">
      {label}{required && <span className="ml-0.5 text-rose-500">*</span>}
    </label>
    {children}
    {error ? <p className="mt-1 text-xs text-rose-600">{error}</p> : hint ? <p className="mt-1 text-xs text-slate-500">{hint}</p> : null}
  </div>
);

export const inputClass =
  "block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 " +
  "focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/20 disabled:bg-slate-50 disabled:text-slate-500";
