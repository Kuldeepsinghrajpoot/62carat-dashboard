import { adminRoute, ok, readJson } from "@/lib/api-helpers";
import { getInvoiceSettings, saveInvoiceSettings } from "@/lib/invoice-store";
import { invoiceSettingsSchema } from "@/lib/invoice-validation";
import { mergeInvoiceSettings } from "@/lib/invoice-core";
import { diffDeep, logActivity } from "@/lib/activity";

export const dynamic = "force-dynamic";
export const GET = adminRoute(async () => ok({ settings: await getInvoiceSettings() }));

export const PUT = adminRoute(async (req, _ctx, session) => {
  const v = invoiceSettingsSchema.parse(await readJson(req));
  if (v.gstEnabled && !v.gstin) return Response.json({ error: "Enter your GSTIN to switch GST on, or keep GST off until you have one." }, { status: 400 });
  if (v.gstEnabled && !v.state) return Response.json({ error: "Choose your state: it decides CGST + SGST or IGST." }, { status: 400 });
  const slabs = [...v.gstSlabs].sort((a, b) => (a.upTo ?? Infinity) - (b.upTo ?? Infinity));
  if (slabs.slice(0, -1).some((s) => s.upTo === null)) return Response.json({ error: "Only the last GST slab can be “everything above”." }, { status: 400 });
  const before = await getInvoiceSettings();
  const saved = await saveInvoiceSettings(mergeInvoiceSettings({ ...v, gstSlabs: slabs }));
  const changes = diffDeep(before, saved);
  if (changes.length) await logActivity(session, { action: "invoice.settings", kind: "settings", label: "Invoice settings", summary: `Changed invoice settings (${changes.length})`, changes });
  return ok({ settings: saved });
});