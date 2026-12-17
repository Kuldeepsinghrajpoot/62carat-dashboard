/* Dashboard side of privacy (DPDP): the policy settings, the consent log, the people who currently allow marketing, deletions and the breach register. */
import { z } from "zod";
import { connectDB, prisma } from "./db";
import type { Prisma } from "@/generated/prisma/client";
import { HttpError } from "./api-helpers";
import { mergePrivacy, type PrivacySettings } from "./privacy-core";

 

export async function getPrivacySettings(): Promise<PrivacySettings> {
  try {
    await connectDB();
    const doc = await prisma.setting.findUnique({ where: { key: "privacy" } });
    return mergePrivacy(doc?.data as any);
  } catch {
    return mergePrivacy(null);
  }
}

export const privacySchema = z.object({
  businessName: z.string().trim().max(80),
  grievanceName: z.string().trim().max(80),
  grievanceEmail: z.union([z.literal(""), z.string().trim().email("Enter a valid email for the Grievance Officer")]),
  grievancePhone: z.string().trim().max(30),
  retentionYears: z.coerce.number().int().min(1).max(15),
  processors: z.string().max(2000),
  extra: z.string().max(6000),
  customPolicy: z.string().max(20000),
});

/** Saves the settings and stamps today's date as the policy version (shown on the website as "Last updated"). */
export async function savePrivacySettings(input: z.infer<typeof privacySchema>): Promise<PrivacySettings> {
  await connectDB();
  const before = await getPrivacySettings();
  const next = mergePrivacy({ ...input, version: before.version });
  const changed = JSON.stringify({ ...next, version: "" }) !== JSON.stringify({ ...before, version: "" });
  next.version = changed || !before.version ? new Date().toISOString().slice(0, 10) : before.version;
  const data = next as unknown as Prisma.InputJsonValue;
  await prisma.setting.upsert({ where: { key: "privacy" }, create: { key: "privacy", data }, update: { data } });
  return next;
}

export interface ConsentRow { id: string; at: string; name: string; email: string; phone: string; purpose: string; granted: boolean; source: string; policyVersion: string; text: string }
export interface PersonRow { name: string; email: string; phone: string; since: string }

const iso = (d: unknown) => new Date(d as Date).toISOString();

/** Newest consent rows for the log, plus the people whose latest marketing answer is "yes". */
export async function getConsentOverview() {
  await connectDB();
  const [recent, marketingRows, total] = await Promise.all([
    prisma.consent.findMany({ orderBy: { createdAt: "desc" }, take: 300 }),
    prisma.consent.findMany({ where: { purpose: "marketing" }, orderBy: { createdAt: "asc" }, take: 20000 }),
    prisma.consent.count(),
  ]);
  const log: ConsentRow[] = (recent as any[]).map((c) => ({ id: String(c.id), at: iso(c.createdAt), name: c.name ?? "", email: c.email ?? "", phone: c.phone ?? "", purpose: c.purpose, granted: !!c.granted, source: c.source, policyVersion: c.policyVersion ?? "", text: c.text ?? "" }));

  // walk oldest to newest; a person is matched by any of user / email / phone, and their newest answer wins
  const people: { ids: Set<string>; name: string; email: string; phone: string; granted: boolean; since: string }[] = [];
  const index = new Map<string, number>();
  for (const c of marketingRows as any[]) {
    const ids = [c.userId && `u:${c.userId}`, c.email && `e:${c.email}`, c.phone && `p:${c.phone}`].filter(Boolean) as string[];
    if (!ids.length) continue;
    let i = ids.map((k) => index.get(k)).find((x) => x !== undefined);
    if (i === undefined) { i = people.push({ ids: new Set(), name: "", email: "", phone: "", granted: false, since: "" }) - 1; }
    const p = people[i];
    for (const k of ids) { p.ids.add(k); index.set(k, i); }
    if (c.name && c.name !== "Deleted customer") p.name = c.name;
    if (c.email) p.email = c.email;
    if (c.phone) p.phone = c.phone;
    if (c.granted !== p.granted) p.since = iso(c.createdAt);
    p.granted = !!c.granted;
  }
  const marketing: PersonRow[] = people.filter((p) => p.granted).map((p) => ({ name: p.name, email: p.email, phone: p.phone, since: p.since })).sort((a, b) => b.since.localeCompare(a.since));
  return { log, marketing, total, withdrawn: people.filter((p) => !p.granted).length };
}

export interface DeletionRow { id: string; at: string; emailHint: string; orders: number; walletForfeited: number; erased: string[]; kept: string[] }
export async function getDeletions(): Promise<DeletionRow[]> {
  await connectDB();
  const rows = await prisma.deletionLog.findMany({ orderBy: { createdAt: "desc" }, take: 200 });
  return (rows as any[]).map((d) => ({ id: String(d.id), at: iso(d.createdAt), emailHint: d.emailHint ?? "", orders: d.orders ?? 0, walletForfeited: d.walletForfeited ?? 0, erased: d.erased ?? [], kept: d.kept ?? [] }));
}

/* ------------------------------ breach register ------------------------------ */
export const breachSchema = z.object({
  title: z.string().trim().min(3, "Give the incident a short title").max(120),
  discoveredAt: z.string().min(8, "Enter the date you found out"),
  description: z.string().trim().max(2000).default(""),
  dataAffected: z.string().trim().max(500).default(""),
  peopleAffected: z.coerce.number().int().min(0).max(10_000_000).default(0),
  actionsTaken: z.string().trim().max(2000).default(""),
  boardNotifiedAt: z.string().optional().nullable(),
  peopleNotifiedAt: z.string().optional().nullable(),
  status: z.enum(["open", "contained", "closed"]).default("open"),
});

export interface BreachRow { id: string; title: string; discoveredAt: string; description: string; dataAffected: string; peopleAffected: number; actionsTaken: string; boardNotifiedAt: string; peopleNotifiedAt: string; status: "open" | "contained" | "closed" }
const toBreach = (b: any): BreachRow => ({
  id: String(b.id), title: b.title, discoveredAt: b.discoveredAt ? iso(b.discoveredAt) : "", description: b.description ?? "", dataAffected: b.dataAffected ?? "", peopleAffected: b.peopleAffected ?? 0,
  actionsTaken: b.actionsTaken ?? "", boardNotifiedAt: b.boardNotifiedAt ? iso(b.boardNotifiedAt) : "", peopleNotifiedAt: b.peopleNotifiedAt ? iso(b.peopleNotifiedAt) : "", status: b.status ?? "open",
});
const dateOrUndef = (v?: string | null) => { if (!v) return undefined; const d = new Date(v); return isNaN(+d) ? undefined : d; };
const fields = (v: z.infer<typeof breachSchema>) => {
  const d = new Date(v.discoveredAt);
  if (isNaN(+d)) throw new HttpError("That date is not valid.", 400);
  return { title: v.title, discoveredAt: d, description: v.description, dataAffected: v.dataAffected, peopleAffected: v.peopleAffected, actionsTaken: v.actionsTaken, boardNotifiedAt: dateOrUndef(v.boardNotifiedAt) ?? null, peopleNotifiedAt: dateOrUndef(v.peopleNotifiedAt) ?? null, status: v.status };
};

export async function listBreaches(): Promise<BreachRow[]> {
  await connectDB();
  return (await prisma.breach.findMany({ orderBy: { discoveredAt: "desc" }, take: 200 })).map(toBreach);
}
export async function createBreach(v: z.infer<typeof breachSchema>) { await connectDB(); return toBreach(await prisma.breach.create({ data: fields(v) })); }
export async function updateBreach(id: string, v: z.infer<typeof breachSchema>) {
  await connectDB();
  const data = fields(v);
  try { return toBreach(await prisma.breach.update({ where: { id }, data })); }
  catch (e: any) { if (e?.code === "P2025") throw new HttpError("Incident not found.", 404); throw e; }
}
export async function deleteBreach(id: string) { await connectDB(); await prisma.breach.deleteMany({ where: { id } }); }