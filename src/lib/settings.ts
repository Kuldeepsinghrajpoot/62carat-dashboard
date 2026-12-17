import { connectDB } from "./db";
import { prisma } from "./db";
import type { Prisma } from "@/generated/prisma/client";
import { mergeRules, type StoreRules } from "./rules";


let cache: { at: number; rules: StoreRules } | null = null;
const TTL = 15_000;

/** The owner's store rules (cached for a few seconds). Never throws: if the database is unreachable the defaults are used. */
export async function getRules(force = false): Promise<StoreRules> {
  if (!force && cache && Date.now() - cache.at < TTL) return cache.rules;
  try {
    await connectDB();
    const doc = await prisma.setting.findUnique({ where: { key: "store" } });
    cache = { at: Date.now(), rules: mergeRules(doc?.data as any) };
  } catch {
    cache = { at: Date.now() - TTL + 3000, rules: cache?.rules ?? mergeRules(null) };
  }
  return cache.rules;
}

export async function saveRules(rules: StoreRules): Promise<StoreRules> {
  await connectDB();
  const data = rules as unknown as Prisma.InputJsonValue;
  await prisma.setting.upsert({ where: { key: "store" }, create: { key: "store", data }, update: { data } });
  cache = { at: Date.now(), rules };
  return rules;
}

export const resetRulesCache = () => { cache = null; };
