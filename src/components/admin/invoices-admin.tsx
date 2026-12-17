"use client";
import { Avatar, HeadLabel, IconDot } from "@/components/ui/contact";
import * as React from "react";
import Link from "next/link";
import { Download, FileText, Loader2, Pencil, Plus, RefreshCcw, Search, Settings, ShoppingBag, X } from "lucide-react";
import { toast } from "sonner";
import { request, postJson } from "@/lib/api";
import { finalizeDoc, isIntraState, type InvoiceDoc } from "@/lib/invoice-core";
import type { InvoiceRow } from "@/lib/repo-invoices";
import { cn, formatPrice } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/drawer";
import { Field, Input, Switch, Textarea } from "@/components/ui/form";
import { AdminPageHeader } from "./shell";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const toInput = (iso: string) => iso.slice(0, 10);
const MAX_BULK = 100;

export function InvoicesAdmin({ initial }: { initial: InvoiceRow[] }) {
  const [rows, setRows] = React.useState(initial);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  React.useEffect(() => setRows(initial), [initial]);
  const [q, setQ] = React.useState("");
  const [picked, setPicked] = React.useState<Set<string>>(new Set());
  const [busy, setBusy] = React.useState("");
  const [editId, setEditId] = React.useState<string | null>(null);

  const list = rows.filter((r) => `${r.number} ${r.orderNumber} ${r.customerName}`.toLowerCase().includes(q.toLowerCase()));
  const allOn = list.length > 0 && list.every((r) => picked.has(r.id));
  const toggle = (id: string) => setPicked((c) => { const n = new Set(c); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const ids = (picked.size ? [...picked] : list.map((r) => r.id)).slice(0, MAX_BULK);

  const generate = async () => {
    setBusy("gen");
    try {
      const r = await postJson<{ made: number; remaining: number }>("/api/admin/invoices/generate-missing", {});
      toast.success(r.made ? `Created ${r.made} invoice${r.made === 1 ? "" : "s"}` : "Nothing missing", { description: r.remaining ? `${r.remaining} more orders still need one. Press the button again.` : "Every confirmed order has an invoice." });
      if (r.made) window.location.reload();
    } catch (e) { toast.error("Could not create the invoices", { description: e instanceof Error ? e.message : "Please try again." }); }
    setBusy("");
  };

  const regenerate = async (id: string) => {
    if (!window.confirm("Rebuild this invoice from the order and the current invoice settings? Edits you made to it by hand will be replaced (the number stays the same, and the change is logged).")) return;
    setBusy(id);
    try {
      const { invoice } = await postJson<{ invoice: InvoiceRow }>(`/api/admin/invoices/${id}/regenerate`, {});
      setRows((cur) => cur.map((r) => (r.id === id ? { ...invoice, doc: undefined } : r)));
      toast.success("Invoice regenerated");
    } catch (e) { toast.error("Could not regenerate", { description: e instanceof Error ? e.message : "Please try again." }); }
    setBusy("");
  };

  return (
    <>
      <AdminPageHeader title="Invoices" description="One invoice per order, saved when the order is confirmed. Download, edit or regenerate; every change is logged."
        action={<div className="flex flex-wrap gap-2"><Button asChild variant="outline"><Link href="/admin/invoice-settings"><Settings className="h-4 w-4" /> Invoice settings</Link></Button><Button variant="outline" onClick={generate} disabled={busy === "gen"}>{busy === "gen" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Create missing</Button></div>} />

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Invoice no., order no. or name" className="pl-10" aria-label="Search invoices" />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="primary" disabled={!ids.length}><a href={`/api/admin/invoices/bulk?ids=${ids.join(",")}&download=1`}><Download className="h-4 w-4" /> Download {picked.size ? `${Math.min(picked.size, MAX_BULK)} selected` : `shown (${Math.min(list.length, MAX_BULK)})`} as one PDF</a></Button>
          {picked.size > 0 && <Button variant="ghost" onClick={() => setPicked(new Set())}>Clear selection</Button>}
        </div>
      </div>
      {list.length > MAX_BULK && !picked.size && <p className="mb-3 text-xs">Bulk download takes {MAX_BULK} invoices at a time. Tick the ones you want, or search to narrow the list.</p>}

      {list.length === 0 ? (
        <div className="rounded-sm border border-dashed border-line bg-card px-6 py-14 text-center">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-sm bg-primary-faint text-primary"><FileText className="h-7 w-7" /></span>
          <h2 className="mt-4 text-lg">{rows.length === 0 ? "No invoices yet" : "No invoices match"}</h2>
          <p className="mt-1 text-sm">{rows.length === 0 ? "New orders get an invoice automatically. For older orders, press “Create missing”." : "Try a different search."}</p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-sm border border-line bg-card shadow-card">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-surface text-left text-xs font-semibold text-body">
              <tr><th className="w-10 px-4 py-3"><input type="checkbox" aria-label="Select all shown" checked={allOn} onChange={() => setPicked(allOn ? new Set() : new Set(list.slice(0, MAX_BULK).map((r) => r.id)))} className="h-4 w-4 accent-primary" /></th><th className="px-4 py-3"><HeadLabel>Invoice</HeadLabel></th><th className="px-4 py-3"><HeadLabel>Order</HeadLabel></th><th className="px-4 py-3"><HeadLabel>Customer</HeadLabel></th><th className="px-4 py-3"><HeadLabel>Date</HeadLabel></th><th className="px-4 py-3 text-right"><HeadLabel>Total</HeadLabel></th><th className="px-4 py-3 text-right"><HeadLabel>Actions</HeadLabel></th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {list.map((r) => (
                <tr key={r.id} className={cn(r.voided && "opacity-60")}>
                  <td className="px-4 py-3"><input type="checkbox" aria-label={`Select ${r.number}`} checked={picked.has(r.id)} onChange={() => toggle(r.id)} className="h-4 w-4 accent-primary" /></td>
                  <td className="px-4 py-3"><p className="flex items-center gap-1.5 font-semibold text-ink"><IconDot Icon={FileText} />{r.number}</p><p className="text-xs">{r.gst ? "Tax invoice" : "Invoice"}{r.version > 1 ? ` · v${r.version}` : ""}{r.voided ? " · cancelled" : ""}</p></td>
                  <td className="px-4 py-3"><span className="inline-flex items-center gap-1.5"><IconDot Icon={ShoppingBag} />{r.orderNumber}</span></td>
                  <td className="px-4 py-3"><span className="flex items-center gap-2"><Avatar name={r.customerName} className="h-8 w-8" />{r.customerName}</span></td>
                  <td className="whitespace-nowrap px-4 py-3">{day(r.issuedAt)}</td>
                  <td className="px-4 py-3 text-right font-semibold text-ink">{formatPrice(r.total)}</td>
                  <td className="px-4 py-3"><div className="flex justify-end gap-1.5">
                    <Button asChild size="sm" variant="outline"><a href={`/api/admin/invoices/${r.id}/pdf`} target="_blank" rel="noopener noreferrer"><FileText className="h-4 w-4" /> PDF</a></Button>
                    <Button size="sm" variant="outline" onClick={() => setEditId(r.id)}><Pencil className="h-4 w-4" /> Edit</Button>
                    <Button size="sm" variant="ghost" aria-label={`Regenerate ${r.number}`} title="Regenerate from the order" disabled={busy === r.id} onClick={() => regenerate(r.id)}>{busy === r.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCcw className="h-4 w-4" />}</Button>
                  </div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <EditDialog id={editId} onClose={() => setEditId(null)} onSaved={(inv) => setRows((cur) => cur.map((r) => (r.id === inv.id ? { ...inv, doc: undefined } : r)))} />
    </>
  );
}

function EditDialog({ id, onClose, onSaved }: { id: string | null; onClose: () => void; onSaved: (i: InvoiceRow) => void }) {
  const [inv, setInv] = React.useState<InvoiceRow | null>(null);
  const [doc, setDoc] = React.useState<InvoiceDoc | null>(null);
  const [reason, setReason] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!id) { setInv(null); setDoc(null); setReason(""); return; } // eslint-disable-line react-hooks/set-state-in-effect
    let live = true;
    setLoading(true);
    request<{ invoice: InvoiceRow }>(`/api/admin/invoices/${id}`).then((r) => { if (live) { setInv(r.invoice); setDoc(r.invoice.doc ?? null); } }).catch((e) => { toast.error("Could not open the invoice", { description: e instanceof Error ? e.message : "" }); onClose(); }).finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const live = doc ? finalizeDoc({ ...doc, intraState: !doc.gst || isIntraState(doc.seller.state, doc.buyer.address.state) }) : null;
  const upd = (p: Partial<InvoiceDoc>) => setDoc((d) => (d ? { ...d, ...p } : d));
  const updBuyer = (p: Partial<InvoiceDoc["buyer"]>) => setDoc((d) => (d ? { ...d, buyer: { ...d.buyer, ...p } } : d));
  const updAddr = (p: Partial<InvoiceDoc["buyer"]["address"]>) => setDoc((d) => (d ? { ...d, buyer: { ...d.buyer, address: { ...d.buyer.address, ...p } } } : d));
  const updSeller = (p: Partial<InvoiceDoc["seller"]>) => setDoc((d) => (d ? { ...d, seller: { ...d.seller, ...p } } : d));
  const updLine = (i: number, p: Partial<InvoiceDoc["lines"][number]>) => setDoc((d) => (d ? { ...d, lines: d.lines.map((l, j) => (j === i ? { ...l, ...p } : l)) } : d));
  const n = (v: string) => (v === "" ? 0 : Number(v));

  const save = async () => {
    if (!doc || !inv) return;
    if (reason.trim().length < 3) { toast.error("Write a short reason for the change"); return; }
    setSaving(true);
    try {
      const body = {
        reason, date: doc.date, buyer: doc.buyer, seller: { ...doc.seller }, notes: doc.notes ?? "", hidePrices: doc.hidePrices, footerText: doc.footerText, terms: doc.terms,
        lines: doc.lines.map((l) => ({ kind: l.kind, desc: l.desc, sub: l.sub ?? "", stitch: l.stitch ?? "", hsn: l.hsn ?? "", qty: l.qty, rate: l.rate, discount: l.discount, gstRate: l.gstRate })),
      };
      const r = await postJson<{ invoice: InvoiceRow; changed: boolean }>(`/api/admin/invoices/${inv.id}`, body, "PATCH");
      onSaved(r.invoice);
      toast.success(r.changed ? "Invoice updated" : "No changes to save", { description: r.changed ? "The change was written on the invoice and in the Activity log." : undefined });
      onClose();
    } catch (e) { toast.error("Could not save", { description: e instanceof Error ? e.message : "Please check the values." }); }
    setSaving(false);
  };

  return (
    <Dialog open={!!id} onClose={onClose} wide title={inv ? `Edit ${inv.number}` : "Edit invoice"}>
      {loading || !doc || !live ? <p className="flex items-center justify-center gap-2 py-10 text-sm"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</p> : (
        <div className="space-y-6">
          <p className="rounded-sm bg-amber-50 px-3 py-2 text-xs text-amber-700">The invoice number stays the same. Changes are saved on this invoice only (the order is not changed) and written to the Activity log with your reason.</p>

          <section className="grid gap-3 sm:grid-cols-2">
            <Field label="Invoice date"><Input type="date" value={toInput(doc.date)} onChange={(e) => e.target.value && upd({ date: new Date(`${e.target.value}T12:00:00+05:30`).toISOString() })} /></Field>
            <div className="flex items-end"><label className="flex min-h-11 items-center gap-3 text-sm"><Switch checked={doc.hidePrices} onChange={(v) => upd({ hidePrices: v })} label="Hide prices (gift invoice)" /> Hide prices (gift invoice)</label></div>
          </section>

          <section>
            <p className="mb-2 text-xs font-semibold">Billed to / delivery address</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Customer name"><Input value={doc.buyer.name} onChange={(e) => updBuyer({ name: e.target.value })} /></Field>
              <Field label="Customer phone"><Input value={doc.buyer.phone} onChange={(e) => updBuyer({ phone: e.target.value })} /></Field>
              <Field label="Receiver name"><Input value={doc.buyer.address.name} onChange={(e) => updAddr({ name: e.target.value })} /></Field>
              <Field label="Receiver phone"><Input value={doc.buyer.address.phone} onChange={(e) => updAddr({ phone: e.target.value })} /></Field>
              <Field label="Address line 1" className="sm:col-span-2"><Input value={doc.buyer.address.line1} onChange={(e) => updAddr({ line1: e.target.value })} /></Field>
              <Field label="Address line 2" className="sm:col-span-2"><Input value={doc.buyer.address.line2 ?? ""} onChange={(e) => updAddr({ line2: e.target.value })} /></Field>
              <Field label="City"><Input value={doc.buyer.address.city} onChange={(e) => updAddr({ city: e.target.value })} /></Field>
              <Field label="State"><Input value={doc.buyer.address.state} onChange={(e) => updAddr({ state: e.target.value })} /></Field>
              <Field label="Pincode"><Input value={doc.buyer.address.pincode} onChange={(e) => updAddr({ pincode: e.target.value })} /></Field>
            </div>
          </section>

          <section>
            <p className="mb-2 text-xs font-semibold">Items and charges</p>
            <div className="space-y-3">
              {doc.lines.map((l, i) => (
                <div key={i} className="rounded-sm border border-line p-3">
                  <div className="flex items-start gap-2">
                    <Input aria-label={`Line ${i + 1} description`} value={l.desc} onChange={(e) => updLine(i, { desc: e.target.value })} />
                    <Button type="button" variant="ghost" size="icon" aria-label={`Remove line ${i + 1}`} disabled={doc.lines.length <= 1} onClick={() => setDoc((d) => (d ? { ...d, lines: d.lines.filter((_, j) => j !== i) } : d))}><X className="h-4 w-4" /></Button>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-5">
                    <Field label="Qty"><Input inputMode="decimal" value={l.qty} onChange={(e) => updLine(i, { qty: n(e.target.value) })} /></Field>
                    <Field label="Rate (₹)"><Input inputMode="decimal" value={l.rate} onChange={(e) => updLine(i, { rate: n(e.target.value) })} /></Field>
                    <Field label="Discount (₹)"><Input inputMode="decimal" value={l.discount} onChange={(e) => updLine(i, { discount: n(e.target.value) })} /></Field>
                    {doc.gst && <Field label="GST %"><Input inputMode="decimal" value={l.gstRate} onChange={(e) => updLine(i, { gstRate: n(e.target.value) })} /></Field>}
                    {doc.gst && <Field label="HSN"><Input value={l.hsn ?? ""} onChange={(e) => updLine(i, { hsn: e.target.value })} /></Field>}
                  </div>
                  <p className="mt-2 text-right text-xs">Line amount: <strong className="text-ink">{formatPrice(live.lines[i]?.amount ?? 0)}</strong></p>
                </div>
              ))}
              <Button type="button" variant="soft" size="sm" onClick={() => setDoc((d) => (d ? { ...d, lines: [...d.lines, { kind: "charge", desc: "", qty: 1, rate: 0, discount: 0, gstRate: d.gst ? 18 : 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, amount: 0 }] } : d))}><Plus className="h-4 w-4" /> Add line</Button>
            </div>
            <p className="mt-3 text-right text-base font-bold text-ink">Invoice total {formatPrice(live.totals.total)}</p>
          </section>

          <section className="grid gap-3 sm:grid-cols-2">
            <Field label="Seller GSTIN"><Input value={doc.seller.gstin ?? ""} onChange={(e) => updSeller({ gstin: e.target.value.toUpperCase() })} disabled={!doc.gst} /></Field>
            <Field label="Seller state"><Input value={doc.seller.state} onChange={(e) => updSeller({ state: e.target.value })} /></Field>
            <Field label="Note on the invoice" className="sm:col-span-2"><Textarea className="min-h-16" value={doc.notes ?? ""} onChange={(e) => upd({ notes: e.target.value })} /></Field>
          </section>

          {inv && inv.edits.length > 0 && (
            <section>
              <p className="mb-2 text-xs font-semibold">History</p>
              <ul className="space-y-1 rounded-sm bg-surface p-3 text-xs">{[...inv.edits].reverse().map((e, i) => <li key={i}><strong className="text-ink">{day(e.at)}</strong> · {e.by ?? "—"}: {e.summary}</li>)}</ul>
            </section>
          )}

          <section className="space-y-3 border-t border-line pt-4">
            <Field label="Why are you changing this invoice? (required)"><Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Customer asked to correct the name" /></Field>
            <div className="flex gap-2"><Button onClick={save} disabled={saving} className="flex-1 sm:flex-none">{saving ? <><Loader2 className="h-4 w-4 animate-spin" /> Saving…</> : "Save changes"}</Button><Button variant="ghost" onClick={onClose}>Cancel</Button></div>
          </section>
        </div>
      )}
    </Dialog>
  );
}