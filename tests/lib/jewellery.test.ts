import { describe, expect, it } from "vitest";
import { DEFAULT_SIZE_GUIDES } from "@/lib/size-guide-defaults";
import { CARE_ICONS, validCareIcons } from "@/lib/extras";
import { TEMPLATE_CSV, parseCsv, rowToProduct, tableToRows } from "@/lib/bulk";
import { products as seedProducts } from "@/lib/seed-data";
import { DEFAULT_INVOICE_SETTINGS } from "@/lib/invoice-core";
import { DEFAULT_RULES } from "@/lib/rules";

describe("62carat jewellery defaults", () => {
  it("starter size guides are ring, bangle and necklace charts with unique slugs", () => {
    expect(DEFAULT_SIZE_GUIDES.map((g) => g.slug)).toEqual(["ring", "bangle", "necklace"]);
    for (const g of DEFAULT_SIZE_GUIDES) for (const r of g.rows) expect(r).toHaveLength(g.columns.length);
  });

  it("ring chart: circumference is pi x diameter; bangle chart: 1 inch = 25.4 mm", () => {
    const ring = DEFAULT_SIZE_GUIDES.find((g) => g.slug === "ring")!;
    for (const [d, c] of ring.rows) expect(Math.abs(Number(c) - Math.PI * Number(d))).toBeLessThan(0.06);
    const bangle = DEFAULT_SIZE_GUIDES.find((g) => g.slug === "bangle")!;
    for (const [inch, mm] of bangle.rows) expect(Math.abs(Number(mm) - Number(inch) * 25.4)).toBeLessThan(0.06);
  });

  it("care icons: unique keys, all in the material or care group, and only known keys are saved", () => {
    const keys = CARE_ICONS.map((c) => c.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(CARE_ICONS.every((c) => c.group === "material" || c.group === "care")).toBe(true);
    expect(validCareIcons(["goldplated", "keepdry", "cotton", "handwash", 5])).toEqual(["goldplated", "keepdry"]); // old clothing keys are dropped
  });

  it("the bulk upload template (jewellery columns) parses into valid products", () => {
    const rows = tableToRows(parseCsv(TEMPLATE_CSV));
    expect(rows).toHaveLength(2);
    const [earrings, rings] = rows.map((r) => rowToProduct(r));
    expect(earrings.error).toBeUndefined();
    expect(earrings.input).toMatchObject({ type: "jewellery", category: "Earrings", fabric: "Brass with glass pearls", fit: "Gold plated", washCare: expect.stringContaining("Keep dry") });
    expect(earrings.input?.units).toBe(24);
    expect(rings.error).toBeUndefined();
    expect(rings.input?.sizes).toEqual([{ label: "Small", qty: 6 }, { label: "Medium", qty: 8 }, { label: "Large", qty: 5 }]);
  });

  it("the friendly column names Material, Finish and Care instructions are understood", () => {
    const rows = tableToRows([["Name", "Collection", "Price", "Units", "Material", "Finish", "Care instructions", "Description"], ["Test Ring", "Rings", "500", "3", "Brass", "Rhodium plated", "Keep dry", "A simple test ring for the column names."]]);
    const p = rowToProduct(rows[0]).input;
    expect(p).toMatchObject({ fabric: "Brass", fit: "Rhodium plated", washCare: "Keep dry" });
  });

  it("sample products are sellable: price not above MRP, in stock, unique slugs, jewellery type", () => {
    expect(new Set(seedProducts.map((p) => p.slug)).size).toBe(seedProducts.length);
    for (const p of seedProducts) {
      expect(p.type).toBe("jewellery");
      expect(p.price).toBeLessThanOrEqual(p.mrp ?? p.price);
      const stock = p.sizes?.length ? p.sizes.reduce((n, s) => n + s.qty, 0) : p.quantity ?? 0;
      expect(stock).toBeGreaterThan(0);
      expect(p.art.kind).toBe("gem");
      expect(validCareIcons(p.careIcons)).toEqual(p.careIcons);
    }
  });

  it("invoice defaults are not the clothing ones (HSN 6204, 5% / 18% slabs)", () => {
    expect(DEFAULT_INVOICE_SETTINGS.businessName).toBe("62carat");
    expect(DEFAULT_INVOICE_SETTINGS.defaultHsn).toBe("7117");
    expect(DEFAULT_INVOICE_SETTINGS.gstSlabs).toEqual([{ upTo: null, rate: 3 }]);
    expect(DEFAULT_INVOICE_SETTINGS.gstEnabled).toBe(false); // stays off until a GSTIN is entered
  });

  it("clothing-only store rules are off: no size recommender, no custom stitching, small parcel", () => {
    expect(DEFAULT_RULES.sizeAdvisor.enabled).toBe(false);
    expect(DEFAULT_RULES.stitching.enabled).toBe(false);
    expect(DEFAULT_RULES.shipment.weightKg).toBeLessThanOrEqual(0.5);
  });
});
