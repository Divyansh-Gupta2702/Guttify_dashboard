"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  CalendarDays,
  Inbox,
  LogOut,
  Mail,
  PackageCheck,
  PhoneCall,
  Settings,
  ShieldCheck,
  UserCheck,
  Users,
} from "lucide-react";

import { USER_ROLE_LABELS, type UserRole } from "@/lib/constants";
import { CallbackReminderWatcher } from "./CallbackReminderWatcher";

export interface ClientUser {
  userId: string;
  role: UserRole;
  email: string | null;
  registeredIp?: string | null;
  name: string;
  isActive?: boolean;
  pausedByManager?: boolean;
}

export function AppShell({
  children,
}: {
  children: (user: ClientUser) => React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<ClientUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/me")
      .then(async (res) => {
        if (!res.ok) {
          router.replace("/login");
          return;
        }
        const data = await res.json();
        if (active) {
          setUser(data.user);
          setLoading(false);
        }
      })
      .catch(() => {
        router.replace("/login");
      });

    return () => {
      active = false;
    };
  }, [router]);

  useEffect(() => {
    if (!user || user.role === "ADMIN") return;

    let cancelled = false;

    const sendHeartbeat = async () => {
      try {
        const res = await fetch("/api/auth/presence", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "online" }),
        });
        if (!res.ok || cancelled) return;
        const json = await res.json();
        setUser((prev) => {
          if (!prev) return prev;
          if (
            prev.isActive === json.isActive &&
            prev.pausedByManager === json.pausedByManager
          ) {
            return prev;
          }
          return {
            ...prev,
            isActive: Boolean(json.isActive),
            pausedByManager: Boolean(json.pausedByManager),
          };
        });
      } catch {
        // Ignore transient network errors; server timeout handles offline state
      }
    };

    const sendOfflineBeacon = () => {
      if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
        navigator.sendBeacon("/api/auth/presence?status=offline");
      } else {
        fetch("/api/auth/presence?status=offline", {
          method: "POST",
          keepalive: true,
        }).catch(() => {});
      }
    };

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        void sendHeartbeat();
      }
    };

    void sendHeartbeat();
    const interval = window.setInterval(sendHeartbeat, 20_000);
    window.addEventListener("focus", handleVisibilityOrFocus);
    window.addEventListener("online", handleVisibilityOrFocus);
    document.addEventListener("visibilitychange", handleVisibilityOrFocus);
    window.addEventListener("pagehide", sendOfflineBeacon);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      window.removeEventListener("focus", handleVisibilityOrFocus);
      window.removeEventListener("online", handleVisibilityOrFocus);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
      window.removeEventListener("pagehide", sendOfflineBeacon);
    };
  }, [user?.userId, user?.role]);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
  }

  if (loading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-6 py-4 shadow-sm">
          <div className="h-4 w-4 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
          <span className="text-sm font-medium text-slate-600">
            Loading Guttify Dashboard...
          </span>
        </div>
      </div>
    );
  }

  const navItems = [
    { href: "/", label: "Dashboard", icon: BarChart3, show: true },
    {
      href: "/leads",
      label:
        user.role === "ADMIN"
          ? "Leads & Scraping"
          : user.role === "TEAM_LEAD"
            ? "Leads"
            : "My Call Queue",
      icon: user.role === "AGENT" ? PhoneCall : Inbox,
      show:
        user.role === "ADMIN" ||
        user.role === "TEAM_LEAD" ||
        user.role === "AGENT",
    },
    {
      href: "/orders",
      label:
        user.role === "AGENT"
          ? "My Orders"
          : user.role === "CONFIRMATION_EXECUTIVE"
            ? "Order Confirmation"
            : user.role === "LOGISTICS_EXECUTIVE"
              ? "Logistics"
              : "Order Dispatch",
      icon: PackageCheck,
      show: true,
    },
    {
      href: "/reports",
      label: "Monthly Reports",
      icon: CalendarDays,
      show: user.role === "ADMIN" || user.role === "TEAM_LEAD",
    },
    {
      href: "/agents",
      label: user.role === "ADMIN" ? "Team" : "Agents",
      icon: Users,
      show: user.role === "ADMIN" || user.role === "TEAM_LEAD",
    },
    {
      href: "/settings",
      label: "Gmail & Team",
      icon: Settings,
      show: user.role === "ADMIN",
    },
  ].filter((item) => item.show);

  return (
    <div className="min-h-screen bg-slate-50 lg:flex">
      <aside className="flex w-full flex-col justify-between border-b border-slate-200 bg-white lg:min-h-screen lg:w-64 lg:border-r lg:border-b-0">
        <div>
          <div className="flex items-center gap-2.5 border-b border-slate-100 px-5 py-4">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-sm">
              <Mail className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-bold tracking-tight text-slate-900">
                Guttify Dashboard
              </div>
              <div className="text-[11px] font-medium text-slate-500">
                Gmail Scraper &amp; Dispatch
              </div>
            </div>
          </div>

          <nav className="flex gap-1 overflow-x-auto p-3 lg:flex-col">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-2.5 whitespace-nowrap rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                    isActive
                      ? "bg-indigo-50 text-indigo-700"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="border-t border-slate-100 p-4">
          <div className="mb-3 flex items-center gap-2.5 rounded-lg bg-slate-50 p-2.5">
            <div
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                user.role === "ADMIN"
                  ? "bg-indigo-100 text-indigo-700"
                  : "bg-emerald-100 text-emerald-700"
              }`}
            >
              {user.role === "ADMIN" ? (
                <ShieldCheck className="h-4 w-4" />
              ) : (
                <UserCheck className="h-4 w-4" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-semibold text-slate-900">
                {user.name}
              </div>
              <div className="text-[11px] font-medium text-slate-500">
                {USER_ROLE_LABELS[user.role] ?? user.role}
              </div>
            </div>
          </div>

          <button
            onClick={handleLogout}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      <main className="flex-1 overflow-x-hidden p-4 sm:p-6 lg:p-8">
        <div className="mx-auto max-w-7xl">
          {user.role === "AGENT" && user.pausedByManager && (
            <div className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-900">
              Your account has been <strong>Paused by a Manager</strong>. Only a Manager can allow you back into the Round-Robin leads pool, but you can still punch orders manually by typing lead details.
            </div>
          )}
          {user.role === "AGENT" && !user.pausedByManager && user.isActive === false && (
            <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900">
              Your account is currently <strong>Paused</strong>. Connecting to the leads pool...
            </div>
          )}
          {children(user)}
        </div>
      </main>
      <CallbackReminderWatcher user={user} />
    </div>
  );
}
