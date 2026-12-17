import { PrismaClient } from "@/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

/* One PostgreSQL connection pool for the whole app (survives hot reloads and serverless invocations).
   Set DATABASE_URL, e.g. postgresql://user:password@host:5432/dbname?sslmode=require */
declare global {
  var __prisma: PrismaClient | undefined;
}

function create() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set. Copy .env.example to .env.local and add your PostgreSQL connection string.");
  return new PrismaClient({ adapter: new PrismaPg({ connectionString, max: Number(process.env.DATABASE_POOL_MAX) || 5 }) });
}

export function getPrisma(): PrismaClient {
  return (globalThis.__prisma ??= create());
}

/** The Prisma client. Created on first use, so importing this file never needs the database. */
export const prisma: PrismaClient = new Proxy({} as PrismaClient, {
  get(_t, key) {
    const client = getPrisma();
    const v = Reflect.get(client, key);
    return typeof v === "function" ? v.bind(client) : v;
  },
});

/** Kept so existing `await connectDB()` calls still work: Prisma connects by itself on the first query. */
export async function connectDB() {
  return getPrisma();
}
