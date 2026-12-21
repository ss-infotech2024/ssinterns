import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Loader2, Eye, EyeOff, Building2 } from "lucide-react";
import { API_BASE } from "../config/api";

const EmployerLogin = () => {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    if (!email.trim() || !password) return setError("Enter your email and password");
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/employers/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.token) throw new Error(data.message || "Login failed");
      localStorage.setItem("employerToken", data.token);
      localStorage.setItem("employerData", JSON.stringify(data.employer));
      localStorage.setItem("userRole", "employer");
      navigate("/employer/dashboard", { replace: true });
    } catch (err) {
      setError(err.message === "Failed to fetch" ? "Can't reach the server. Try again." : err.message);
    } finally {
      setLoading(false);
    }
  };

  const input = "block w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/20";

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <img src="/logo.jpg" alt="SS Infotech" className="mx-auto h-14 w-14 rounded-xl object-cover" />
          <h1 className="mt-4 text-xl font-semibold tracking-tight text-slate-900">Employer sign in</h1>
          <p className="mt-1 text-sm text-slate-500">Manage the SS Infotech intern database</p>
        </div>
        <form onSubmit={submit} noValidate className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          {error && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
          <div>
            <label htmlFor="emp-email" className="mb-1.5 block text-sm font-medium text-slate-700">Email</label>
            <input id="emp-email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} className={input} />
          </div>
          <div>
            <label htmlFor="emp-pass" className="mb-1.5 block text-sm font-medium text-slate-700">Password</label>
            <div className="relative">
              <input id="emp-pass" type={show ? "text" : "password"} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={`${input} pr-10`} />
              <button type="button" onClick={() => setShow((s) => !s)} className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-slate-400 hover:text-slate-600" aria-label={show ? "Hide password" : "Show password"}>
                {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
          <button type="submit" disabled={loading} className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-violet-600 text-sm font-medium text-white hover:bg-violet-700 disabled:bg-violet-300">
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Building2 className="h-4 w-4" />} Sign in
          </button>
        </form>
        <p className="mt-6 text-center text-sm text-slate-500">
          Intern? <Link to="/employee/login" className="font-medium text-violet-700 hover:underline">Intern login</Link>
          <span className="mx-2 text-slate-300">·</span>
          <Link to="/admin" className="font-medium text-violet-700 hover:underline">Admin</Link>
        </p>
      </div>
    </div>
  );
};

export default EmployerLogin;
