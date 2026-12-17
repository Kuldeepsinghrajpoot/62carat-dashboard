/* Activity log: "who changed what, and when". Never throws: a logging problem must never stop the real change. */
import { connectDB, prisma } from "./db";

 
export interface Actor { id?: string; name?: string; email?: string }
export interface Change { field: string; from: string; to: string }
export type ActivityKind = "product" | "order" | "coupon" | "invoice" | "settings" | "backup" | "customer";

const show = (v: unknown): string => {
  if (v === undefined || v === null || v === "") return "—";
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "object") { try { return JSON.stringify(v); } catch { return String(v); } }
  return String(v);
};
const clip = (s: string) => (s.length > 220 ? `${s.slice(0, 217)}...` : s);

/** Compares two objects through a list of {label: getter} and returns only what changed. */
export function diffFields(before: any, after: any, spec: Record<string, (o: any) => unknown>): Change[] {
  const out: Change[] = [];
  for (const [field, get] of Object.entries(spec)) {
    const a = show(get(before ?? {})), b = show(get(after ?? {}));
    if (a !== b) out.push({ field, from: clip(a), to: clip(b) });
  }
  return out;
}

/** Flattens a nested settings object to "a.b.c" -> value and diffs two of them. */
export function diffDeep(before: any, after: any, prefix = ""): Change[] {
  const out: Change[] = [];
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
  for (const k of keys) {
    const a = before?.[k], b = after?.[k], path = prefix ? `${prefix}.${k}` : k;
    const plain = (v: unknown) => v && typeof v === "object" && !Array.isArray(v);
    if (plain(a) || plain(b)) out.push(...diffDeep(a, b, path));
    else if (show(a) !== show(b)) out.push({ field: path, from: clip(show(a)), to: clip(show(b)) });
  }
  return out;
}

export async function logActivity(actor: Actor | null | undefined, e: { action: string; kind: ActivityKind; entityId?: string; label?: string; summary: string; changes?: Change[] }) {
  try {
    await connectDB();
    const a = actor ? { id: actor.id, name: actor.name, email: actor.email } : { name: "System" };
    await prisma.activityLog.create({ data: { actor: JSON.parse(JSON.stringify(a)), action: e.action, kind: e.kind, entityId: e.entityId, label: e.label ?? "", summary: e.summary, changes: (e.changes ?? []).slice(0, 40) as unknown as object } });
  } catch (err) { console.error("[activity] could not log:", err); }
}

/** The product fields worth tracking (price, stock, visibility…). */
export const PRODUCT_TRACKED: Record<string, (o: any) => unknown> = {
  Name: (o) => o.name, Price: (o) => o.price, MRP: (o) => o.mrp, Category: (o) => o.category,
  "Total stock": (o) => o.quantity,
  "Stock by size": (o) => (o.sizes ?? []).map((s: any) => `${s.label}:${s.qty}`).join(", "),
  "Flash price": (o) => o.flashPrice, "Flash ends": (o) => o.flashEndsAt,
  Featured: (o) => o.featured, Returnable: (o) => o.returnable, Exchangeable: (o) => o.exchangeable,
  "Custom stitching": (o) => o.customStitch, "Reorder level": (o) => o.reorderLevel, "Care icons": (o) => (o.careIcons ?? []).join(", "),
  Fabric: (o) => o.fabric,
};

export const COUPON_TRACKED: Record<string, (o: any) => unknown> = {
  Title: (o) => o.title, Active: (o) => o.active, Visible: (o) => o.visible, Type: (o) => o.type, Value: (o) => o.value ?? o.percent ?? o.amount,
  "Min order": (o) => o.minOrder, "Starts": (o) => o.startsAt, "Ends": (o) => o.endsAt, "Usage limit": (o) => o.usageLimit,
};