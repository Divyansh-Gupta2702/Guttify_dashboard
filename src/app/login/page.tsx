"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Globe,
  Lock,
  Mail,
  PhoneCall,
  ShieldCheck,
  User,
  UserPlus,
} from "lucide-react";

const DEMO_ACCOUNTS = [
  {
    label: "Manager / Admin",
    name: "Alex Morgan",
    identifier: "manager@metaleads.local",
    role: "MANAGER",
  },
  {
    label: "Agent 1",
    name: "Riya Kapoor",
    identifier: "riya@metaleads.local",
    role: "AGENT",
  },
  {
    label: "Agent 2",
    name: "Arjun Malhotra",
    identifier: "arjun@metaleads.local",
    role: "AGENT",
  },
  {
    label: "Agent 3",
    name: "Meera Joshi",
    identifier: "meera@metaleads.local",
    role: "AGENT",
  },
];

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"LOGIN" | "REGISTER">("LOGIN");
  const [identifier, setIdentifier] = useState("manager@metaleads.local");
  const [password, setPassword] = useState("Demo@123");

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
    refreshMyIp();
  }, []);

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
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Sign in failed");
        setLoading(false);
        return;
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

  return (
    <div className="flex min-h-screen flex-col justify-center bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 px-4 py-12">
      <div className="mx-auto w-full max-w-md rounded-2xl border border-white/10 bg-white p-8 shadow-2xl">
        <div className="mb-5 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-600 text-white shadow">
            <Mail className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">MetaLeads CRM</h1>
            <p className="text-xs text-slate-500">
              Gmail Lead Scraper &amp; Order Dispatch Service
            </p>
          </div>
        </div>

        {/* Mode Tabs */}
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
                  placeholder="192.168.1.25 or manager@metaleads.local"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Password
              </label>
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

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-indigo-600 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-60"
            >
              {loading ? "Signing in..." : "Sign In"}
            </button>
          </form>
        ) : (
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
        )}

        <div className="mt-6 border-t border-slate-100 pt-5">
          <div className="mb-2.5 text-xs font-semibold tracking-wide text-slate-500 uppercase">
            Quick Demo Accounts (Password: Demo@123)
          </div>
          <div className="grid grid-cols-2 gap-2">
            {DEMO_ACCOUNTS.map((acc) => (
              <button
                key={acc.identifier}
                type="button"
                disabled={loading}
                onClick={() => {
                  setMode("LOGIN");
                  setIdentifier(acc.identifier);
                  setPassword("Demo@123");
                  submitLogin(acc.identifier, "Demo@123");
                }}
                className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-left transition hover:border-indigo-300 hover:bg-indigo-50"
              >
                {acc.role === "MANAGER" ? (
                  <ShieldCheck className="h-4 w-4 shrink-0 text-indigo-600" />
                ) : (
                  <PhoneCall className="h-4 w-4 shrink-0 text-emerald-600" />
                )}
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-slate-800">
                    {acc.name}
                  </div>
                  <div className="truncate text-[10px] text-slate-500">
                    {acc.label}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
