"use client";
import * as React from "react";
import { Download, FileJson, FileSpreadsheet, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { postJson } from "@/lib/api";
import { BACKUP_APP, BACKUP_TYPES, BATCH, type BackupType, type RestoreResult } from "@/lib/backup-meta";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/form";
import { AdminPageHeader } from "./shell";

const LABEL: Record<BackupType, { title: string; text: string }> = {
  products: { title: "Products", text: "All jewellery with sizes, stock, prices and photos' links" },
  orders: { title: "Orders", text: "Every order with items, address, payment and tracking" },
  customers: { title: "Customers", text: "Names, emails, phones, wallet balance (passwords are never included)" },
  invoices: { title: "Invoices", text: "All saved invoices with their numbers and history" },
};

type Parsed = Partial<Record<BackupType, Record<string, unknown>[]>>;
type Progress = Partial<Record<BackupType, RestoreResult>>;

export function BackupAdmin() {
  const [parsed, setParsed] = React.useState<Parsed | null>(null);
  const [fileName, setFileName] = React.useState("");
  const [onlyNew, setOnlyNew] = React.useState(false);
  const [running, setRunning] = React.useState(false);
  const [done, setDone] = React.useState<Progress | null>(null);
  const [step, setStep] = React.useState("");
  const inputRef = React.useRef<HTMLInputElement>(null);

  const pick = async (f: File | undefined) => {
    setDone(null); setParsed(null);
    if (!f) return;
    setFileName(f.name);
    try {
      const json = JSON.parse(await f.text());
      if (json?.app !== BACKUP_APP) throw new Error("This is not a backup file made by this dashboard.");
      const out: Parsed = {};
      for (const t of BACKUP_TYPES) if (Array.isArray(json[t])) out[t] = json[t];
      if (!Object.keys(out).length) throw new Error("The file has no products, orders, customers or invoices.");
      setParsed(out);
    } catch (e) { toast.error("Could not read this file", { description: e instanceof Error ? e.message : "Choose a .json backup downloaded from here." }); setFileName(""); }
  };

  const restore = async () => {
    if (!parsed) return;
    const total = BACKUP_TYPES.reduce((n, t) => n + (parsed[t]?.length ?? 0), 0);
    if (!window.confirm(`Restore ${total} records from ${fileName}?\n\n${onlyNew ? "Only records that are missing will be added; existing ones stay exactly as they are." : "Records that already exist will be updated to the values in the file; new ones are added. Nothing is deleted."}`)) return;
    setRunning(true); setDone(null);
    const result: Progress = {};
    try {
      // customers first (orders point to them), then products, orders, invoices
      for (const t of ["customers", "products", "orders", "invoices"] as BackupType[]) {
        const list = parsed[t];
        if (!list?.length) continue;
        const sum: RestoreResult = { added: 0, updated: 0, skipped: 0, failed: [] };
        for (let i = 0; i < list.length; i += BATCH) {
          setStep(`${LABEL[t].title}: ${Math.min(i + BATCH, list.length)} of ${list.length}`);
          const r = await postJson<RestoreResult>("/api/admin/backup", { type: t, records: list.slice(i, i + BATCH), onlyNew });
          sum.added += r.added; sum.updated += r.updated; sum.skipped += r.skipped; sum.failed.push(...r.failed);
        }
        result[t] = sum;
      }
      const text = BACKUP_TYPES.filter((t) => result[t]).map((t) => `${LABEL[t].title}: ${result[t]!.added} added, ${result[t]!.updated} updated, ${result[t]!.failed.length} failed`).join(" | ");
      await postJson("/api/admin/backup", { log: true, summary: `Restored from ${fileName}. ${text}` }).catch(() => {});
      toast.success("Restore finished");
    } catch (e) { toast.error("The restore stopped", { description: e instanceof Error ? e.message : "Please try again. Records already restored stay." }); }
    setDone(result); setRunning(false); setStep("");
  };

  return (
    <>
      <AdminPageHeader title="Backup & restore" description="Download your products, orders and customers in one click. Upload a backup to bring records back." />
      <div className="space-y-6 pb-10">
        <section className="rounded-sm border border-line bg-card p-5 shadow-card sm:p-6">
          <h2 className="text-lg">Download</h2>
          <p className="mt-1 text-sm"><strong className="text-ink">JSON</strong> is a full backup you can restore here. <strong className="text-ink">CSV</strong> opens in Excel / Google Sheets for reading and reports.</p>
          <ul className="mt-4 divide-y divide-line rounded-sm border border-line">
            {BACKUP_TYPES.map((t) => (
              <li key={t} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div><p className="font-semibold text-ink">{LABEL[t].title}</p><p className="text-xs">{LABEL[t].text}</p></div>
                <div className="flex gap-2">
                  <Button asChild size="sm" variant="outline"><a href={`/api/admin/backup?type=${t}&format=json`}><FileJson className="h-4 w-4" /> JSON</a></Button>
                  <Button asChild size="sm" variant="outline"><a href={`/api/admin/backup?type=${t}&format=csv`}><FileSpreadsheet className="h-4 w-4" /> CSV</a></Button>
                </div>
              </li>
            ))}
          </ul>
          <Button asChild className="mt-4"><a href="/api/admin/backup?type=all&format=json"><Download className="h-4 w-4" /> Download everything (one JSON file)</a></Button>
          <p className="mt-3 text-xs">Tip: download a full backup once a week and keep it in Google Drive.</p>
        </section>

        <section className="rounded-sm border border-line bg-card p-5 shadow-card sm:p-6">
          <h2 className="text-lg">Restore from a backup</h2>
          <p className="mt-1 text-sm">Choose a JSON file you downloaded from this page. Restore only <strong className="text-ink">adds and updates</strong>: it never deletes anything. Customers restored this way sign in with “Forgot password”.</p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button type="button" variant="outline" onClick={() => inputRef.current?.click()} disabled={running}><Upload className="h-4 w-4" /> Choose backup file</Button>
            <input ref={inputRef} type="file" accept="application/json,.json" hidden onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
            {fileName && <span className="text-sm text-ink">{fileName}</span>}
          </div>

          {parsed && (
            <div className="mt-5 space-y-4">
              <ul className="grid gap-2 sm:grid-cols-2">
                {BACKUP_TYPES.filter((t) => parsed[t]).map((t) => <li key={t} className="rounded-sm bg-surface px-4 py-3 text-sm"><strong className="text-ink">{parsed[t]!.length}</strong> {LABEL[t].title.toLowerCase()} in this file</li>)}
              </ul>
              <Checkbox label="Only add records that are missing (do not change records that already exist)" checked={onlyNew} onChange={setOnlyNew} />
              <Button onClick={restore} disabled={running}>{running ? <><Loader2 className="h-4 w-4 animate-spin" /> {step || "Restoring…"}</> : "Restore now"}</Button>
            </div>
          )}

          {done && (
            <div className="mt-5 space-y-3" role="status">
              {BACKUP_TYPES.filter((t) => done[t]).map((t) => {
                const r = done[t]!;
                return (
                  <div key={t} className="rounded-sm border border-line p-4 text-sm">
                    <p className="font-semibold text-ink">{LABEL[t].title}</p>
                    <p>{r.added} added · {r.updated} updated · {r.skipped} unchanged{r.failed.length ? ` · ` : ""}{r.failed.length > 0 && <span className="font-semibold text-red-700">{r.failed.length} could not be saved</span>}</p>
                    {r.failed.length > 0 && <ul className="mt-2 max-h-40 space-y-1 overflow-auto text-xs text-red-700">{r.failed.slice(0, 30).map((f, i) => <li key={i}><strong>{f.key}</strong>: {f.error}</li>)}</ul>}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </>
  );
}