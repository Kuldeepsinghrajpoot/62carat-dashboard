"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Loader2, MinusCircle, ShoppingBag, XCircle } from "lucide-react";
import { toast } from "sonner";
import { postJson } from "@/lib/api";
import { parseCsv } from "@/lib/bulk";
import { groupByHandle, looksLikeShopify, shopifyGroupToProduct, shopifyRows, type ShopifyRow } from "@/lib/shopify-import";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/drawer";

interface Outcome { status: "created" | "skipped" | "failed"; name: string; message?: string; images?: { saved: number; total: number }; warnings: string[] }

export function ShopifyImport() {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [groups, setGroups] = React.useState<ShopifyRow[][]>([]);
  const [file, setFile] = React.useState("");
  const [includeDrafts, setIncludeDrafts] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [done, setDone] = React.useState<Outcome[] | null>(null);
  const [progress, setProgress] = React.useState(0);
  const stop = React.useRef(false);

  const checked = React.useMemo(() => groups.map((g) => ({ g, res: shopifyGroupToProduct(g, { includeDrafts }) })), [groups, includeDrafts]);
  const ready = checked.filter((c) => c.res.ok).length;

  const reset = () => { setGroups([]); setFile(""); setDone(null); setProgress(0); stop.current = false; };

  const pick = async (f: File | undefined) => {
    if (!f) return;
    setDone(null);
    try {
      let table: string[][];
      if (/\.xlsx$/i.test(f.name)) {
        const { readSheet } = await import("read-excel-file/browser");
        table = (await readSheet(f)).map((r) => r.map((c) => (c == null ? "" : String(c))));
      } else if (/\.(csv|txt)$/i.test(f.name)) table = parseCsv(await f.text());
      else { toast.error("Please choose the .csv or .xlsx file exported from Shopify"); return; }
      if (!table.length || !looksLikeShopify(table[0])) { toast.error("This does not look like a Shopify product export", { description: "In Shopify: Products → Export → “All products” → CSV for Excel. The first row must have the columns Handle, Title and Variant Price." }); return; }
      const g = groupByHandle(shopifyRows(table));
      if (!g.length) { toast.error("No products found in the file"); return; }
      setGroups(g); setFile(f.name);
    } catch { toast.error("Could not read that file", { description: "Make sure it is the unchanged export from Shopify (.csv or .xlsx)." }); }
  };

  const run = async () => {
    setBusy(true); stop.current = false; setProgress(0);
    const out: Outcome[] = [];
    const todo = checked.filter((c) => c.res.ok);
    // skipped / failed in the preview are reported without calling the server
    for (const c of checked) if (!c.res.ok) out.push({ status: c.res.skip ? "skipped" : "failed", name: c.g.find((r) => r.title)?.title ?? c.g[0]?.handle ?? "", message: c.res.skip ?? c.res.error, warnings: [] });
    for (let i = 0; i < todo.length; i++) {
      if (stop.current) break;
      const name = todo[i].g.find((r) => r.title)?.title ?? "";
      try { out.push(await postJson<Outcome>("/api/admin/products/shopify", { rows: todo[i].g, includeDrafts })); }
      catch (e) { out.push({ status: "failed", name, message: e instanceof Error ? e.message : "Request failed", warnings: [] }); }
      setProgress(i + 1);
    }
    const count = (s: Outcome["status"]) => out.filter((o) => o.status === s).length;
    try { await postJson("/api/admin/products/shopify", { done: { created: count("created"), skipped: count("skipped"), failed: count("failed") } }); } catch {}
    setDone(out); setBusy(false);
    if (count("created")) { toast.success(`${count("created")} product${count("created") > 1 ? "s" : ""} imported`); router.refresh(); }
  };

  const total = ready;
  const created = done?.filter((o) => o.status === "created") ?? [];
  const noPics = created.filter((o) => (o.images?.saved ?? 0) < (o.images?.total ?? 0));

  return (
    <>
      <Button variant="outline" onClick={() => { reset(); setOpen(true); }}><ShoppingBag className="h-4 w-4" /> Import from Shopify</Button>
      <Dialog open={open} onClose={() => !busy && setOpen(false)} title="Import products from Shopify" wide>
        <div className="space-y-4">
          <p className="text-sm">Upload the product export from Shopify (Products → Export → All products). Descriptions, prices, sizes, colours, stock and tags are copied. <strong className="text-ink">Every picture is downloaded from Shopify and saved on your own storage</strong>, so your products never link to Shopify.</p>
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-sm border border-line bg-card px-4 text-sm font-semibold text-ink hover:border-primary">
            <FileSpreadsheet className="h-4 w-4 text-primary" /> {file || "Choose .csv or .xlsx file"}
            <input type="file" accept=".xlsx,.csv,.txt" className="sr-only" aria-label="Choose Shopify export" disabled={busy} onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
          </label>

          {checked.length > 0 && !done && (
            <>
              <p className="text-sm"><strong className="text-ink">{ready}</strong> of {checked.length} products are ready to import{checked.length - ready > 0 && <> · {checked.length - ready} will be skipped</>}.</p>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={includeDrafts} disabled={busy} onChange={(e) => setIncludeDrafts(e.target.checked)} /> Also import draft, archived and hidden products</label>
              <div className="max-h-72 overflow-auto rounded-sm border border-line">
                <table className="w-full min-w-[34rem] text-left text-sm">
                  <thead className="sticky top-0 bg-surface text-xs"><tr><th className="px-3 py-2">Product</th><th className="px-3 py-2">Price</th><th className="px-3 py-2">Variants</th><th className="px-3 py-2">Pictures</th><th className="px-3 py-2">Result</th></tr></thead>
                  <tbody className="divide-y divide-line">
                    {checked.map(({ g, res }, i) => (
                      <tr key={i}>
                        <td className="px-3 py-2 font-medium text-ink">{g.find((r) => r.title)?.title ?? g[0]?.handle}</td>
                        <td className="px-3 py-2">{res.ok ? `₹${res.ok.input.price}` : "—"}</td>
                        <td className="px-3 py-2 text-xs">{res.ok ? [res.ok.input.sizes.length ? `${res.ok.input.sizes.length} sizes` : "", res.ok.input.colors.length ? `${res.ok.input.colors.length} colours` : ""].filter(Boolean).join(", ") || "—" : "—"}</td>
                        <td className="px-3 py-2">{res.ok ? res.ok.imageUrls.length : "—"}</td>
                        <td className="px-3 py-2">{res.ok ? <span className="flex items-center gap-1 text-xs font-medium text-emerald-700"><CheckCircle2 className="h-4 w-4" /> Ready</span> : res.skip ? <span className="flex items-center gap-1 text-xs"><MinusCircle className="h-4 w-4" />{res.skip}</span> : <span className="flex items-center gap-1 text-xs font-medium text-red-600"><XCircle className="h-4 w-4 shrink-0" />{res.error}</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {busy && (
                <div role="status" className="space-y-1">
                  <div className="h-2 overflow-hidden rounded-full bg-surface"><div className="h-full bg-primary transition-all" style={{ width: `${total ? (progress / total) * 100 : 0}%` }} /></div>
                  <p className="text-xs">Importing {Math.min(progress + 1, total)} of {total}… downloading pictures, please keep this window open.</p>
                </div>
              )}
              <div className="flex justify-end gap-3">
                {busy ? <Button variant="outline" onClick={() => { stop.current = true; }}>Stop after this product</Button> : <Button variant="outline" onClick={reset}>Choose another file</Button>}
                <Button disabled={busy || ready === 0} onClick={run}>{busy ? <><Loader2 className="h-4 w-4 animate-spin" /> Importing…</> : `Import ${ready} product${ready === 1 ? "" : "s"}`}</Button>
              </div>
            </>
          )}

          {done && (
            <div role="status" className="space-y-3 rounded-sm bg-surface p-4 text-sm">
              <p className="font-semibold text-ink">{created.length} imported · {done.filter((o) => o.status === "skipped").length} skipped · {done.filter((o) => o.status === "failed").length} failed</p>
              {created.length > 0 && noPics.length === 0 && <p className="flex items-center gap-1 text-xs text-emerald-700"><CheckCircle2 className="h-4 w-4" /> All pictures were saved on your own storage.</p>}
              <ul className="max-h-60 space-y-1 overflow-auto">
                {done.filter((o) => o.status !== "created" || o.warnings.length).map((o, i) => (
                  <li key={i} className={o.status === "failed" ? "text-xs text-red-600" : "text-xs"}>
                    {o.status === "created" ? <AlertTriangle className="mr-1 inline h-3.5 w-3.5 text-amber-600" /> : null}
                    <strong>{o.name}</strong>{o.message ? `: ${o.message}` : ""}
                    {o.warnings.map((w, k) => <span key={k} className="block pl-5">{w}</span>)}
                  </li>
                ))}
              </ul>
              <p className="text-xs">Run the same file again any time: products already imported are skipped, so you can retry only the failed ones.</p>
              <Button onClick={() => setOpen(false)}>Done</Button>
            </div>
          )}
        </div>
      </Dialog>
    </>
  );
}
