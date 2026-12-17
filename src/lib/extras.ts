/* Small shared definitions for the optional extras: material & care icons, gift options and custom stitching. Pure (no database). */

export interface CareIconDef { key: string; label: string; group: "material" | "care" }

/** The icons the owner can tick on a product (Dashboard → Jewellery → edit product). The key is what is saved. */
export const CARE_ICONS: CareIconDef[] = [
  { key: "goldplated", label: "Gold plated", group: "material" },
  { key: "rosegold", label: "Rose gold plated", group: "material" },
  { key: "silver925", label: "925 Sterling silver", group: "material" },
  { key: "brass", label: "Brass base", group: "material" },
  { key: "steel", label: "Stainless steel", group: "material" },
  { key: "oxidised", label: "Oxidised finish", group: "material" },
  { key: "cz", label: "American diamond / CZ", group: "material" },
  { key: "pearl", label: "Pearls", group: "material" },
  { key: "hypoallergenic", label: "Hypoallergenic", group: "material" },
  { key: "nickelfree", label: "Nickel free", group: "material" },
  { key: "antitarnish", label: "Anti-tarnish coating", group: "material" },
  { key: "keepdry", label: "Keep dry", group: "care" },
  { key: "noperfume", label: "Avoid perfume and sprays", group: "care" },
  { key: "pouch", label: "Store in the pouch", group: "care" },
  { key: "softcloth", label: "Wipe with a soft cloth", group: "care" },
  { key: "noswim", label: "Remove before bath or swim", group: "care" },
  { key: "separately", label: "Store pieces separately", group: "care" },
  { key: "noheat", label: "Keep away from heat", group: "care" },
];

export const careIconLabel = (key: string) => CARE_ICONS.find((c) => c.key === key)?.label;
export const validCareIcons = (keys: unknown): string[] =>
  Array.isArray(keys) ? Array.from(new Set(keys.filter((k): k is string => typeof k === "string" && CARE_ICONS.some((c) => c.key === k)))) : [];

/** Gift options the customer chose at checkout. */
export interface GiftInfo { wrap: boolean; message?: string; from?: string; hidePrices: boolean }

/** Measurements (inches) the customer entered for one custom-stitched line. */
export interface StitchInfo { measurements: Record<string, string>; note?: string }

export const stitchKey = (productId: string, size?: string, color?: string) => `${productId}|${size ?? ""}|${color ?? ""}`;

/** Keeps only sensible measurement values: positive numbers like "34" or "34.5", up to 8 fields. */
export function cleanMeasurements(input: unknown, allowed?: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  if (!input || typeof input !== "object") return out;
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    const key = k.trim().slice(0, 30);
    const val = String(v ?? "").trim().replace(",", ".");
    if (!key || !val) continue;
    if (allowed && !allowed.includes(key)) continue;
    if (!/^\d{1,3}(\.\d{1,2})?$/.test(val) || Number(val) <= 0) continue;
    out[key] = val;
    if (Object.keys(out).length >= 14) break;
  }
  return out;
}