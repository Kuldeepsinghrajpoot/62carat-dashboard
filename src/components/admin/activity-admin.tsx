"use client";
import * as React from "react";
import { ArrowRight, Loader2, Search } from "lucide-react";
import { request } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { AdminPageHeader } from "./shell";

interface Entry { id: string; at: string; actor: string; action: string; kind: string; label: string; summary: string; changes: { field: string; from: string; to: string }[] }
const KINDS = [["all", "All"], ["product", "Products"], ["order", "Orders"], ["coupon", "Coupons"], ["invoice", "Invoices"], ["customer", "Customers"], ["settings", "Settings"], ["backup", "Backups"]] as const;
const TINT: Record<string, string> = { product: "bg-sky-50 text-sky-700", order: "bg-emerald-50 text-emerald-700", coupon: "bg-amber-50 text-amber-700", invoice: "bg-violet-50 text-violet-700", customer: "bg-pink-50 text-pink-700", settings: "bg-slate-100 text-slate-700", backup: "bg-orange-50 text-orange-700" };
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true });

export function ActivityAdmin() {
  const [kind, setKind] = React.useState<string>("all");
  const [q, setQ] = React.useState("");
  const [items, setItems] = React.useState<Entry[]>([]);
  const [next, setNext] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(true);
  const [error, setError] = React.useState("");
  const seq = React.useRef(0);

  const load = React.useCallback(async (reset: boolean, before?: string | null) => {
    const my = ++seq.current;
    setBusy(true); setError("");
    try {
      const p = new URLSearchParams({ kind, q });
      if (before) p.set("before", before);
      const r = await request<{ items: Entry[]; next: string | null }>(`/api/admin/activity?${p}`);
      if (my !== seq.current) return;
      setItems((cur) => (reset ? r.items : [...cur, ...r.items])); setNext(r.next);
    } catch (e) { if (my === seq.current) setError(e instanceof Error ? e.message : "Could not load the log."); }
    finally { if (my === seq.current) setBusy(false); }
  }, [kind, q]);

  React.useEffect(() => { const t = setTimeout(() => { void load(true); }, q ? 300 : 0); return () => clearTimeout(t); }, [load, q]);

  return (
    <>
      <AdminPageHeader title="Activity log" description="Who changed what, and when: prices, stock, coupons, invoices, addresses and settings." />
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div role="tablist" aria-label="Filter" className="no-scrollbar flex gap-1 overflow-x-auto rounded-sm bg-card p-1 shadow-card ring-1 ring-line">
          {KINDS.map(([k, label]) => (
            <button key={k} role="tab" aria-selected={kind === k} onClick={() => setKind(k)} className={cn("min-h-10 shrink-0 rounded-lg px-3.5 text-sm font-medium transition", kind === k ? "bg-primary text-white" : "text-body hover:bg-surface")}>{label}</button>
          ))}
        </div>
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search product, order, person…" className="pl-10" aria-label="Search the activity log" />
        </div>
      </div>

      {error && <p role="alert" className="mb-3 rounded-sm bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {!busy && items.length === 0 && !error && <p className="rounded-sm border border-line bg-card px-4 py-12 text-center text-sm">Nothing logged yet. Changes you make from now on will show up here.</p>}

      <ul className="space-y-3">
        {items.map((e) => (
          <li key={e.id} className="rounded-sm border border-line bg-card p-4 shadow-card">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className={cn("rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide", TINT[e.kind] ?? TINT.settings)}>{e.kind}</span>
              <span className="text-sm font-semibold text-ink">{e.summary}</span>
              {e.label && <span className="text-sm text-body">· {e.label}</span>}
            </div>
            <p className="mt-1 text-xs">{e.actor} · {when(e.at)}</p>
            {e.changes.length > 0 && (
              <ul className="mt-3 space-y-1 rounded-sm bg-surface p-3 text-xs">
                {e.changes.map((c, i) => (
                  <li key={i} className="flex flex-wrap items-center gap-1.5"><span className="font-semibold text-ink">{c.field}:</span><span className="rounded bg-red-50 px-1.5 py-0.5 text-red-700 line-through decoration-red-300">{c.from}</span><ArrowRight className="h-3 w-3" /><span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-700">{c.to}</span></li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
      {busy && <p className="flex items-center justify-center gap-2 py-6 text-sm"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</p>}
      {!busy && next && <div className="mt-4 flex justify-center"><Button variant="outline" onClick={() => load(false, next)}>Show older</Button></div>}
    </>
  );
}