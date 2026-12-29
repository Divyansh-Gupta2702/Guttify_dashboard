"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  XCircle,
} from "lucide-react";
import {
  searchIndianCities,
  searchIndianStates,
} from "@/lib/india-locations";
import { LEAD_SOURCES } from "@/lib/constants";

export interface CatalogProduct {
  id: string;
  title: string;
  handle: string;
  productType: string | null;
  price: number;
}

export interface PlaceOrderPayload {
  items: Array<{
    productId?: string;
    productName: string;
    quantity: number;
    unitPrice: number;
  }>;
  totalAmount: number;
  shippingAddress: string;
  shippingArea?: string;
  shippingCity?: string;
  shippingState?: string;
  shippingPincode?: string;
  paymentMethod?: "COD" | "PREPAID";
  tokenAmount?: number;
  orderSource?: string;
}

interface LineRow {
  key: string;
  productId?: string;
  productName: string;
  quantity: number;
  unitPrice: string;
}

function makeRow(): LineRow {
  return {
    key: Math.random().toString(36).slice(2),
    productName: "",
    quantity: 1,
    unitPrice: "",
  };
}

function buildInitialRows(initialValue?: PlaceOrderPayload): LineRow[] {
  if (!initialValue?.items?.length) return [makeRow()];
  return initialValue.items.map((item) => ({
    key: Math.random().toString(36).slice(2),
    productId: item.productId,
    productName: item.productName,
    quantity: Math.max(1, item.quantity || 1),
    unitPrice: String(item.unitPrice ?? ""),
  }));
}

export function PlaceOrderForm({
  onSubmit,
  submitting,
  submitLabel = "Place Order & Send to Manager",
  initialValue,
  addressOnly = false,
}: {
  onSubmit: (payload: PlaceOrderPayload) => Promise<void>;
  submitting: boolean;
  submitLabel?: string;
  initialValue?: PlaceOrderPayload;
  addressOnly?: boolean;
}) {
  const [catalog, setCatalog] = useState<CatalogProduct[]>([]);
  const [syncingCatalog, setSyncingCatalog] = useState(false);
  const [rows, setRows] = useState<LineRow[]>(() =>
    buildInitialRows(initialValue)
  );
  const [activeRowKey, setActiveRowKey] = useState<string | null>(null);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [shippingAddress, setShippingAddress] = useState(
    initialValue?.shippingAddress ?? ""
  );
  const [shippingArea, setShippingArea] = useState(
    initialValue?.shippingArea ?? ""
  );
  const [areaOptions, setAreaOptions] = useState<string[]>([]);
  const [customAreaMode, setCustomAreaMode] = useState(false);
  const [shippingCity, setShippingCity] = useState(
    initialValue?.shippingCity ?? ""
  );
  const [shippingState, setShippingState] = useState(
    initialValue?.shippingState ?? ""
  );
  const [cityFocused, setCityFocused] = useState(false);
  const [cityHighlightIdx, setCityHighlightIdx] = useState(0);
  const [stateFocused, setStateFocused] = useState(false);
  const [stateHighlightIdx, setStateHighlightIdx] = useState(0);
  const [shippingPincode, setShippingPincode] = useState(
    initialValue?.shippingPincode ??
      initialValue?.shippingAddress?.match(/\b[1-9][0-9]{5}\b/)?.[0] ??
      ""
  );
  const [paymentMethod, setPaymentMethod] = useState<"COD" | "PREPAID">(
    initialValue?.paymentMethod === "PREPAID" ? "PREPAID" : "COD"
  );
  const [tokenAmount, setTokenAmount] = useState<string>(
    initialValue?.tokenAmount && initialValue.tokenAmount > 0
      ? String(initialValue.tokenAmount)
      : ""
  );
  const [orderSource, setOrderSource] = useState<string>(
    initialValue?.orderSource || "Incoming"
  );
  const [pinStatus, setPinStatus] = useState<{
    checking: boolean;
    valid?: boolean;
    configured?: boolean;
    message?: string;
  }>({ checking: false });
  const [manualTotal, setManualTotal] = useState<string | null>(() => {
    if (!initialValue) return null;
    const itemSum = initialValue.items.reduce(
      (s, i) => s + (i.unitPrice || 0) * Math.max(1, i.quantity || 1),
      0
    );
    return initialValue.totalAmount !== itemSum
      ? String(initialValue.totalAmount)
      : null;
  });
  const [formError, setFormError] = useState<string | null>(null);
  const pinReqSeqRef = useRef(0);

  useEffect(() => {
    if (addressOnly) return;
    let cancelled = false;
    async function loadCatalog() {
      try {
        const res = await fetch("/api/products");
        if (!res.ok) return;
        const json = await res.json();
        const products: CatalogProduct[] = json.products ?? [];
        if (!cancelled) setCatalog(products);
      } catch {
        // The product form remains usable with the locally stored catalog.
      }
    }
    void loadCatalog();
    return () => {
      cancelled = true;
    };
  }, [addressOnly]);

  async function handleRefreshCatalog() {
    setSyncingCatalog(true);
    setFormError(null);
    try {
      const syncRes = await fetch("/api/products/sync", { method: "POST" });
      if (!syncRes.ok) {
        const errJson = await syncRes.json().catch(() => ({}));
        setFormError(errJson.error || "Could not refresh product catalog.");
      } else {
        const result = await syncRes.json().catch(() => ({}));
        if (result.errors?.length) setFormError(result.errors.join(" "));
      }
      const res = await fetch("/api/products");
      if (res.ok) {
        const json = await res.json();
        setCatalog(json.products ?? []);
      }
    } finally {
      setSyncingCatalog(false);
    }
  }

  const calculatedSubtotal = useMemo(() => {
    return rows.reduce((sum, row) => {
      const price = Number(row.unitPrice) || 0;
      const qty = Math.max(1, Number(row.quantity) || 1);
      return sum + price * qty;
    }, 0);
  }, [rows]);

  const effectiveTotal =
    manualTotal !== null ? manualTotal : String(calculatedSubtotal || "");

  function getSuggestions(query: string): CatalogProduct[] {
    const q = query.trim().toLowerCase();
    if (!q) return catalog;
    const terms = q.split(/\s+/).filter(Boolean);
    return catalog
      .filter((p) => {
        const hay = `${p.title} ${p.handle} ${p.productType ?? ""}`.toLowerCase();
        return terms.every((t) => hay.includes(t));
      });
  }

  function updateRow(key: string, patch: Partial<LineRow>) {
    setRows((prev) =>
      prev.map((r) => (r.key === key ? { ...r, ...patch } : r))
    );
    setManualTotal(null);
  }

  function selectSuggestion(rowKey: string, product: CatalogProduct) {
    updateRow(rowKey, {
      productId: product.id,
      productName: product.title,
    });
    setActiveRowKey(null);
    setHighlightIdx(0);
  }

  function addRow() {
    const next = makeRow();
    setRows((prev) => [...prev, next]);
    setActiveRowKey(next.key);
    setHighlightIdx(0);
  }

  function removeRow(key: string) {
    setRows((prev) => prev.filter((r) => r.key !== key));
    setManualTotal(null);
  }

  async function verifyPincode(pin: string) {
    const clean = pin.trim();
    const seq = ++pinReqSeqRef.current;
    if (!/^[1-9][0-9]{5}$/.test(clean)) {
      setPinStatus({
        checking: false,
        valid: false,
        configured: true,
        message: "Enter a 6-digit Indian pincode.",
      });
      return;
    }

    setPinStatus({ checking: true });
    try {
      const res = await fetch(
        `/api/shiprocket/validate-pincode?pincode=${encodeURIComponent(clean)}`
      );
      const data = await res.json();
      if (seq !== pinReqSeqRef.current) return;
      setPinStatus({
        checking: false,
        valid: Boolean(data.valid),
        configured: Boolean(data.configured),
        message: data.message,
      });
      const areas: string[] = Array.isArray(data.areas)
        ? data.areas.filter((a: unknown): a is string => typeof a === "string" && a.trim().length > 0)
        : data.area
          ? [data.area]
          : [];
      setAreaOptions(areas);
      if (areas.length > 0) {
        setCustomAreaMode(false);
        setShippingArea((prev) => (prev.trim() ? prev : areas[0]));
      }
      if (data.valid) {
        if (data.city) {
          setShippingCity(data.city);
        }
        if (data.state) {
          setShippingState(data.state);
        }
      }
    } catch {
      if (seq !== pinReqSeqRef.current) return;
      setPinStatus({
        checking: false,
        valid: false,
        configured: true,
        message: "Could not verify pincode right now.",
      });
    }
  }

  async function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    const cleanedItems = addressOnly
      ? initialValue?.items ?? []
      : rows
          .filter((r) => r.productName.trim().length > 0)
          .map((r) => ({
            productId: r.productId,
            productName: r.productName.trim(),
            quantity: Math.max(1, Number(r.quantity) || 1),
            unitPrice: Math.max(0, Number(r.unitPrice) || 0),
          }));

    if (!addressOnly && cleanedItems.length === 0) {
      setFormError("Please enter or select at least one product.");
      return;
    }

    const total = addressOnly
      ? initialValue?.totalAmount ?? 0
      : Number(effectiveTotal);
    if (!addressOnly && (!Number.isFinite(total) || total <= 0)) {
      setFormError("Total amount must be greater than ₹0.");
      return;
    }

    const parsedToken =
      paymentMethod === "PREPAID"
        ? 0
        : tokenAmount.trim()
          ? Math.max(0, Number(tokenAmount) || 0)
          : 0;
    if (!addressOnly && parsedToken > total) {
      setFormError("Token money cannot exceed the final order amount.");
      return;
    }

    const cleanPin = shippingPincode.trim();
    if (!/^[1-9][0-9]{5}$/.test(cleanPin)) {
      setFormError("Please enter a valid 6-digit delivery pincode.");
      return;
    }

    if (pinStatus.checking) {
      setFormError("Please wait for delivery pincode verification to finish.");
      return;
    }

    if (pinStatus.configured && pinStatus.valid === false) {
      setFormError(
        pinStatus.message || "Delivery pincode could not be validated in Shiprocket."
      );
      return;
    }

    if (shippingCity.trim().length < 2) {
      setFormError("Please enter or select a delivery city.");
      return;
    }

    if (shippingState.trim().length < 2) {
      setFormError("Please enter or select a delivery state.");
      return;
    }

    if (shippingAddress.trim().length < 2) {
      setFormError("Please enter a shipping address.");
      return;
    }

    await onSubmit({
      items: cleanedItems,
      totalAmount: total,
      shippingAddress: shippingAddress.trim(),
      shippingArea: shippingArea.trim(),
      shippingCity: shippingCity.trim(),
      shippingState: shippingState.trim(),
      shippingPincode: cleanPin,
      paymentMethod,
      tokenAmount: parsedToken,
      ...(addressOnly ? {} : { orderSource }),
    });
  }

  return (
    <form onSubmit={handleFormSubmit} className="space-y-3">
      {!addressOnly && (
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold tracking-wide text-indigo-950 uppercase">
            Order Products
          </span>
          <button
            type="button"
            onClick={handleRefreshCatalog}
            disabled={syncingCatalog}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 hover:underline disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3 w-3 ${syncingCatalog ? "animate-spin" : ""}`}
            />
            Sync Catalog ({catalog.length})
          </button>
        </div>
      )}

      {formError && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
          {formError}
        </div>
      )}

      {!addressOnly && (
        <>

      <div className="space-y-2.5">
        {rows.map((row, idx) => {
          const suggestions = getSuggestions(row.productName);
          const showDropdown =
            activeRowKey === row.key && suggestions.length > 0;

          return (
            <div
              key={row.key}
              className="rounded-xl border border-indigo-200/80 bg-white p-3 shadow-2xs"
            >
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-500">
                  Product #{idx + 1}
                </span>
                {rows.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removeRow(row.key)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-600 hover:text-rose-700"
                  >
                    <Trash2 className="h-3 w-3" /> Remove
                  </button>
                )}
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  required
                  value={row.productName}
                  onFocus={() => {
                    setActiveRowKey(row.key);
                    setHighlightIdx(0);
                  }}
                  onBlur={() => {
                    // Small delay so mousedown on suggestion runs first
                    setTimeout(() => {
                      setActiveRowKey((cur) => (cur === row.key ? null : cur));
                    }, 150);
                  }}
                  onChange={(e) => {
                    updateRow(row.key, {
                      productId: undefined,
                      productName: e.target.value,
                    });
                    setActiveRowKey(row.key);
                    setHighlightIdx(0);
                  }}
                  onKeyDown={(e) => {
                    if (!showDropdown) return;
                    if (e.key === "ArrowDown") {
                      e.preventDefault();
                      setHighlightIdx((i) => (i + 1) % suggestions.length);
                    } else if (e.key === "ArrowUp") {
                      e.preventDefault();
                      setHighlightIdx(
                        (i) => (i - 1 + suggestions.length) % suggestions.length
                      );
                    } else if (e.key === "Enter" && suggestions[highlightIdx]) {
                      e.preventDefault();
                      selectSuggestion(row.key, suggestions[highlightIdx]);
                    }
                  }}
                  placeholder="Type product code or name (e.g. SC, GG, CM, Stomach Care)..."
                  className="w-full rounded-lg border border-slate-200 py-2 pr-3 pl-8 text-xs font-medium text-slate-900 outline-none focus:border-indigo-500"
                />

                {showDropdown && (
                  <div className="absolute right-0 left-0 z-30 mt-1 max-h-52 overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
                    {suggestions.map((product, sIdx) => (
                      <button
                        key={product.id}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          selectSuggestion(row.key, product);
                        }}
                        className={`flex w-full items-start justify-between gap-2 px-3 py-2 text-left text-xs transition ${
                          sIdx === highlightIdx
                            ? "bg-indigo-50 text-indigo-950"
                            : "text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold text-slate-900">
                            {product.title}
                          </div>
                          {product.productType && (
                            <div className="text-[10px] text-slate-400">
                              {product.productType}
                            </div>
                          )}
                        </div>
                        <span className="shrink-0 text-[10px] font-semibold text-indigo-600">
                          Custom Price
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="mt-2 grid grid-cols-3 gap-2">
                <div>
                  <label className="mb-0.5 block text-[10px] font-semibold text-slate-500 uppercase">
                    Qty
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={row.quantity}
                    onChange={(e) =>
                      updateRow(row.key, {
                        quantity: Math.max(1, Number(e.target.value) || 1),
                      })
                    }
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="mb-0.5 block text-[10px] font-semibold text-slate-500 uppercase">
                    Custom Price (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    required
                    value={row.unitPrice}
                    onChange={(e) =>
                      updateRow(row.key, { unitPrice: e.target.value })
                    }
                    placeholder="Enter price"
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="mb-0.5 block text-[10px] font-semibold text-slate-500 uppercase">
                    Line Total
                  </label>
                  <div className="rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-800">
                    ₹
                    {(
                      (Number(row.unitPrice) || 0) *
                      Math.max(1, Number(row.quantity) || 1)
                    ).toLocaleString("en-IN")}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <button
        type="button"
        onClick={addRow}
        className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-indigo-300 bg-white py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-50"
      >
        <Plus className="h-3.5 w-3.5" /> Add Another Product
      </button>

      <div>
        <div className="mb-1 flex items-center justify-between">
          <label className="text-xs font-semibold text-slate-700">
            Final Order Amount (₹) *
          </label>
          <span className="text-[11px] text-slate-500">
            Subtotal: ₹{calculatedSubtotal.toLocaleString("en-IN")}
          </span>
        </div>
        <input
          type="number"
          min={1}
          step="0.01"
          required
          value={effectiveTotal}
          onChange={(e) => setManualTotal(e.target.value)}
          placeholder="Total Order Amount"
          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-900 outline-none focus:border-indigo-500"
        />
      </div>

      <div>
        <label className="mb-1 block text-xs font-semibold text-slate-700">
          Order Source *
        </label>
        <select
          value={orderSource}
          onChange={(e) => setOrderSource(e.target.value)}
          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 outline-none focus:border-indigo-500"
        >
          {LEAD_SOURCES.map((src) => (
            <option key={src} value={src}>
              {src}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className="mb-1 block text-xs font-semibold text-slate-700">
          Payment Method *
        </label>
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              { value: "COD", label: "COD (Cash on Delivery)" },
              { value: "PREPAID", label: "Prepaid (Online Paid)" },
            ] as const
          ).map((opt) => {
            const active = paymentMethod === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  setPaymentMethod(opt.value);
                  if (opt.value === "PREPAID") {
                    setTokenAmount("");
                  }
                }}
                className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                  active
                    ? "border-indigo-600 bg-indigo-50 text-indigo-800"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>
      {paymentMethod === "COD" && (
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            Token Money / Advance Paid (₹) (optional)
          </label>
          <input
            type="number"
            min={0}
            step="0.01"
            value={tokenAmount}
            onChange={(e) => setTokenAmount(e.target.value)}
            placeholder="0 (if no advance paid)"
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500"
          />
          {Number(tokenAmount) > 0 && Number(effectiveTotal) > 0 && (
            <div className="mt-1 text-[11px] font-medium text-indigo-700">
              Prepaid (Token): ₹
              {Math.min(
                Number(effectiveTotal),
                Math.max(0, Number(tokenAmount) || 0)
              ).toLocaleString("en-IN")}{" "}
              • Remaining COD: ₹
              {Math.max(
                0,
                Number(effectiveTotal) - (Number(tokenAmount) || 0)
              ).toLocaleString("en-IN")}
            </div>
          )}
        </div>
      )}
        </>
      )}

      <div>
        <label className="mb-1 block text-xs font-semibold text-slate-700">
          Delivery Pincode (Shiprocket Validation) *
        </label>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <MapPin className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              required
              value={shippingPincode}
              onChange={(e) => {
                const digits = e.target.value.replace(/\D/g, "").slice(0, 6);
                if (digits !== shippingPincode) {
                  setShippingArea("");
                  setAreaOptions([]);
                  setCustomAreaMode(false);
                  setShippingCity("");
                  setShippingState("");
                }
                setShippingPincode(digits);
                if (digits.length === 6) {
                  verifyPincode(digits);
                } else {
                  pinReqSeqRef.current += 1;
                  setPinStatus({ checking: false });
                }
              }}
              placeholder="6-digit pincode (e.g. 400050)"
              className="w-full rounded-lg border border-slate-200 bg-white py-2 pr-3 pl-8 text-sm outline-none focus:border-indigo-500"
            />
          </div>
          <button
            type="button"
            onClick={() => verifyPincode(shippingPincode)}
            disabled={pinStatus.checking || shippingPincode.length !== 6}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {pinStatus.checking ? "Checking..." : "Verify"}
          </button>
        </div>
        {pinStatus.message && (
          <div
            className={`mt-1.5 flex items-center gap-1.5 text-[11px] font-medium ${
              pinStatus.valid
                ? "text-emerald-700"
                : pinStatus.configured === false
                ? "text-amber-700"
                : "text-rose-700"
            }`}
          >
            {pinStatus.valid ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <XCircle className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{pinStatus.message}</span>
          </div>
        )}
      </div>

      <div>
        <div className="mb-1 flex items-center justify-between">
          <label className="block text-xs font-semibold text-slate-700">
            Area / Locality
          </label>
          {areaOptions.length > 0 && customAreaMode && (
            <button
              type="button"
              onClick={() => {
                setCustomAreaMode(false);
                setShippingArea((prev) =>
                  areaOptions.includes(prev) ? prev : areaOptions[0]
                );
              }}
              className="text-[11px] font-semibold text-indigo-600 hover:underline"
            >
              Choose from {areaOptions.length} area{areaOptions.length === 1 ? "" : "s"}
            </button>
          )}
        </div>
        {areaOptions.length > 0 && !customAreaMode ? (
          <select
            value={
              shippingArea && !areaOptions.includes(shippingArea)
                ? shippingArea
                : shippingArea || areaOptions[0]
            }
            onChange={(e) => {
              if (e.target.value === "__CUSTOM__") {
                setCustomAreaMode(true);
                setShippingArea("");
              } else {
                setShippingArea(e.target.value);
              }
            }}
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500"
          >
            {shippingArea && !areaOptions.includes(shippingArea) && (
              <option value={shippingArea}>{shippingArea}</option>
            )}
            {areaOptions.map((area) => (
              <option key={area} value={area}>
                {area}
              </option>
            ))}
            <option value="__CUSTOM__">Other (type manually)...</option>
          </select>
        ) : (
          <input
            type="text"
            value={shippingArea}
            onChange={(e) => setShippingArea(e.target.value)}
            placeholder="Auto-filled from pincode; edit if needed"
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500"
          />
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="relative">
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            City *
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              required
              value={shippingCity}
              onFocus={() => {
                setCityFocused(true);
                setCityHighlightIdx(0);
              }}
              onBlur={() => {
                setTimeout(() => setCityFocused(false), 150);
              }}
              onChange={(e) => {
                setShippingCity(e.target.value);
                setCityFocused(true);
                setCityHighlightIdx(0);
              }}
              onKeyDown={(e) => {
                const matches = searchIndianCities(shippingCity, 8);
                if (!cityFocused || matches.length === 0) return;
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setCityHighlightIdx((i) => (i + 1) % matches.length);
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setCityHighlightIdx(
                    (i) => (i - 1 + matches.length) % matches.length
                  );
                } else if (e.key === "Enter" && matches[cityHighlightIdx]) {
                  e.preventDefault();
                  const picked = matches[cityHighlightIdx];
                  setShippingCity(picked.city);
                  setShippingState(picked.state);
                  setCityFocused(false);
                }
              }}
              placeholder="Search city (e.g. Mumbai, Pune...)"
              className="w-full rounded-lg border border-slate-200 bg-white py-2 pr-3 pl-8 text-sm outline-none focus:border-indigo-500"
            />
          </div>
          {cityFocused && (() => {
            const matches = searchIndianCities(shippingCity, 8);
            if (matches.length === 0) return null;
            return (
              <div className="absolute right-0 left-0 z-30 mt-1 max-h-48 overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
                {matches.map((entry, idx) => (
                  <button
                    key={`${entry.city}-${entry.state}`}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setShippingCity(entry.city);
                      setShippingState(entry.state);
                      setCityFocused(false);
                    }}
                    className={`flex w-full items-center justify-between px-3 py-2 text-left text-xs ${
                      idx === cityHighlightIdx
                        ? "bg-indigo-50 text-indigo-950"
                        : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <span className="font-semibold text-slate-900">
                      {entry.city}
                    </span>
                    <span className="text-[11px] text-slate-500">
                      {entry.state}
                    </span>
                  </button>
                ))}
              </div>
            );
          })()}
        </div>

        <div className="relative">
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            State *
          </label>
          <input
            type="text"
            required
            value={shippingState}
            onFocus={() => {
              setStateFocused(true);
              setStateHighlightIdx(0);
            }}
            onBlur={() => {
              setTimeout(() => setStateFocused(false), 150);
            }}
            onChange={(e) => {
              setShippingState(e.target.value);
              setStateFocused(true);
              setStateHighlightIdx(0);
            }}
            onKeyDown={(e) => {
              const matches = searchIndianStates(shippingState, 8);
              if (!stateFocused || matches.length === 0) return;
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setStateHighlightIdx((i) => (i + 1) % matches.length);
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setStateHighlightIdx(
                  (i) => (i - 1 + matches.length) % matches.length
                );
              } else if (e.key === "Enter" && matches[stateHighlightIdx]) {
                e.preventDefault();
                setShippingState(matches[stateHighlightIdx]);
                setStateFocused(false);
              }
            }}
            placeholder="State (auto-fills with city)"
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500"
          />
          {stateFocused && (() => {
            const matches = searchIndianStates(shippingState, 8);
            if (matches.length === 0) return null;
            return (
              <div className="absolute right-0 left-0 z-30 mt-1 max-h-48 overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
                {matches.map((st, idx) => (
                  <button
                    key={st}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setShippingState(st);
                      setStateFocused(false);
                    }}
                    className={`block w-full px-3 py-2 text-left text-xs ${
                      idx === stateHighlightIdx
                        ? "bg-indigo-50 font-semibold text-indigo-950"
                        : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            );
          })()}
        </div>
      </div>

      <div>
        <label className="mb-1 block text-xs font-semibold text-slate-700">
          Shipping Address *
        </label>
        <textarea
          rows={2}
          required
          value={shippingAddress}
          onChange={(e) => setShippingAddress(e.target.value)}
          placeholder="House / Street / Landmark"
          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500"
        />
      </div>

      <button
        type="submit"
        disabled={submitting}
        className="w-full rounded-lg bg-indigo-600 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-50"
      >
        {submitting
          ? addressOnly
            ? "Saving Address..."
            : "Placing Order..."
          : submitLabel}
      </button>
    </form>
  );
}
