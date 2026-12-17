"use client";
import Image from "next/image";
import * as React from "react";
import { ImagePlus, Loader2, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { postJson, uploadImages } from "@/lib/api";
import { INDIAN_STATES } from "@/lib/validation";
import { formatInvoiceNumber, gstActive, type InvoiceSettings } from "@/lib/invoice-core";
import { localImageUrl } from "@/lib/media-url";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Switch, Textarea } from "@/components/ui/form";
import { AdminPageHeader } from "./shell";

function Card({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-sm border border-line bg-card p-5 shadow-card sm:p-6">
      <h2 className="text-lg">{title}</h2>
      {hint && <p className="mt-1 text-sm">{hint}</p>}
      <div className="mt-5 space-y-4">{children}</div>
    </section>
  );
}

export function InvoiceSettingsAdmin({ initial }: { initial: InvoiceSettings }) {
  const [s, setS] = React.useState<InvoiceSettings>(initial);
  const [busy, setBusy] = React.useState(false);
  const [up, setUp] = React.useState(false);
  const set = <K extends keyof InvoiceSettings>(k: K, v: InvoiceSettings[K]) => setS((c) => ({ ...c, [k]: v }));
  const num = (v: string) => (v === "" ? 0 : Number(v));
  const gst = gstActive(s);

  const save = async () => {
    setBusy(true);
    try {
      const r = await postJson<{ settings: InvoiceSettings }>("/api/admin/invoice-settings", s, "PUT");
      setS(r.settings);
      toast.success("Invoice settings saved", { description: "New invoices use these. Old invoices stay as they are, until you regenerate them." });
    } catch (e) { toast.error("Could not save", { description: e instanceof Error ? e.message : "Please check the values." }); }
    finally { setBusy(false); }
  };

  const pickLogo = async (f: File | undefined) => {
    if (!f) return;
    setUp(true);
    try { const [url] = await uploadImages([f]); set("logo", url); } catch (e) { toast.error("Could not upload the logo", { description: e instanceof Error ? e.message : "Try a smaller image." }); }
    setUp(false);
  };

  return (
    <>
      <AdminPageHeader title="Invoice settings" description="Your business details, GST, invoice numbers and footer. Every order gets an invoice automatically." />
      <div className="space-y-6 pb-24">
        <Card title="Business details" hint="Printed at the top of every invoice.">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Business name"><Input value={s.businessName} onChange={(e) => set("businessName", e.target.value)} /></Field>
            <Field label="State" hint="Decides CGST + SGST (same state) or IGST (other state)."><Select value={s.state} onChange={(e) => set("state", e.target.value)}><option value="">Select state</option>{INDIAN_STATES.map((x) => <option key={x}>{x}</option>)}</Select></Field>
            <Field label="Address (one line per row)" className="sm:col-span-2"><Textarea className="min-h-24" value={s.address} onChange={(e) => set("address", e.target.value)} /></Field>
            <Field label="Phone"><Input value={s.phone} onChange={(e) => set("phone", e.target.value)} /></Field>
            <Field label="Email"><Input value={s.email} onChange={(e) => set("email", e.target.value)} /></Field>
          </div>
          <div>
            <p className="mb-2 text-sm font-medium text-ink">Logo (optional)</p>
            <div className="flex items-center gap-3">
              {s.logo ? <Image src={localImageUrl(s.logo)} alt="Logo" width={160} height={56} unoptimized className="h-14 w-auto max-w-40 rounded border border-line bg-white object-contain p-1" /> : <span className="flex h-14 w-14 items-center justify-center rounded border border-dashed border-line text-slate-400"><ImagePlus className="h-5 w-5" /></span>}
              <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-sm border border-line px-3 text-sm font-medium hover:bg-surface">
                {up ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />} {s.logo ? "Change logo" : "Upload logo"}
                <input type="file" accept="image/*" hidden onChange={(e) => { void pickLogo(e.target.files?.[0]); e.target.value = ""; }} />
              </label>
              {s.logo && <Button type="button" variant="ghost" size="sm" onClick={() => set("logo", "")}>Remove</Button>}
            </div>
          </div>
        </Card>

        <Card title="GST" hint="Keep this OFF until you have a GST number: invoices then show a plain INVOICE with no tax columns. Switch it ON once you have a GSTIN and they become TAX INVOICE with HSN, CGST / SGST / IGST.">
          <div className="flex items-center justify-between gap-4 rounded-sm border border-line bg-surface p-4">
            <div><p className="text-sm font-semibold text-ink">Charge and show GST on invoices</p><p className="text-xs">{gst ? "GST is ON: invoices are Tax Invoices." : "GST is OFF: invoices are plain invoices without tax."}</p></div>
            <Switch checked={s.gstEnabled} onChange={(v) => set("gstEnabled", v)} label="GST on invoices" />
          </div>
          <Field label="GSTIN" hint="15 characters, e.g. 06ABCDE1234F1Z5. Needed to switch GST on."><Input value={s.gstin} onChange={(e) => set("gstin", e.target.value.toUpperCase())} maxLength={15} placeholder="Leave empty if you do not have one yet" /></Field>
          {s.gstEnabled && (
            <>
              <div>
                <p className="mb-1 text-sm font-medium text-ink">GST rate by price of one piece</p>
                <p className="mb-2 text-xs">Prices on your website already include GST, so the invoice splits the tax out of the price. Starting value: 3% for every price. The right rate depends on what you sell (fashion jewellery or real gold / silver), so please confirm the current rate with your CA and edit here.</p>
                {s.gstSlabs.map((sl, i) => (
                  <div key={i} className="mb-2 grid grid-cols-[1fr_1fr_auto] gap-2">
                    <Input aria-label={`Slab ${i + 1} price up to`} inputMode="numeric" placeholder="Up to ₹ (empty = above)" value={sl.upTo ?? ""} onChange={(e) => set("gstSlabs", s.gstSlabs.map((x, j) => (j === i ? { ...x, upTo: e.target.value === "" ? null : num(e.target.value) } : x)))} />
                    <Input aria-label={`Slab ${i + 1} GST %`} inputMode="decimal" placeholder="GST %" value={sl.rate} onChange={(e) => set("gstSlabs", s.gstSlabs.map((x, j) => (j === i ? { ...x, rate: num(e.target.value) } : x)))} />
                    <Button type="button" variant="ghost" size="icon" aria-label={`Remove slab ${i + 1}`} disabled={s.gstSlabs.length <= 1} onClick={() => set("gstSlabs", s.gstSlabs.filter((_, j) => j !== i))}><X className="h-4 w-4" /></Button>
                  </div>
                ))}
                <Button type="button" variant="soft" size="sm" onClick={() => set("gstSlabs", [...s.gstSlabs, { upTo: null, rate: 18 }])}><Plus className="h-4 w-4" /> Add slab</Button>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Default HSN code" hint="Used when a category has no code below. Fashion / imitation jewellery is usually 7117; jewellery of real gold or silver is 7113. Confirm with your CA."><Input inputMode="numeric" value={s.defaultHsn} onChange={(e) => set("defaultHsn", e.target.value.replace(/\D/g, "").slice(0, 8))} /></Field>
                <Field label="GST % on delivery and gift wrap"><Input inputMode="decimal" value={s.otherChargesGstRate} onChange={(e) => set("otherChargesGstRate", num(e.target.value))} /></Field>
              </div>
              <div>
                <p className="mb-2 text-sm font-medium text-ink">HSN code per category (optional)</p>
                {s.hsnRules.map((r, i) => (
                  <div key={i} className="mb-2 grid grid-cols-[1.4fr_1fr_auto] gap-2">
                    <Input aria-label={`Category ${i + 1}`} placeholder="Category, e.g. Earrings" value={r.category} onChange={(e) => set("hsnRules", s.hsnRules.map((x, j) => (j === i ? { ...x, category: e.target.value } : x)))} />
                    <Input aria-label={`HSN ${i + 1}`} inputMode="numeric" placeholder="HSN" value={r.hsn} onChange={(e) => set("hsnRules", s.hsnRules.map((x, j) => (j === i ? { ...x, hsn: e.target.value.replace(/\D/g, "").slice(0, 8) } : x)))} />
                    <Button type="button" variant="ghost" size="icon" aria-label={`Remove category ${i + 1}`} onClick={() => set("hsnRules", s.hsnRules.filter((_, j) => j !== i))}><X className="h-4 w-4" /></Button>
                  </div>
                ))}
                <Button type="button" variant="soft" size="sm" onClick={() => set("hsnRules", [...s.hsnRules, { category: "", hsn: "" }])}><Plus className="h-4 w-4" /> Add category</Button>
              </div>
            </>
          )}
        </Card>

        <Card title="Invoice numbers" hint="Each order gets the next number in the series, once. Numbers are never reused or changed.">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Prefix"><Input value={s.prefix} onChange={(e) => set("prefix", e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 8))} /></Field>
            <Field label="Digits in the number"><Input inputMode="numeric" value={s.padding} onChange={(e) => set("padding", num(e.target.value))} /></Field>
            <Field label="Start from number" hint="Only moves the series forward."><Input inputMode="numeric" value={s.startAt} onChange={(e) => set("startAt", num(e.target.value))} /></Field>
          </div>
          <div className="flex items-center justify-between gap-4 rounded-sm border border-line bg-surface p-4">
            <div><p className="text-sm font-semibold text-ink">Restart numbers every financial year</p><p className="text-xs">April to March, e.g. TA/2627/0001. Many CAs prefer this.</p></div>
            <Switch checked={s.financialYear} onChange={(v) => set("financialYear", v)} label="Financial year numbering" />
          </div>
          <p className="text-sm">Next invoice will look like: <strong className="text-ink">{formatInvoiceNumber(s, new Date(), Math.max(1, s.startAt))}</strong></p>
        </Card>

        <Card title="Footer">
          <Field label="Thank-you line"><Input value={s.footerText} onChange={(e) => set("footerText", e.target.value)} /></Field>
          <Field label="Terms (printed at the bottom)"><Textarea className="min-h-20" value={s.terms} onChange={(e) => set("terms", e.target.value)} /></Field>
          <Field label="Signature line text"><Input value={s.signLabel} onChange={(e) => set("signLabel", e.target.value)} /></Field>
        </Card>
      </div>
      <div className="sticky bottom-0 -mx-4 border-t border-line bg-card/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-sm sm:border">
        <Button onClick={save} disabled={busy} className="w-full sm:w-auto">{busy ? <><Loader2 className="h-4 w-4 animate-spin" /> Saving…</> : "Save changes"}</Button>
      </div>
    </>
  );
}