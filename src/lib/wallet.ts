import { connectDB } from "./db";
import { prisma } from "./db";
import { Prisma } from "@/generated/prisma/client";
import type { WalletTxn } from "./types";


type Meta = { type: WalletTxn["type"]; note?: string; order?: string; returnRequest?: string; by?: string };

const txnMeta = (m: Meta) => ({ type: m.type, note: m.note, orderId: m.order, returnRequestId: m.returnRequest, by: m.by });

/** Adds store credit. Returns the new balance. */
export async function creditWallet(userId: string, amount: number, meta: Meta): Promise<number> {
  if (!(amount > 0)) throw new Error("Credit must be more than zero.");
  await connectDB();
  let u: { walletBalance: number };
  try {
    u = await prisma.user.update({ where: { id: userId }, data: { walletBalance: { increment: amount } }, select: { walletBalance: true } });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2025") throw new Error("Customer not found.");
    throw e;
  }
  await prisma.walletTxn.create({ data: { userId, amount, balanceAfter: u.walletBalance, ...txnMeta(meta) } });
  return u.walletBalance;
}

/** Takes store credit — atomically, so two checkouts at once can never spend the same money twice. Returns false when the balance is too low. */
export async function debitWallet(userId: string, amount: number, meta: Meta): Promise<boolean> {
  if (!(amount > 0)) return true;
  await connectDB();
  // guarded atomic decrement: only succeeds while the balance covers the amount
  const r = await prisma.user.updateMany({ where: { id: userId, walletBalance: { gte: amount } }, data: { walletBalance: { decrement: amount } } });
  if (r.count !== 1) return false;
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { walletBalance: true } });
  await prisma.walletTxn.create({ data: { userId, amount: -amount, balanceAfter: u?.walletBalance ?? 0, ...txnMeta(meta) } });
  return true;
}

export async function getWallet(userId: string, limit = 50): Promise<{ balance: number; txns: WalletTxn[] }> {
  await connectDB();
  const [u, txns] = await Promise.all([prisma.user.findUnique({ where: { id: userId }, select: { walletBalance: true } }), prisma.walletTxn.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: limit })]);
  return {
    balance: Math.max(0, u?.walletBalance ?? 0),
    txns: txns.map((t) => ({ id: String(t.id), amount: t.amount, balanceAfter: t.balanceAfter, type: t.type as WalletTxn["type"], note: t.note || undefined, createdAt: new Date(t.createdAt).toISOString() })),
  };
}
