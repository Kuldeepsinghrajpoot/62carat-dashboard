import { connectDB, prisma } from "./db";
import { cartDoc, isId, productDoc, productInclude } from "./db-map";
import { HttpError } from "./api-helpers";
import { unitsOf } from "./repo";
import { getCartLines } from "./repo-shop";

const MAX_PER_LINE = 10;


async function loadProduct(productId: string) {
  if (!isId(productId)) throw new HttpError("Product not found.", 404);
  await connectDB();
  const row = await prisma.product.findUnique({ where: { id: productId }, include: productInclude });
  if (!row) throw new HttpError("This product is no longer available.", 404);
  return productDoc(row);
}

type CartItem = { product: string; size?: string; color?: string; quantity: number; addedAt?: Date | string };

/** The customer's cart lines (empty when they have no cart yet). */
async function loadItems(userId: string): Promise<CartItem[]> {
  const row = await prisma.cart.findUnique({ where: { userId } });
  return row ? (cartDoc(row).items as CartItem[]) : [];
}
/** Saves the cart lines (creates the cart on first use). */
async function saveItems(userId: string, items: CartItem[]) {
  const data = items.map((i) => ({ product: String(i.product), size: i.size || undefined, color: i.color || undefined, quantity: i.quantity, addedAt: new Date(i.addedAt ?? Date.now()).toISOString() }));
  await prisma.cart.upsert({ where: { userId }, create: { userId, items: data }, update: { items: data } });
}

/** Units that can be bought for this exact size (or the whole product when it has no sizes). */
function stockFor(p: any, size?: string) {
  const sizes: { label: string; qty: number }[] = Array.isArray(p.sizes) ? p.sizes : [];
  if (sizes.length === 0) return unitsOf(p);
  if (!size) throw new HttpError("Please choose a size.", 400);
  const s = sizes.find((x) => x.label === size);
  if (!s) throw new HttpError(`Size ${size} is not available for ${p.name}.`, 400);
  return s.qty;
}

const same = (i: any, productId: string, size?: string, color?: string) =>
  String(i.product) === productId && (i.size ?? "") === (size ?? "") && (i.color ?? "") === (color ?? "");

/** Adds to the customer's cart. Quantity is capped by what is in stock for that size. */
export async function addToCart(userId: string, productId: string, quantity = 1, size?: string, color?: string) {
  const p = await loadProduct(productId);
  const stock = stockFor(p, size);
  if (stock <= 0) throw new HttpError(`${p.name}${size ? ` (${size})` : ""} is sold out.`, 409);

  const items = await loadItems(userId);
  const line = items.find((i) => same(i, productId, size, color));
  const next = Math.min((line?.quantity ?? 0) + quantity, stock, MAX_PER_LINE);
  if (line) line.quantity = next;
  else items.push({ product: productId, size: size || undefined, color: color || undefined, quantity: next, addedAt: new Date() });
  await saveItems(userId, items);
  return getCartLines(userId);
}

export async function setCartQuantity(userId: string, productId: string, quantity: number, size?: string, color?: string) {
  const p = await loadProduct(productId);
  const items = await loadItems(userId);
  const line = items.find((i) => same(i, productId, size, color));
  if (!line) throw new HttpError("That item is not in your cart.", 404);
  line.quantity = Math.max(1, Math.min(quantity, stockFor(p, size) || 1, MAX_PER_LINE));
  await saveItems(userId, items);
  return getCartLines(userId);
}

export async function removeFromCart(userId: string, productId: string, size?: string, color?: string) {
  await connectDB();
  const row = await prisma.cart.findUnique({ where: { userId } });
  if (row) await saveItems(userId, (cartDoc(row).items as CartItem[]).filter((i) => !same(i, productId, size, color)));
  return getCartLines(userId);
}

export async function clearCart(userId: string) {
  await connectDB();
  await prisma.cart.updateMany({ where: { userId }, data: { items: [] } });
}

/** When a guest signs in, the items they already put in the bag move to their account. */
export async function mergeGuestCart(guestId: string, userId: string) {
  await connectDB();
  const guestItems = await loadItems(guestId);
  if (!guestItems.length) return;
  const items = await loadItems(userId);
  for (const it of guestItems) {
    const line = items.find((i) => same(i, String(it.product), it.size || undefined, it.color || undefined));
    if (line) line.quantity = Math.min(line.quantity + it.quantity, MAX_PER_LINE);
    else items.push({ product: it.product, size: it.size, color: it.color, quantity: it.quantity, addedAt: it.addedAt ?? new Date() });
  }
  await saveItems(userId, items);
  await prisma.cart.updateMany({ where: { userId: guestId }, data: { items: [] } });
}
