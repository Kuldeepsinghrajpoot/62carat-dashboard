import { defineConfig } from "prisma/config";

// The database address comes from DATABASE_URL (see .env.example). Used by `prisma migrate` and `prisma studio`.
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url: process.env.DATABASE_URL ?? "postgresql://postgres:postgres@localhost:5432/carat" },
});
