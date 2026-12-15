"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Truck } from "lucide-react";

export const COURIER_PARTNERS = [
  "Shiprocket",
  "DTDC",
  "Speedpost",
  "Delhivery",
] as const;

export type CourierPartner = (typeof COURIER_PARTNERS)[number];

export function CourierLogo({
  name,
  className = "h-5 w-5 shrink-0",
}: {
  name: string;
  className?: string;
}) {
  switch (name) {
    case "Shiprocket":
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          aria-hidden="true"
          fill="none"
        >
          <rect width="24" height="24" rx="6" fill="#6D28D9" />
          <path
            d="M15.8 6.2c-2.6.2-5 1.7-6.5 4l-2.6.6c-.4.1-.7.4-.8.8l-.4 1.7c-.1.4.2.7.6.7l2-.2 1.9 1.9-.2 2c0 .4.3.7.7.6l1.7-.4c.4-.1.7-.4.8-.8l.6-2.6c2.3-1.5 3.8-3.9 4-6.5.1-.9-.7-1.9-1.8-1.8Z"
            fill="#FFFFFF"
          />
          <circle cx="13.8" cy="10.2" r="1.3" fill="#6D28D9" />
        </svg>
      );
    case "DTDC":
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          aria-hidden="true"
          fill="none"
        >
          <rect width="24" height="24" rx="6" fill="#0F2D6B" />
          <path d="M5 14.5h14l-1.5 2.5H3.5L5 14.5Z" fill="#E11D48" />
          <text
            x="12"
            y="12.2"
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize="6.6"
            fontWeight="800"
            fontFamily="system-ui, sans-serif"
            letterSpacing="0.4"
          >
            DTDC
          </text>
        </svg>
      );
    case "Speedpost":
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          aria-hidden="true"
          fill="none"
        >
          <rect width="24" height="24" rx="6" fill="#DC2626" />
          <path d="M4.5 9.5h11l-1.4 2H4.5v-2Z" fill="#FACC15" />
          <path d="M6.5 12.8h12l-1.4 2H6.5v-2Z" fill="#FFFFFF" />
          <path d="M9.5 16h10l-1.2 1.8H9.5V16Z" fill="#FACC15" />
        </svg>
      );
    case "Delhivery":
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          aria-hidden="true"
          fill="none"
        >
          <rect width="24" height="24" rx="6" fill="#111827" />
          <path
            d="M6 7.5h6.2c3 0 5.3 1.9 5.3 4.5s-2.3 4.5-5.3 4.5H6v-9Z"
            fill="#FFFFFF"
          />
          <path
            d="M9.2 10h2.8c1.4 0 2.4.8 2.4 2s-1 2-2.4 2H9.2v-4Z"
            fill="#111827"
          />
          <circle cx="18" cy="7.5" r="2" fill="#E11D48" />
        </svg>
      );
    default:
      return <Truck className={`${className} text-slate-500`} />;
  }
}

export function CourierPartnerSelect({
  value,
  onChange,
}: {
  value: string;
  onChange: (partner: CourierPartner) => void;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function handleOutsideClick(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [open]);

  const selected = COURIER_PARTNERS.includes(value as CourierPartner)
    ? value
    : COURIER_PARTNERS[0];

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition hover:border-slate-300 focus:border-indigo-500"
      >
        <span className="flex items-center gap-2.5 font-medium">
          <CourierLogo name={selected} className="h-5 w-5 shrink-0" />
          <span>{selected}</span>
        </span>
        <ChevronDown
          className={`h-4 w-4 text-slate-400 transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <ul
          role="listbox"
          className="absolute right-0 left-0 z-30 mt-1 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-lg"
        >
          {COURIER_PARTNERS.map((partner) => {
            const isSelected = partner === selected;
            return (
              <li key={partner}>
                <button
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    onChange(partner);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center justify-between px-3 py-2 text-left text-sm transition ${
                    isSelected
                      ? "bg-emerald-50 font-semibold text-emerald-900"
                      : "text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <CourierLogo name={partner} className="h-5 w-5 shrink-0" />
                    <span>{partner}</span>
                  </span>
                  {isSelected && (
                    <Check className="h-4 w-4 text-emerald-600" />
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
