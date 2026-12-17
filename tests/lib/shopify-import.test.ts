import { describe, expect, it } from "vitest";
import { parseCsv } from "@/lib/bulk";
import { groupByHandle, htmlToText, looksLikeShopify, shopifyGroupToProduct, shopifyRows } from "@/lib/shopify-import";
import { allowedImageUrl } from "@/lib/shopify-fetch";

const csv = [
  "Handle,Title,Body (HTML),Vendor,Type,Tags,Published,Option1 Name,Option1 Value,Variant Inventory Qty,Variant Price,Variant Compare At Price,Image Src,Image Position,Status",
  "rings,Stack Rings,<p>Three thin <b>rings</b> for gifting.</p>,V,Rings,\"a, B\",TRUE,Size,Small,6,799,999,https://cdn.shopify.com/s/files/1/a.jpg?v=1,1,active",
  "rings,,,,,,,Size,Large,5,849,,https://cdn.shopify.com/s/files/1/b.jpg?v=1,2,",
  "draft,Draft one,<p>Not ready for sale yet.</p>,V,Rings,,FALSE,Title,Default Title,1,100,,,,draft",
].join("\n");

describe("Shopify import parsing", () => {
  const table = parseCsv(csv);
  it("recognises a Shopify export", () => { expect(looksLikeShopify(table[0])).toBe(true); expect(looksLikeShopify(["name", "price"])).toBe(false); });
  it("groups variant rows under one handle", () => { expect(groupByHandle(shopifyRows(table)).map((g) => g.length)).toEqual([2, 1]); });
  it("maps sizes, price, compare-at price, tags, pictures", () => {
    const r = shopifyGroupToProduct(groupByHandle(shopifyRows(table))[0]);
    expect(r.ok?.input.sizes).toEqual([{ label: "Small", qty: 6 }, { label: "Large", qty: 5 }]);
    expect(r.ok?.input.price).toBe(799);
    expect(r.ok?.input.mrp).toBe(999);
    expect(r.ok?.input.tags).toEqual(["a", "b"]);
    expect(r.ok?.imageUrls).toHaveLength(2);
  });
  it("skips drafts unless asked", () => {
    const g = groupByHandle(shopifyRows(table))[1];
    expect(shopifyGroupToProduct(g).skip).toMatch(/Draft/);
    expect(shopifyGroupToProduct(g, { includeDrafts: true }).ok).toBeTruthy();
  });
  it("turns HTML into text", () => { expect(htmlToText("<p>A &amp; B</p><ul><li>x</li></ul>")).toBe("A & B\n• x"); });
  it("only downloads pictures from Shopify hosts", () => {
    expect(allowedImageUrl("https://cdn.shopify.com/s/files/1/a.jpg")).toBeTruthy();
    expect(allowedImageUrl("http://cdn.shopify.com/a.jpg")).toBeNull();
    expect(allowedImageUrl("https://evil.example.com/a.jpg")).toBeNull();
    expect(allowedImageUrl("https://cdn.shopify.com.evil.com/a.jpg")).toBeNull();
    expect(allowedImageUrl("http://169.254.169.254/latest")).toBeNull();
  });
});
