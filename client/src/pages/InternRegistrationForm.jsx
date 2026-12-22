// Public intern registration form (no login), reached via QR code:
//   /intern-registration/:formId
import React, { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { CheckCircle2, Loader2, Lock, AlertTriangle } from "lucide-react";
import { API_BASE, newIdempotencyKey } from "../config/api";

const YEARS = Array.from({ length: 12 }, (_, i) => new Date().getFullYear() - 4 + i);
const MODES = [["WFO", "Work From Office"], ["WFH", "Work From Home"], ["Hybrid", "Hybrid"]];
const EMPTY = { fullName: "", email: "", phone: "", college: "", degree: "", graduationYear: "", program: "", workMode: "", resumeUrl: "", website: "" };

const inputCls = (err) =>
  `block w-full border-0 border-b-2 bg-transparent px-0 py-2 text-[15px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-0 ${err ? "border-rose-400 focus:border-rose-500" : "border-slate-200 focus:border-violet-600"}`;

const Question = ({ id, label, required, error, hint, children }) => (
  <div className={`rounded-xl border bg-white p-5 sm:p-6 ${error ? "border-rose-300" : "border-slate-200"}`}>
    <label htmlFor={id} className="block text-[15px] font-medium text-slate-900">
      {label}{required && <span className="ml-1 text-rose-500" aria-hidden>*</span>}
    </label>
    {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    <div className="mt-3">{children}</div>
    {error && <p id={`${id}-err`} className="mt-2 flex items-center gap-1.5 text-xs text-rose-600"><AlertTriangle className="h-3.5 w-3.5" />{error}</p>}
  </div>
);

const Shell = ({ children }) => (
  <div className="min-h-screen bg-violet-50/60 px-4 py-8 sm:py-12">
    <div className="mx-auto w-full max-w-2xl space-y-3">{children}</div>
    <p className="mt-8 text-center text-xs text-slate-400">© {new Date().getFullYear()} SS Infotech · Your details are used only for internship enrolment.</p>
  </div>
);

const Banner = ({ title, description }) => (
  <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
    <div className="h-2.5 bg-violet-600" />
    <div className="p-5 sm:p-6">
      <div className="mb-4 flex items-center gap-2.5">
        <img src="/logo.jpg" alt="" className="h-9 w-9 rounded-lg object-cover" />
        <span className="text-sm font-semibold text-slate-700">SS Infotech</span>
      </div>
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">{title}</h1>
      {description && <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-600">{description}</p>}
    </div>
  </div>
);

const validate = (v, programs) => {
  const e = {};
  const name = v.fullName.trim();
  if (!name) e.fullName = "Enter your full name";
  else if (!/^[\p{L}][\p{L}\p{M}\s.'-]*$/u.test(name) || (name.match(/\p{L}/gu) || []).length < 2) e.fullName = "Use at least 2 letters (letters, spaces, . ' - only)";
  if (!/^[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/.test(v.email.trim())) e.email = "Enter a valid email address";
  const phone = v.phone.trim();
  const digits = phone.replace(/\D/g, "");
  const national = digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits.length === 11 && digits.startsWith("0") ? digits.slice(1) : digits;
  const intl = phone.startsWith("+") && !digits.startsWith("91") && digits.length >= 8 && digits.length <= 15;
  if (!/^\+?[\d\s()-]+$/.test(phone) || !(intl || /^[6-9]\d{9}$/.test(national))) e.phone = "Enter a valid 10-digit mobile number (or + and country code)";
  if (!v.degree.trim()) e.degree = "This question is required";
  if (!v.program.trim()) e.program = programs.length ? "Choose a program" : "This question is required";
  if (!v.workMode) e.workMode = "Choose a mode";
  if (v.resumeUrl.trim() && !/^https?:\/\/\S+\.\S+/.test(v.resumeUrl.trim())) e.resumeUrl = "Enter a full link starting with https://";
  return e;
};

const InternRegistrationForm = () => {
  const { formId } = useParams();
  const [form, setForm] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [values, setValues] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState("");
  const [done, setDone] = useState(false);
  // Double taps / flaky mobile networks: one submission is recorded once
  const idemKey = useRef(newIdempotencyKey());

  useEffect(() => {
    fetch(`${API_BASE}/public/registration-forms/${encodeURIComponent(formId)}`)
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.message || "This form is not available");
        setForm(d.form);
        document.title = `${d.form.title} · SS Infotech`;
      })
      .catch((e) => setLoadError(e.message === "Failed to fetch" ? "Can't reach the server. Check your connection and refresh." : e.message));
  }, [formId]);

  const set = (k) => (e) => {
    setValues((v) => ({ ...v, [k]: e.target.value }));
    if (errors[k]) setErrors((er) => ({ ...er, [k]: undefined }));
  };

  const submit = async (e) => {
    e.preventDefault();
    setServerError("");
    const errs = validate(values, form.programs || []);
    setErrors(errs);
    if (Object.keys(errs).length) {
      document.getElementById(Object.keys(errs)[0])?.focus();
      return;
    }
    setSubmitting(true);
    try {
      const r = await fetch(`${API_BASE}/public/registration-forms/${encodeURIComponent(formId)}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": idemKey.current },
        body: JSON.stringify(values),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.message || "Submission failed. Please try again.");
      setDone(true);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      if (err.message !== "Failed to fetch") idemKey.current = newIdempotencyKey(); // retry a network failure with the same key
      setServerError(err.message === "Failed to fetch" ? "Can't reach the server. Check your connection and try again." : err.message);
    } finally {
      setSubmitting(false);
    }
  };

  if (loadError) {
    return (
      <Shell>
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
          <AlertTriangle className="mx-auto h-8 w-8 text-amber-500" />
          <p className="mt-3 font-medium text-slate-900">{loadError}</p>
          <p className="mt-1 text-sm text-slate-500">Please check the link or QR code with your coordinator.</p>
        </div>
      </Shell>
    );
  }
  if (!form) {
    return <Shell><div className="flex justify-center py-24" role="status" aria-label="Loading"><Loader2 className="h-8 w-8 animate-spin text-violet-600" /></div></Shell>;
  }
  if (!form.enabled) {
    return (
      <Shell>
        <Banner title={form.title} />
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
          <Lock className="mx-auto h-8 w-8 text-slate-400" />
          <p className="mt-3 font-medium text-slate-900">This form is no longer accepting responses</p>
          <p className="mt-1 text-sm text-slate-500">Contact the SS Infotech internship team if you think this is a mistake.</p>
        </div>
      </Shell>
    );
  }
  if (done) {
    return (
      <Shell>
        <Banner title={form.title} />
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
          <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500" />
          <h2 className="mt-3 text-xl font-semibold text-slate-900">Registration received</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
            Thanks, {values.fullName.split(" ")[0]}! Our team will review your application. Once it's approved you'll receive your intern portal login details.
          </p>
        </div>
      </Shell>
    );
  }

  const programs = form.programs || [];
  const err = (k) => errors[k];
  const aria = (k) => ({ "aria-invalid": !!err(k), "aria-describedby": err(k) ? `${k}-err` : undefined });

  return (
    <Shell>
      <Banner title={form.title} description={form.description} />
      <p className="px-1 text-xs text-rose-600">* Indicates required question</p>
      <form onSubmit={submit} noValidate className="space-y-3">
        {/* Spam trap: hidden from people, filled by bots */}
        <div className="absolute left-[-9999px]" aria-hidden="true">
          <label htmlFor="website">Website</label>
          <input id="website" tabIndex={-1} autoComplete="off" value={values.website} onChange={set("website")} />
        </div>

        <Question id="fullName" label="Full name" required error={err("fullName")}>
          <input id="fullName" value={values.fullName} onChange={set("fullName")} className={inputCls(err("fullName"))} placeholder="Your answer" autoComplete="name" maxLength={100} {...aria("fullName")} />
        </Question>
        <Question id="email" label="Email" required error={err("email")}>
          <input id="email" type="email" value={values.email} onChange={set("email")} className={inputCls(err("email"))} placeholder="Your answer" autoComplete="email" {...aria("email")} />
        </Question>
        <Question id="phone" label="Mobile number" required error={err("phone")}>
          <input id="phone" type="tel" inputMode="tel" value={values.phone} onChange={set("phone")} className={inputCls(err("phone"))} placeholder="Your answer" autoComplete="tel" {...aria("phone")} />
        </Question>
        <Question id="college" label="College name" error={err("college")}>
          <input id="college" value={values.college} onChange={set("college")} className={inputCls(err("college"))} placeholder="Your answer" maxLength={150} {...aria("college")} />
        </Question>
        <Question id="degree" label="Degree / course" required error={err("degree")} hint="e.g. B.Tech Computer Engineering, BCA, MCA">
          <input id="degree" value={values.degree} onChange={set("degree")} className={inputCls(err("degree"))} placeholder="Your answer" maxLength={100} {...aria("degree")} />
        </Question>
        <Question id="graduationYear" label="Graduation year" error={err("graduationYear")}>
          <select id="graduationYear" value={values.graduationYear} onChange={set("graduationYear")} className={`${inputCls()} max-w-[12rem]`}>
            <option value="">Choose</option>
            {YEARS.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </Question>
        <Question id="program" label="Technology / internship program" required error={err("program")}>
          {programs.length ? (
            <div className="space-y-2" role="radiogroup" aria-labelledby="program">
              {programs.map((p) => (
                <label key={p} className="flex cursor-pointer items-center gap-3 rounded-lg px-1 py-1.5 text-[15px] text-slate-800 hover:bg-slate-50">
                  <input type="radio" name="program" value={p} checked={values.program === p} onChange={set("program")} className="h-4 w-4 accent-violet-600" />
                  {p}
                </label>
              ))}
            </div>
          ) : (
            <input id="program" value={values.program} onChange={set("program")} className={inputCls(err("program"))} placeholder="e.g. MERN Stack, Python, UI/UX" maxLength={100} {...aria("program")} />
          )}
        </Question>
        <Question id="workMode" label="Preferred internship mode" required error={err("workMode")}>
          <div className="space-y-2" role="radiogroup">
            {MODES.map(([v, l]) => (
              <label key={v} className="flex cursor-pointer items-center gap-3 rounded-lg px-1 py-1.5 text-[15px] text-slate-800 hover:bg-slate-50">
                <input type="radio" name="workMode" value={v} checked={values.workMode === v} onChange={set("workMode")} className="h-4 w-4 accent-violet-600" />
                {l}
              </label>
            ))}
          </div>
        </Question>
        <Question id="resumeUrl" label="Resume link" error={err("resumeUrl")} hint="Optional: a Google Drive, Dropbox or portfolio link set to 'anyone with the link can view'.">
          <input id="resumeUrl" type="url" value={values.resumeUrl} onChange={set("resumeUrl")} className={inputCls(err("resumeUrl"))} placeholder="https://" {...aria("resumeUrl")} />
        </Question>

        {serverError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{serverError}</p>}
        <div className="flex items-center justify-between gap-3 pt-1">
          <button type="submit" disabled={submitting} className="inline-flex h-11 items-center gap-2 rounded-lg bg-violet-600 px-6 text-sm font-medium text-white hover:bg-violet-700 disabled:bg-violet-300">
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />} Submit
          </button>
          <button type="button" onClick={() => { setValues(EMPTY); setErrors({}); }} className="text-sm font-medium text-violet-700 hover:underline">Clear form</button>
        </div>
      </form>
    </Shell>
  );
};

export default InternRegistrationForm;
