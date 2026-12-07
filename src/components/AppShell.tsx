"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Inbox,
  LogOut,
  Mail,
  PackageCheck,
  PhoneCall,
  Settings,
  ShieldCheck,
  UserCheck,
} from "lucide-react";

export interface ClientUser {
  userId: string;
  role: "MANAGER" | "AGENT";
  email: string | null;
  registeredIp?: string | null;
  name: string;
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
            Loading MetaLeads CRM...
          </span>
        </div>
      </div>
    );
  }

  const navItems = [
    { href: "/", label: "Dashboard", icon: BarChart3, show: true },
    {
      href: "/leads",
      label: user.role === "MANAGER" ? "Leads & Scraping" : "My Call Queue",
      icon: user.role === "MANAGER" ? Inbox : PhoneCall,
      show: true,
    },
    {
      href: "/orders",
      label: user.role === "MANAGER" ? "Order Dispatch" : "My Orders",
      icon: PackageCheck,
      show: true,
    },
    {
      href: "/settings",
      label: "Gmail & Agents",
      icon: Settings,
      show: user.role === "MANAGER",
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
                MetaLeads CRM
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
                user.role === "MANAGER"
                  ? "bg-indigo-100 text-indigo-700"
                  : "bg-emerald-100 text-emerald-700"
              }`}
            >
              {user.role === "MANAGER" ? (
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
                {user.role === "MANAGER" ? "Manager / Admin" : "Calling Agent"}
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
        <div className="mx-auto max-w-7xl">{children(user)}</div>
      </main>
    </div>
  );
}
