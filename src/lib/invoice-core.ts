/* Invoice maths and settings. Pure helpers (no database), shared by the dashboard and the website.
   An invoice is a SNAPSHOT: once made it is saved as its own record (see invoice-store.ts), so changing the settings or the order later never rewrites an old invoice. */

export interface GstSlab { upTo: number | null; rate: number } // unit price up to this amount -> rate %; null = everything above
export interface InvoiceSettings {
  businessName: string;
  gstEnabled: boolean; // OFF until the shop has a GST number
  gstin: string;
  address: string; // lines separated by new lines
  state: string; // seller's state: decides CGST + SGST (same state) or IGST (other state)
  phone: string;
  email: string;
  logo: string; // /api/images/<id> or ""
  prefix: string; // e.g. "TA"
  financialYear: boolean; // TA/2526/0001 instead of TA/0001
  padding: number; // digits in the running number
  startAt: number; // first number to use
  defaultHsn: string;
  hsnRules: { category: string; hsn: string }[]; // per category (Earrings -> 7117, Silver Rings -> 7113 …)
  gstSlabs: GstSlab[];
  otherChargesGstRate: number; // delivery and gift wrap charges
  footerText: string;
  terms: string;
  signLabel: string;
}

export const DEFAULT_INVOICE_SETTINGS: InvoiceSettings = {
  businessName: "62carat",
  gstEnabled: false,
  gstin: "",
  address: "1169, Sector 9\nGurgaon, Haryana 122001\nIndia",
  state: "Haryana",
  phone: "+91 7869102041",
  email: "poojaayra813@gmail.com",
  logo: "",
  prefix: "TA",
  financialYear: false,
  padding: 4,
  startAt: 1,
  defaultHsn: "7117",
  hsnRules: [],
  // Starting value only: 3% for every price. The rate and the HSN depend on what you sell (imitation / fashion jewellery is usually HSN 7117,
  // jewellery of real gold or silver is HSN 7113) and published guides differ, so confirm both with your CA and edit them in Invoice settings.
  gstSlabs: [{ upTo: null, rate: 3 }],
  otherChargesGstRate: 18,
  footerText: "Thank you for shopping with us!",
  terms: "Exchange within 7 days of delivery for unworn items with tags. Custom-stitched pieces cannot be returned.",
  signLabel: "Authorised signatory",
};

export function mergeInvoiceSettings(saved?: Partial<InvoiceSettings> | null): InvoiceSettings {
  const d = DEFAULT_INVOICE_SETTINGS;
  const s = (saved ?? {}) as Partial<InvoiceSettings>;
  return {
    ...d, ...s,
    hsnRules: Array.isArray(s.hsnRules) ? s.hsnRules : d.hsnRules,
    gstSlabs: Array.isArray(s.gstSlabs) && s.gstSlabs.length ? s.gstSlabs : d.gstSlabs,
  };
}

/** GST is charged only when it is switched on AND a GSTIN is filled in. */
export const gstActive = (s: Pick<InvoiceSettings, "gstEnabled" | "gstin">) => !!s.gstEnabled && s.gstin.trim().length >= 15;

export interface InvoiceLine {
  kind: "item" | "charge";
  desc: string;
  sub?: string; // size / colour
  stitch?: string; // "Bust 34 · Waist 28 …" for custom-stitched pieces
  hsn?: string;
  qty: number;
  rate: number; // per piece, as the customer paid (tax included when GST is on)
  discount: number; // share of the coupon discount
  gstRate: number; // 0 when GST is off
  // computed
  taxable: number; cgst: number; sgst: number; igst: number; amount: number;
}

export interface InvoiceDoc {
  title: string; // "TAX INVOICE" | "INVOICE"
  gst: boolean;
  seller: { name: string; gstin?: string; address: string; state: string; phone: string; email: string; logo?: string };
  buyer: { name: string; email: string; phone: string; address: { name: string; phone: string; line1: string; line2?: string; city: string; state: string; pincode: string } };
  placeOfSupply: string;
  intraState: boolean;
  date: string; // ISO
  orderNumber: string;
  orderDate: string;
  lines: InvoiceLine[];
  totals: { gross: number; discount: number; taxable: number; cgst: number; sgst: number; igst: number; total: number };
  coupon?: string;
  payment: { method: string; status: string; ref?: string; walletUsed?: number; advance?: number };
  gift?: { message?: string; from?: string; wrap: boolean };
  hidePrices: boolean;
  notes?: string;
  footerText: string;
  terms: string;
  signLabel: string;
}

export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");

export function slabRate(unitPrice: number, slabs: GstSlab[]): number {
  const sorted = [...slabs].sort((a, b) => (a.upTo ?? Infinity) - (b.upTo ?? Infinity));
  for (const s of sorted) if (s.upTo === null || unitPrice <= s.upTo) return s.rate;
  return sorted[sorted.length - 1]?.rate ?? 0;
}

export const hsnFor = (category: string | undefined, s: Pick<InvoiceSettings, "hsnRules" | "defaultHsn">) =>
  s.hsnRules.find((r) => category && norm(r.category) === norm(category) && r.hsn)?.hsn || s.defaultHsn;

/** Fills taxable / tax / amount on every line and the totals. `rate` and `discount` are the inputs; tax is included in the amount. */
export function finalizeDoc(doc: InvoiceDoc): InvoiceDoc {
  const intra = doc.intraState;
  const lines = doc.lines.map((l) => {
    const qty = Math.max(0, l.qty);
    const amount = r2(Math.max(0, l.rate * qty - l.discount));
    const rate = doc.gst ? l.gstRate : 0;
    const taxable = rate > 0 ? r2(amount / (1 + rate / 100)) : amount;
    const tax = r2(amount - taxable);
    const half = r2(tax / 2);
    return { ...l, qty, gstRate: rate, amount, taxable, cgst: intra ? half : 0, sgst: intra ? r2(tax - half) : 0, igst: intra ? 0 : tax };
  });
  const sum = (f: (l: InvoiceLine) => number) => r2(lines.reduce((n, l) => n + f(l), 0));
  const totals = {
    gross: sum((l) => r2(l.rate * l.qty)), discount: sum((l) => l.discount), taxable: sum((l) => l.taxable),
    cgst: sum((l) => l.cgst), sgst: sum((l) => l.sgst), igst: sum((l) => l.igst), total: sum((l) => l.amount),
  };
  return { ...doc, lines, totals };
}

export interface OrderLike {
  orderNumber: string; createdAt: Date | string;
  customer?: { name?: string; email?: string; phone?: string };
  address?: { name?: string; phone?: string; line1?: string; line2?: string; city?: string; state?: string; pincode?: string };
  items?: { name?: string; size?: string; color?: string; price?: number; quantity?: number; product?: unknown; stitch?: { measurements?: Record<string, string> } }[];
  subtotal?: number; discount?: number; shipping?: number; giftFee?: number; stitchingFee?: number; total?: number;
  coupon?: { code?: string };
  gift?: { wrap?: boolean; message?: string; from?: string; hidePrices?: boolean };
  payment?: { method?: string; status?: string; razorpayPaymentId?: string; advance?: { amount?: number; status?: string } };
  walletUsed?: number;
}

export const stitchText = (m?: Record<string, string>) => (m && Object.keys(m).length ? Object.entries(m).map(([k, v]) => `${k} ${v}"`).join("  ·  ") : undefined);
const sameState = (a: string, b: string) => !!a && !!b && norm(a) === norm(b);
/** Same state (or unknown) -> CGST + SGST; another state -> IGST. Without GST there is no split. */
export const isIntraState = (sellerState: string, buyerState: string) => !sellerState || !buyerState || sameState(sellerState, buyerState);

/** Builds the invoice snapshot for an order using the settings as they are right now. `categories` maps product id -> category (for HSN). */
export function buildInvoiceDoc(o: OrderLike, s: InvoiceSettings, categories: Record<string, string> = {}, issued = new Date()): InvoiceDoc {
  const gst = gstActive(s);
  const buyerState = o.address?.state ?? "";
  const intraState = !gst || isIntraState(s.state, buyerState); // with no state known, treat as same state
  const items = o.items ?? [];
  const gross = items.reduce((n, i) => n + (i.price ?? 0) * (i.quantity ?? 0), 0);
  const totalDiscount = Math.max(0, o.discount ?? 0);

  // the coupon discount is shared between the items in proportion to what each costs
  let left = r2(totalDiscount);
  const lines: InvoiceLine[] = items.map((i, idx) => {
    const lineGross = (i.price ?? 0) * (i.quantity ?? 0);
    const share = idx === items.length - 1 ? left : Math.min(left, r2(gross > 0 ? (totalDiscount * lineGross) / gross : 0));
    left = r2(left - share);
    const pid = String(i.product ?? "");
    return {
      kind: "item", desc: i.name ?? "Item", sub: [i.size && `Size ${i.size}`, i.color].filter(Boolean).join(" · ") || undefined,
      stitch: stitchText(i.stitch?.measurements), hsn: gst ? hsnFor(categories[pid], s) : undefined,
      qty: i.quantity ?? 1, rate: i.price ?? 0, discount: share, gstRate: gst ? slabRate(i.price ?? 0, s.gstSlabs) : 0,
      taxable: 0, cgst: 0, sgst: 0, igst: 0, amount: 0,
    };
  });
  const charge = (desc: string, amt?: number) => {
    if (!amt || amt <= 0) return;
    lines.push({ kind: "charge", desc, hsn: gst ? "9965" : undefined, qty: 1, rate: amt, discount: 0, gstRate: gst ? s.otherChargesGstRate : 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, amount: 0 });
  };
  charge("Delivery charges", o.shipping);
  charge("Gift wrap", o.giftFee);
  charge("Custom stitching charges", o.stitchingFee);

  const pay = o.payment ?? {};
  const doc: InvoiceDoc = {
    title: gst ? "TAX INVOICE" : "INVOICE", gst,
    seller: { name: s.businessName, gstin: gst ? s.gstin.trim().toUpperCase() : undefined, address: s.address, state: s.state, phone: s.phone, email: s.email, logo: s.logo || undefined },
    buyer: {
      name: o.customer?.name || o.address?.name || "", email: o.customer?.email ?? "", phone: o.customer?.phone ?? "",
      address: { name: o.address?.name ?? "", phone: o.address?.phone ?? "", line1: o.address?.line1 ?? "", line2: o.address?.line2 || undefined, city: o.address?.city ?? "", state: buyerState, pincode: o.address?.pincode ?? "" },
    },
    placeOfSupply: buyerState, intraState,
    date: issued.toISOString(), orderNumber: o.orderNumber, orderDate: new Date(o.createdAt).toISOString(),
    lines, totals: { gross: 0, discount: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, total: 0 },
    coupon: o.coupon?.code || undefined,
    payment: {
      method: pay.method === "cod" ? "Cash on Delivery" : pay.method === "wallet" ? "Store wallet" : "Online (Razorpay)",
      status: pay.status ?? "pending", ref: pay.razorpayPaymentId || undefined,
      walletUsed: o.walletUsed || undefined, advance: pay.advance?.status === "paid" ? pay.advance.amount : undefined,
    },
    gift: o.gift && (o.gift.wrap || o.gift.message) ? { message: o.gift.message || undefined, from: o.gift.from || undefined, wrap: !!o.gift.wrap } : undefined,
    hidePrices: !!o.gift?.hidePrices,
    footerText: s.footerText, terms: s.terms, signLabel: s.signLabel,
  };
  return finalizeDoc(doc);
}

/* ------------------------------------------------------------------ numbering */
/** Financial year label for a date in India (April to March): 2025-26 -> "2526". */
export function fyLabel(d: Date): string {
  const ist = new Date(d.getTime() + 5.5 * 3600_000);
  const y = ist.getUTCFullYear(), m = ist.getUTCMonth();
  const start = m >= 3 ? y : y - 1;
  return `${String(start).slice(2)}${String(start + 1).slice(2)}`;
}
export const counterKey = (s: Pick<InvoiceSettings, "prefix" | "financialYear">, d: Date) => `invoice-seq:${s.prefix.trim().toUpperCase()}:${s.financialYear ? fyLabel(d) : "all"}`;
export const formatInvoiceNumber = (s: Pick<InvoiceSettings, "prefix" | "financialYear" | "padding">, d: Date, seq: number) => {
  const parts = [s.prefix.trim().toUpperCase()].filter(Boolean);
  if (s.financialYear) parts.push(fyLabel(d));
  parts.push(String(seq).padStart(Math.min(8, Math.max(1, s.padding)), "0"));
  return parts.join("/");
};
export const invoiceFileName = (number: string) => `Invoice-${number.replace(/[^A-Za-z0-9._-]+/g, "-")}.pdf`;

/* ------------------------------------------------------------------ amount in words (Indian system) */
const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
const below100 = (n: number) => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? " " + ONES[n % 10] : ""}`);
const below1000 = (n: number) => (n >= 100 ? `${ONES[Math.floor(n / 100)]} Hundred${n % 100 ? " " + below100(n % 100) : ""}` : below100(n));
export function rupeesInWords(amount: number): string {
  const rupees = Math.floor(Math.round(amount * 100) / 100);
  const paise = Math.round((amount - rupees) * 100);
  if (rupees === 0 && paise === 0) return "Zero Rupees Only";
  const parts: string[] = [];
  const crore = Math.floor(rupees / 10_000_000), lakh = Math.floor((rupees % 10_000_000) / 100_000), thou = Math.floor((rupees % 100_000) / 1000), rest = rupees % 1000;
  if (crore) parts.push(`${below1000(crore)} Crore`);
  if (lakh) parts.push(`${below100(lakh)} Lakh`);
  if (thou) parts.push(`${below100(thou)} Thousand`);
  if (rest) parts.push(below1000(rest));
  let out = parts.length ? `${parts.join(" ")} Rupees` : "";
  if (paise) out += `${out ? " and " : ""}${below100(paise)} Paise`;
  return `${out} Only`;
}