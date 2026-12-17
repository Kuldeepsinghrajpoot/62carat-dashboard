import type { Banner, ColorOpt, Product, SizeStock } from "./types";

/* Sample catalogue used ONLY by the seed script (npm run seed) so a fresh store does not look empty.
   Delete these from Admin → Jewellery whenever you add your own pieces. The live website reads everything from MongoDB. */

const day = (n: number) => new Date(Date.now() - n * 86400000).toISOString();
const palette: Record<string, ColorOpt> = {
  gold: { name: "Gold", hex: "#d4a935" }, rosegold: { name: "Rose Gold", hex: "#e0a899" }, silver: { name: "Silver", hex: "#c0c0c0" },
  antique: { name: "Antique Gold", hex: "#a67c00" }, black: { name: "Black Metal", hex: "#2b2b2b" }, pearl: { name: "Pearl White", hex: "#f5efe6" }, ruby: { name: "Ruby Red", hex: "#9b111e" },
};

/** Rings and bangles have sizes; everything else is sold by the piece (quantity). */
interface Row { name: string; category: string; price: number; mrp: number; hue: number; colors: string[]; material: string; finish: string; occasion: string; badges?: string[]; featured?: boolean; sizes?: SizeStock[]; quantity?: number; views: number; age: number }

const rows: Row[] = [
  { name: "Gold Plated Pearl Drop Earrings", category: "Earrings", price: 799, mrp: 1299, hue: 42, colors: ["gold", "pearl"], material: "Brass with glass pearls", finish: "Gold plated", occasion: "Party", badges: ["Best Seller"], featured: true, quantity: 24, views: 420, age: 3 },
  { name: "Oxidised Silver Jhumka Earrings", category: "Earrings", price: 599, mrp: 999, hue: 220, colors: ["silver", "black"], material: "Alloy", finish: "Oxidised", occasion: "Festive", quantity: 30, views: 310, age: 6 },
  { name: "Rose Gold Zircon Stud Earrings", category: "Earrings", price: 499, mrp: 799, hue: 15, colors: ["rosegold"], material: "Stainless steel with cubic zirconia", finish: "Rose gold plated", occasion: "Daily wear", badges: ["New"], quantity: 40, views: 260, age: 1 },
  { name: "Layered Pearl Necklace", category: "Necklaces", price: 1199, mrp: 1899, hue: 38, colors: ["gold", "pearl"], material: "Brass chain with glass pearls", finish: "Gold plated", occasion: "Wedding", badges: ["Trending"], quantity: 12, views: 280, age: 9 },
  { name: "Kundan Choker Necklace Set", category: "Necklaces", price: 2499, mrp: 3999, hue: 350, colors: ["antique", "ruby"], material: "Alloy with kundan-style stones", finish: "Antique gold", occasion: "Wedding", badges: ["Best Seller"], featured: true, quantity: 8, views: 330, age: 4 },
  { name: "Minimal Chain Pendant", category: "Necklaces", price: 899, mrp: 1399, hue: 45, colors: ["gold", "silver"], material: "Stainless steel", finish: "Gold plated", occasion: "Daily wear", quantity: 20, views: 190, age: 12 },
  { name: "Adjustable Solitaire Ring", category: "Rings", price: 699, mrp: 1099, hue: 200, colors: ["silver", "gold"], material: "Brass with cubic zirconia", finish: "Rhodium plated", occasion: "Gifting", badges: ["New"], sizes: [{ label: "Adjustable", qty: 18 }], views: 240, age: 2 },
  { name: "Stackable Ring Set of 3", category: "Rings", price: 799, mrp: 1299, hue: 40, colors: ["gold"], material: "Stainless steel", finish: "Gold plated", occasion: "Gifting", sizes: [{ label: "Small", qty: 6 }, { label: "Medium", qty: 8 }, { label: "Large", qty: 5 }], views: 150, age: 5 },
  { name: "Pearl Charm Bracelet", category: "Bracelets", price: 999, mrp: 1599, hue: 330, colors: ["gold", "pearl"], material: "Brass with glass pearls", finish: "Gold plated", occasion: "Party", badges: ["Deal"], quantity: 15, views: 210, age: 8 },
  { name: "Twisted Gold Bangle Pair", category: "Bangles", price: 1299, mrp: 1999, hue: 46, colors: ["gold", "antique"], material: "Brass", finish: "Gold plated", occasion: "Festive", featured: true, sizes: [{ label: "2.4", qty: 5 }, { label: "2.6", qty: 6 }, { label: "2.8", qty: 4 }], views: 230, age: 7 },
  { name: "Anklet with Tiny Bells", category: "Anklets", price: 649, mrp: 999, hue: 210, colors: ["silver", "gold"], material: "Alloy", finish: "Silver plated", occasion: "Daily wear", badges: ["Deal"], quantity: 22, views: 120, age: 15 },
  { name: "Festive Gift Box Combo", category: "Gift Sets", price: 1799, mrp: 2799, hue: 340, colors: ["gold", "ruby"], material: "Earrings, necklace and bracelet in a gift box", finish: "Gold plated", occasion: "Gifting", featured: true, quantity: 10, views: 170, age: 10 },
];

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

export const products: Product[] = rows.map((r, i) => ({
  id: `jw-${String(i + 1).padStart(3, "0")}`, slug: slugify(r.name), type: "jewellery", name: r.name, brand: "", price: r.price, mrp: r.mrp,
  stock: "in-stock", category: r.category, tags: [],
  specs: { Material: r.material, Finish: r.finish }, highlights: [r.material, `${r.finish} finish`, `Perfect for ${r.occasion.toLowerCase()}`],
  description: `${r.name} with a ${r.finish.toLowerCase()} finish. Made from ${r.material.toLowerCase()}, light to wear and easy to style for ${r.occasion.toLowerCase()} moments. Replace this sample text with your own description.`,
  featured: !!r.featured, views: r.views, createdAt: day(r.age),
  art: { kind: "gem", tone: "silver", hue: r.hue },
  sizes: r.sizes, quantity: r.sizes ? undefined : r.quantity ?? 10, colors: r.colors.map((c) => palette[c]), fabric: r.material, fit: r.finish, occasion: r.occasion,
  washCare: "Keep dry. Avoid perfume, sprays and water. Wipe gently with a soft cloth and store in the pouch.",
  careIcons: ["keepdry", "noperfume", "pouch"], badges: r.badges ?? [],
}));

export const banners: Banner[] = [
  { id: "bn-1", title: "Festive edit — up to 40% off", subtitle: "Earrings, necklaces and bangles for every celebration.", cta: "Shop the sale", href: "/shop?sort=discount", theme: "blue", active: true },
];
