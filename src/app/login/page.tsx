"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  Globe,
  KeyRound,
  Lock,
  Mail,
  User,
  UserPlus,
} from "lucide-react";

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"LOGIN" | "REGISTER" | "RESET">("LOGIN");
  const [resetTab, setResetTab] = useState<"AGENT" | "ADMIN">("AGENT");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(false);

  // Password recovery state
  const [agentResetPassword, setAgentResetPassword] = useState("");
  const [managerResetEmail, setManagerResetEmail] = useState("");
  const [managerOtpSent, setManagerOtpSent] = useState(false);
  const [managerOtp, setManagerOtp] = useState("");
  const [managerNewPassword, setManagerNewPassword] = useState("");

  // IP registration fields
  const [detectedIp, setDetectedIp] = useState<string>("...");
  const [isPrivateLan, setIsPrivateLan] = useState<boolean>(false);
  const [serverPrivateIps, setServerPrivateIps] = useState<string[]>([]);
  const [ipAccountStatus, setIpAccountStatus] = useState<{
    name: string;
    approvalStatus: string;
  } | null>(null);
  const [regName, setRegName] = useState("");
  const [regPassword, setRegPassword] = useState("");

  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [setupName, setSetupName] = useState("");
  const [setupEmail, setSetupEmail] = useState("");
  const [setupPassword, setSetupPassword] = useState("");

  async function refreshMyIp() {
    try {
      const res = await fetch("/api/auth/my-ip");
      if (res.ok) {
        const json = await res.json();
        setDetectedIp(json.ip);
        setIsPrivateLan(Boolean(json.isPrivateLan));
        setServerPrivateIps(json.serverPrivateIps ?? []);
        setIpAccountStatus(json.existingAccount);
      }
    } catch {
      setDetectedIp("Unavailable");
    }
  }

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/auth/me").then(async (res) =>
        res.ok ? res.json().catch(() => null) : null
      ),
      fetch("/api/auth/setup").then(async (res) =>
        res.ok ? res.json().catch(() => null) : null
      ),
    ])
      .then(([meJson, setupJson]) => {
        if (!active) return;
        if (meJson?.user) {
          router.replace(meJson.user.role === "AGENT" ? "/leads" : "/");
          return;
        }
        if (setupJson?.needsSetup) {
          setNeedsSetup(true);
        }
        setCheckingSession(false);
      })
      .catch(() => {
        if (active) setCheckingSession(false);
      });

    refreshMyIp();
    try {
      const saved = window.localStorage.getItem("lifechart_dashboard_remember_identifier");
      if (saved) {
        setIdentifier(saved);
        setRememberMe(true);
      }
    } catch {
      // Ignore storage access errors
    }

    return () => {
      active = false;
    };
  }, [router]);

  async function submitLogin(targetIdentifier: string, targetPassword: string) {
    setError(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: targetIdentifier,
          password: targetPassword,
          rememberMe,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Sign in failed");
        setLoading(false);
        return;
      }
      try {
        if (rememberMe) {
          window.localStorage.setItem(
            "lifechart_dashboard_remember_identifier",
            targetIdentifier.trim()
          );
        } else {
          window.localStorage.removeItem("lifechart_dashboard_remember_identifier");
        }
      } catch {
        // Ignore storage access errors
      }
      router.replace(data.user.role === "AGENT" ? "/leads" : "/");
    } catch {
      setError("Network error while signing in.");
      setLoading(false);
    }
  }

  function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    submitLogin(identifier, password);
  }

  async function handleRegisterSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: regName,
          password: regPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Registration failed.");
      } else {
        setSuccessMsg(data.message);
        setRegName("");
        setRegPassword("");
        setIdentifier(data.user.registeredIp || detectedIp);
        setPassword("");
        await refreshMyIp();
      }
    } catch {
      setError("Network error during registration.");
    } finally {
      setLoading(false);
    }
  }

  async function handleAgentResetSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/agent-forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newPassword: agentResetPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to submit password reset request.");
      } else {
        setSuccessMsg(data.message);
        setAgentResetPassword("");
      }
    } catch {
      setError("Network error while submitting password reset.");
    } finally {
      setLoading(false);
    }
  }

  async function handleManagerRequestOtp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/forgot-password/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: managerResetEmail }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to send verification code.");
      } else {
        setManagerOtpSent(true);
        setSuccessMsg(data.message);
      }
    } catch {
      setError("Network error while sending verification code.");
    } finally {
      setLoading(false);
    }
  }

  async function handleManagerVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/forgot-password/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: managerResetEmail,
          otp: managerOtp,
          newPassword: managerNewPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to reset password.");
      } else {
        setMode("LOGIN");
        setIdentifier(managerResetEmail.trim().toLowerCase());
        setPassword("");
        setManagerOtpSent(false);
        setManagerOtp("");
        setManagerNewPassword("");
        setSuccessMsg(data.message);
      }
    } catch {
      setError("Network error while resetting password.");
    } finally {
      setLoading(false);
    }
  }

  async function handleSetup(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: setupName,
          email: setupEmail,
          password: setupPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to create Manager account.");
      } else {
        router.replace("/");
      }
    } catch {
      setError("Network error during initial setup.");
    } finally {
      setLoading(false);
    }
  }

  if (checkingSession) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 px-4">
        <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white px-6 py-4 shadow-xl">
          <div className="h-4 w-4 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
          <span className="text-sm font-medium text-slate-600">
            Checking session...
          </span>
        </div>
      </div>
    );
  }

  if (needsSetup) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 px-4 py-10">
        <div className="w-full max-w-md rounded-2xl border border-white/10 bg-white p-8 shadow-2xl">
          <div className="mb-6 text-center">
            <h1 className="text-2xl font-bold text-slate-900">
              First-Time Manager Setup
            </h1>
            <p className="mt-1.5 text-sm text-slate-500">
              Create the initial Manager account for Lifechart Dashboard.
            </p>
          </div>
          {error && (
            <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
              {error}
            </div>
          )}
          <form onSubmit={handleSetup} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Full Name
              </label>
              <input
                type="text"
                required
                minLength={2}
                value={setupName}
                onChange={(e) => setSetupName(e.target.value)}
                placeholder="e.g. Lifechart Manager"
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Manager Email
              </label>
              <input
                type="email"
                required
                value={setupEmail}
                onChange={(e) => setSetupEmail(e.target.value)}
                placeholder="manager@lifechart.com"
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Password (min 8 chars)
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={setupPassword}
                onChange={(e) => setSetupPassword(e.target.value)}
                placeholder="Choose a strong password"
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-60"
            >
              {loading ? "Creating account..." : "Create Manager Account"}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col justify-center bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 px-4 py-12">
      <div className="mx-auto w-full max-w-md rounded-2xl border border-white/10 bg-white p-8 shadow-2xl">
        <div className="mb-5 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-600 text-white shadow">
            <Mail className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Lifechart Dashboard</h1>
            <p className="text-xs text-slate-500">
              Gmail Lead Scraper &amp; Order Dispatch Service
            </p>
          </div>
        </div>

        {/* Mode Tabs */}
        {mode === "RESET" ? (
          <div className="mb-5 flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <KeyRound className="h-4 w-4 text-indigo-600" />
              Recover Account
            </div>
            <button
              type="button"
              onClick={() => {
                setMode("LOGIN");
                setError(null);
                setSuccessMsg(null);
              }}
              className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Sign In
            </button>
          </div>
        ) : (
          <div className="mb-5 grid grid-cols-2 rounded-xl border border-slate-200 bg-slate-50 p-1">
            <button
              type="button"
              onClick={() => {
                setMode("LOGIN");
                setError(null);
              }}
              className={`rounded-lg py-2 text-xs font-semibold transition ${
                mode === "LOGIN"
                  ? "bg-white text-indigo-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("REGISTER");
                setError(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
                mode === "REGISTER"
                  ? "bg-white text-indigo-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <UserPlus className="h-3.5 w-3.5" /> Agent Sign Up (IP)
            </button>
          </div>
        )}

        {error && (
          <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
            {error}
          </div>
        )}

        {successMsg && (
          <div className="mb-4 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {mode === "LOGIN" ? (
          <form onSubmit={handleFormSubmit} className="space-y-4">
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-700">
                  Email or IP Address
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setIdentifier(detectedIp);
                    setPassword("");
                  }}
                  className="text-[11px] font-semibold text-indigo-600 hover:underline"
                >
                  Use My IP ({detectedIp})
                </button>
              </div>
              <div className="relative">
                <Globe className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 py-2 pr-3 pl-9 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                  placeholder="192.168.1.25 or tech@lifechart.com"
                />
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-700">
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setMode("RESET");
                    setResetTab(identifier.includes("@") ? "ADMIN" : "AGENT");
                    if (identifier.includes("@")) {
                      setManagerResetEmail(identifier);
                    }
                    setError(null);
                    setSuccessMsg(null);
                  }}
                  className="text-[11px] font-semibold text-indigo-600 hover:underline"
                >
                  Forgot password?
                </button>
              </div>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 py-2 pr-3 pl-9 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                  placeholder="••••••••"
                />
              </div>
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600 select-none">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              <span>Remember me (stay signed in for 30 days)</span>
            </label>

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-indigo-600 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-60"
            >
              {loading ? "Signing in..." : "Sign In"}
            </button>
          </form>
        ) : mode === "REGISTER" ? (
          <form onSubmit={handleRegisterSubmit} className="space-y-4">
            <div className="rounded-xl border border-indigo-100 bg-indigo-50/70 p-3 text-xs">
              <div className="flex items-center justify-between font-semibold text-indigo-950">
                <span className="flex items-center gap-1.5">
                  <Globe className="h-3.5 w-3.5 text-indigo-600" />
                  {isPrivateLan ? "Detected Private IP" : "Detected IP"}
                </span>
                <span className="rounded-md bg-white px-2 py-0.5 font-mono text-xs font-bold text-indigo-700 shadow-2xs">
                  {detectedIp}
                </span>
              </div>
              <p className="mt-1.5 text-[11px] text-indigo-800/80">
                Your agent account will be bound to this private IP address. A Manager must approve your account before you can sign in and receive leads.
              </p>
              {!isPrivateLan && serverPrivateIps.length > 0 && (
                <div className="mt-2 rounded-md border border-indigo-200 bg-white/90 px-2.5 py-1.5 text-[11px] text-indigo-900">
                  Agents on other devices should open:{" "}
                  <a
                    href={`http://${serverPrivateIps[0]}:${typeof window !== "undefined" && window.location.port ? window.location.port : "3000"}/login`}
                    className="font-mono font-bold text-indigo-700 underline"
                  >
                    http://{serverPrivateIps[0]}:
                    {typeof window !== "undefined" && window.location.port
                      ? window.location.port
                      : "3000"}
                    /login
                  </a>
                </div>
              )}
              {ipAccountStatus && (
                <div className="mt-2 rounded-md bg-white/90 px-2.5 py-1.5 text-[11px] font-medium text-amber-800">
                  Existing account on this IP:{" "}
                  <strong>{ipAccountStatus.name}</strong> (
                  {ipAccountStatus.approvalStatus})
                </div>
              )}
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Your Full Name *
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  required
                  minLength={2}
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 py-2 pr-3 pl-9 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                  placeholder="Enter your full name"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Create Password (min 6 chars) *
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 py-2 pr-3 pl-9 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                  placeholder="••••••••"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-indigo-600 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-60"
            >
              {loading ? "Submitting..." : "Create Agent Account"}
            </button>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 rounded-xl border border-slate-200 bg-slate-50 p-1">
              <button
                type="button"
                onClick={() => {
                  setResetTab("AGENT");
                  setError(null);
                  setSuccessMsg(null);
                }}
                className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                  resetTab === "AGENT"
                    ? "bg-white text-indigo-700 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Agent (Private IP)
              </button>
              <button
                type="button"
                onClick={() => {
                  setResetTab("ADMIN");
                  setError(null);
                  setSuccessMsg(null);
                }}
                className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                  resetTab === "ADMIN"
                    ? "bg-white text-indigo-700 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Manager (Email SMTP)
              </button>
            </div>

            {resetTab === "AGENT" ? (
              <form onSubmit={handleAgentResetSubmit} className="space-y-4">
                <div className="rounded-xl border border-indigo-100 bg-indigo-50/70 p-3 text-xs">
                  <div className="flex items-center justify-between font-semibold text-indigo-950">
                    <span className="flex items-center gap-1.5">
                      <Globe className="h-3.5 w-3.5 text-indigo-600" />
                      {isPrivateLan ? "Detected Private IP" : "Detected IP"}
                    </span>
                    <span className="rounded-md bg-white px-2 py-0.5 font-mono text-xs font-bold text-indigo-700 shadow-2xs">
                      {detectedIp}
                    </span>
                  </div>
                  <p className="mt-1.5 text-[11px] text-indigo-800/80">
                    Submit a new password from your registered private IP. Your Manager will approve the reset in Settings.
                  </p>
                  {ipAccountStatus ? (
                    <div className="mt-2 rounded-md bg-white/90 px-2.5 py-1.5 text-[11px] font-medium text-slate-800">
                      Account: <strong>{ipAccountStatus.name}</strong> (
                      {ipAccountStatus.approvalStatus})
                    </div>
                  ) : (
                    <div className="mt-2 rounded-md bg-amber-50 px-2.5 py-1.5 text-[11px] font-medium text-amber-800">
                      No agent account found for {detectedIp}.
                    </div>
                  )}
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    New Password (min 6 chars) *
                  </label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={agentResetPassword}
                      onChange={(e) => setAgentResetPassword(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 py-2 pr-3 pl-9 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                      placeholder="••••••••"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-lg bg-indigo-600 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-60"
                >
                  {loading ? "Submitting..." : "Request Password Reset"}
                </button>
              </form>
            ) : !managerOtpSent ? (
              <form onSubmit={handleManagerRequestOtp} className="space-y-4">
                <p className="text-xs text-slate-600">
                  Enter your Manager email address to receive a 6-digit reset verification code via SMTP.
                </p>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Manager Email *
                  </label>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                    <input
                      type="email"
                      required
                      value={managerResetEmail}
                      onChange={(e) => setManagerResetEmail(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 py-2 pr-3 pl-9 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                      placeholder="tech@lifechart.com"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-lg bg-indigo-600 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-60"
                >
                  {loading ? "Sending code..." : "Send Reset Code"}
                </button>
              </form>
            ) : (
              <form onSubmit={handleManagerVerifyOtp} className="space-y-4">
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span>
                    Code sent to <strong>{managerResetEmail}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setManagerOtpSent(false);
                      setManagerOtp("");
                      setError(null);
                      setSuccessMsg(null);
                    }}
                    className="font-semibold text-indigo-600 hover:underline"
                  >
                    Change email
                  </button>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    6-Digit Verification Code *
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    required
                    maxLength={6}
                    pattern="\d{6}"
                    value={managerOtp}
                    onChange={(e) =>
                      setManagerOtp(e.target.value.replace(/\D/g, "").slice(0, 6))
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-center font-mono text-base tracking-[0.3em] text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                    placeholder="000000"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    New Password (min 6 chars) *
                  </label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={managerNewPassword}
                      onChange={(e) => setManagerNewPassword(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 py-2 pr-3 pl-9 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                      placeholder="••••••••"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-lg bg-indigo-600 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-60"
                >
                  {loading ? "Updating..." : "Verify & Reset Password"}
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
