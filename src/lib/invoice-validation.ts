import { z } from "zod";

const text = (max: number) => z.string().trim().max(max);
export const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/;

export const invoiceSettingsSchema = z.object({
  businessName: text(80).min(1, "Enter the business name"),
  gstEnabled: z.boolean(),
  gstin: text(20).transform((v) => v.toUpperCase()).refine((v) => v === "" || GSTIN_RE.test(v), "That GSTIN does not look right (15 characters, like 06ABCDE1234F1Z5)"),
  address: text(300),
  state: text(60),
  phone: text(30),
  email: text(120),
  logo: z.string().trim().refine((v) => v === "" || /^\/api\/images\/[a-f0-9]{24}$/.test(v), "Invalid logo"),
  prefix: text(8).refine((v) => /^[A-Za-z0-9-]*$/.test(v), "Use letters and numbers only for the prefix"),
  financialYear: z.boolean(),
  padding: z.coerce.number().int().min(1).max(8),
  startAt: z.coerce.number().int().min(1).max(999_999),
  defaultHsn: text(8).refine((v) => /^\d{4,8}$/.test(v), "HSN is 4 to 8 digits"),
  hsnRules: z.array(z.object({ category: text(60).min(1), hsn: text(8).refine((v) => /^\d{4,8}$/.test(v), "HSN is 4 to 8 digits") })).max(40),
  gstSlabs: z.array(z.object({ upTo: z.coerce.number().min(1).max(10_000_000).nullable(), rate: z.coerce.number().min(0).max(40) })).min(1).max(6),
  otherChargesGstRate: z.coerce.number().min(0).max(40),
  footerText: text(200),
  terms: text(500),
  signLabel: text(60),
});