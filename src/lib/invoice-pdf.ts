/* Draws an invoice as a real PDF (pdf-lib, no native parts, so it works on Vercel). Pure: gets the saved invoice in, returns the bytes. */
import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { rupeesInWords, type InvoiceDoc } from "./invoice-core";

const W = 595.28, H = 841.89, M = 36, CW = W - M * 2, BOTTOM = 70;
const INK = rgb(0.1, 0.1, 0.12), GREY = rgb(0.42, 0.42, 0.47), LINE = rgb(0.84, 0.84, 0.87), SOFT = rgb(0.955, 0.95, 0.96);

/** The standard PDF fonts only know Latin letters, so anything else is turned into the nearest safe character. */
export function safe(s: unknown): string {
  return String(s ?? "")
    .replace(/₹/g, "Rs.").replace(/[‘’‚]/g, "'").replace(/[“”„]/g, '"').replace(/[–—−]/g, "-").replace(/…/g, "...").replace(/[•·]/g, "-").replace(/[   ]/g, " ")
    .normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");
}
const money = (n: number) => `Rs. ${n.toLocaleString("en-IN", Number.isInteger(n) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const num = (n: number) => n.toLocaleString("en-IN", Number.isInteger(n) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dateText = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

function wrap(text: string, font: PDFFont, size: number, max: number): string[] {
  const out: string[] = [];
  for (const para of String(text ?? "").split(/\r?\n/).map(safe)) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= max) { line = next; continue; }
      if (line) out.push(line);
      let w = word;
      while (font.widthOfTextAtSize(w, size) > max && w.length > 1) { // a very long word: cut it
        let i = w.length - 1;
        while (i > 1 && font.widthOfTextAtSize(w.slice(0, i), size) > max) i--;
        out.push(w.slice(0, i)); w = w.slice(i);
      }
      line = w;
    }
    out.push(line);
  }
  return out;
}

export interface PdfInput {
  number: string;
  doc: InvoiceDoc;
  voided?: boolean;
  hidePrices?: boolean; // overrides doc.hidePrices (the dashboard can print a copy without prices)
  logoPng?: Uint8Array;
}

export async function renderInvoicePdf(inv: PdfInput): Promise<Uint8Array> {
  const d = inv.doc;
  const hide = inv.hidePrices ?? d.hidePrices;
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${d.title} ${inv.number}`); pdf.setAuthor(safe(d.seller.name)); pdf.setCreator("62carat dashboard");
  const reg = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let logo: Awaited<ReturnType<typeof pdf.embedPng>> | undefined;
  if (inv.logoPng) { try { logo = await pdf.embedPng(inv.logoPng); } catch { /* a bad logo never blocks the invoice */ } }

  let page: PDFPage = pdf.addPage([W, H]);
  let y = H - M;
  const text = (s: string, x: number, yy: number, o: { size?: number; font?: PDFFont; color?: ReturnType<typeof rgb>; right?: number } = {}) => {
    const size = o.size ?? 9, font = o.font ?? reg, t = safe(s);
    const px = o.right !== undefined ? o.right - font.widthOfTextAtSize(t, size) : x;
    page.drawText(t, { x: px, y: yy, size, font, color: o.color ?? INK });
  };
  const rule = (yy: number, c = LINE) => page.drawLine({ start: { x: M, y: yy }, end: { x: W - M, y: yy }, thickness: 0.6, color: c });
  const watermark = () => { if (inv.voided) page.drawText("CANCELLED", { x: 120, y: 300, size: 90, font: bold, color: rgb(0.9, 0.2, 0.2), opacity: 0.12, rotate: degrees(35) }); };
  const newPage = () => {
    page = pdf.addPage([W, H]); y = H - M; watermark();
    text(`${d.title}  ${inv.number}  (continued)`, M, y - 10, { size: 9, font: bold, color: GREY }); y -= 28;
  };
  const need = (h: number) => { if (y - h < BOTTOM) newPage(); };
  watermark();

  /* ---- header ---- */
  let left = M;
  if (logo) { const s = Math.min(46 / logo.height, 120 / logo.width); page.drawImage(logo, { x: M, y: y - logo.height * s, width: logo.width * s, height: logo.height * s }); left = M + logo.width * s + 10; }
  text(d.seller.name, left, y - 14, { size: 16, font: bold });
  let hy = y - 28;
  for (const l of wrap(d.seller.address, reg, 8.5, 250)) { text(l, left, hy, { size: 8.5, color: GREY }); hy -= 11; }
  text([d.seller.phone, d.seller.email].filter(Boolean).join("  |  "), left, hy, { size: 8.5, color: GREY }); hy -= 11;
  if (d.seller.gstin) { text(`GSTIN: ${d.seller.gstin}`, left, hy, { size: 9, font: bold }); hy -= 11; }
  text(d.title, 0, y - 14, { size: 17, font: bold, right: W - M });
  const meta: [string, string][] = [["Invoice no.", inv.number], ["Invoice date", dateText(d.date)], ["Order no.", d.orderNumber], ["Order date", dateText(d.orderDate)]];
  let my = y - 30;
  for (const [k, v] of meta) { text(k, 0, my, { size: 8.5, color: GREY, right: W - M - 110 }); text(v, 0, my, { size: 9, font: bold, right: W - M }); my -= 12; }
  y = Math.min(hy, my) - 8; rule(y); y -= 16;

  /* ---- bill to / ship to ---- */
  const a = d.buyer.address;
  const shipLines = [a.name, [a.line1, a.line2].filter(Boolean).join(", "), `${a.city}, ${a.state} ${a.pincode}`, a.phone && `Phone: ${a.phone}`].filter(Boolean) as string[];
  const billLines = [d.buyer.name, d.buyer.email && !d.buyer.email.endsWith("@guest.invalid") ? d.buyer.email : "", d.buyer.phone && `Phone: ${d.buyer.phone}`].filter(Boolean) as string[];
  const colW = CW / 2 - 10;
  text("BILLED TO", M, y, { size: 8, font: bold, color: GREY }); text("SHIP TO", M + CW / 2 + 10, y, { size: 8, font: bold, color: GREY });
  let by = y - 12, sy = y - 12;
  billLines.forEach((l, i) => wrap(l, i === 0 ? bold : reg, 9.5, colW).forEach((x) => { text(x, M, by, { size: 9.5, font: i === 0 ? bold : reg }); by -= 12; }));
  shipLines.forEach((l, i) => wrap(l, i === 0 ? bold : reg, 9.5, colW).forEach((x) => { text(x, M + CW / 2 + 10, sy, { size: 9.5, font: i === 0 ? bold : reg }); sy -= 12; }));
  y = Math.min(by, sy);
  if (d.gst && d.placeOfSupply) { text(`Place of supply: ${d.placeOfSupply}`, M, y - 2, { size: 8.5, color: GREY }); y -= 14; }
  y -= 6;

  /* ---- table ---- */
  type Col = { key: string; label: string; w: number; right: boolean };
  const cols: Col[] = hide
    ? [{ key: "n", label: "#", w: 22, right: false }, { key: "desc", label: "Item", w: 0, right: false }, { key: "qty", label: "Qty", w: 40, right: true }]
    : d.gst
      ? [{ key: "n", label: "#", w: 18, right: false }, { key: "desc", label: "Description", w: 0, right: false }, { key: "hsn", label: "HSN", w: 40, right: false }, { key: "qty", label: "Qty", w: 26, right: true }, { key: "rate", label: "Rate", w: 50, right: true }, { key: "taxable", label: "Taxable", w: 58, right: true }, { key: "gst", label: "GST", w: 30, right: true }, { key: "tax", label: "Tax", w: 50, right: true }, { key: "amount", label: "Amount (Rs.)", w: 66, right: true }]
      : [{ key: "n", label: "#", w: 22, right: false }, { key: "desc", label: "Description", w: 0, right: false }, { key: "qty", label: "Qty", w: 34, right: true }, { key: "rate", label: "Rate", w: 70, right: true }, { key: "disc", label: "Discount", w: 66, right: true }, { key: "amount", label: "Amount (Rs.)", w: 86, right: true }];
  const fixed = cols.reduce((n, c) => n + c.w, 0);
  cols.find((c) => c.key === "desc")!.w = CW - fixed;
  const xs: number[] = []; { let x = M; for (const c of cols) { xs.push(x); x += c.w; } }
  const cell = (c: Col, i: number, s: string, yy: number, o: { size?: number; font?: PDFFont; color?: ReturnType<typeof rgb> } = {}) =>
    c.right ? text(s, 0, yy, { ...o, right: xs[i] + c.w - 4 }) : text(s, xs[i] + 4, yy, o);
  const header = () => {
    page.drawRectangle({ x: M, y: y - 16, width: CW, height: 18, color: SOFT });
    cols.forEach((c, i) => cell(c, i, c.label, y - 11, { size: 8, font: bold, color: GREY })); y -= 20;
  };
  header();
  d.lines.forEach((l, idx) => {
    const descW = cols.find((c) => c.key === "desc")!.w - 8;
    const descLines = wrap(l.desc, bold, 9, descW);
    const subs = [l.sub && wrap(l.sub, reg, 8, descW), l.stitch && wrap(`Stitching: ${l.stitch}`, reg, 8, descW)].flat().filter(Boolean) as string[];
    const rowH = descLines.length * 11 + subs.length * 10 + 8;
    if (y - rowH < BOTTOM) { newPage(); header(); }
    const top = y - 11;
    cols.forEach((c, i) => {
      const v: Record<string, string> = {
        n: String(idx + 1), hsn: l.hsn ?? "", qty: String(l.qty), rate: num(l.rate), disc: l.discount ? `-${num(l.discount)}` : "-",
        taxable: num(l.taxable), gst: l.gstRate ? `${l.gstRate}%` : "-", tax: num(l.cgst + l.sgst + l.igst), amount: num(l.amount),
      };
      if (c.key !== "desc") cell(c, i, v[c.key] ?? "", top, { size: 9, font: c.key === "amount" ? bold : reg });
    });
    let ty = top;
    descLines.forEach((t) => { text(t, xs[1] + 4, ty, { size: 9, font: bold }); ty -= 11; });
    subs.forEach((t) => { text(t, xs[1] + 4, ty + 1, { size: 8, color: GREY }); ty -= 10; });
    y -= rowH; rule(y + 2);
  });
  y -= 10;

  /* ---- totals ---- */
  if (!hide) {
    const rows: [string, string, boolean?][] = [];
    if (d.gst) {
      rows.push(["Total value", money(d.totals.gross)]);
      if (d.totals.discount) rows.push([d.coupon ? `Discount (${d.coupon})` : "Discount", `-${money(d.totals.discount)}`]);
      rows.push(["Taxable value", money(d.totals.taxable)]);
      if (d.intraState) { rows.push(["CGST", money(d.totals.cgst)]); rows.push(["SGST", money(d.totals.sgst)]); } else rows.push(["IGST", money(d.totals.igst)]);
    } else {
      rows.push(["Total value", money(d.totals.gross)]);
      if (d.totals.discount) rows.push([d.coupon ? `Discount (${d.coupon})` : "Discount", `-${money(d.totals.discount)}`]);
    }
    need(rows.length * 14 + 60);
    const tx = W - M - 200;
    for (const [k, v] of rows) { text(k, tx, y, { size: 9, color: GREY }); text(v, 0, y, { size: 9, right: W - M }); y -= 14; }
    y -= 6;
    page.drawRectangle({ x: tx - 6, y: y - 6, width: 206, height: 22, color: SOFT });
    text(d.gst ? "Invoice total" : "Total", tx, y, { size: 11, font: bold }); text(money(d.totals.total), 0, y, { size: 11, font: bold, right: W - M }); y -= 22;
    for (const l of wrap(`Amount in words: ${rupeesInWords(d.totals.total)}`, reg, 8.5, CW)) { text(l, M, y, { size: 8.5, color: GREY }); y -= 11; }
  } else {
    need(30);
    text("Gift invoice - prices are not shown.", M, y, { size: 9, font: bold, color: GREY }); y -= 16;
  }

  /* ---- payment, gift, notes ---- */
  y -= 6;
  const note = (label: string, body: string) => {
    const ls = wrap(body, reg, 8.5, CW - 70);
    need(ls.length * 11 + 6);
    text(label, M, y, { size: 8.5, font: bold }); ls.forEach((l) => { text(l, M + 70, y, { size: 8.5 }); y -= 11; }); y -= 2;
  };
  if (!hide) {
    const p = d.payment;
    note("Payment", [p.method, p.status === "paid" ? "Paid" : p.status === "refunded" ? "Refunded" : p.method === "Cash on Delivery" ? "Pay on delivery" : "Not yet paid", p.advance ? `Advance paid ${money(p.advance)}` : "", p.walletUsed ? `Wallet used ${money(p.walletUsed)}` : "", p.ref ? `Ref ${p.ref}` : ""].filter(Boolean).join("  |  "));
  }
  if (d.gift?.message) note("Gift message", `${d.gift.message}${d.gift.from ? `  - ${d.gift.from}` : ""}`);
  if (d.notes) note("Note", d.notes);
  if (d.terms) note("Terms", d.terms);
  if (d.footerText) { need(24); y -= 4; const ft = safe(d.footerText); text(ft, W / 2 - bold.widthOfTextAtSize(ft, 9) / 2, y, { size: 9, font: bold, color: GREY }); y -= 6; }

  need(50);
  y -= 6;
  text(`For ${d.seller.name}`, 0, y, { size: 9, right: W - M }); y -= 34;
  rule(y + 10); text(d.signLabel || "Authorised signatory", 0, y, { size: 8.5, color: GREY, right: W - M }); y -= 14;
  text("This is a computer generated invoice.", M, y + 14, { size: 7.5, color: GREY });

  return pdf.save();
}

/** Joins several PDFs into one (for the bulk download). */
export async function mergePdfs(parts: Uint8Array[]): Promise<Uint8Array> {
  const out = await PDFDocument.create();
  for (const p of parts) {
    const src = await PDFDocument.load(p);
    (await out.copyPages(src, src.getPageIndices())).forEach((pg) => out.addPage(pg));
  }
  return out.save();
}