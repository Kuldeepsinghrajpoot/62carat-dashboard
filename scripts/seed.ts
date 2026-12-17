/* Sets up a fresh database.
 *   npm run seed         -> creates the first admin + sample products/banners (only if the tables are empty)
 *   npm run seed:admin   -> creates ONLY the admin (use this for a real, empty store)
 * Reads ADMIN_EMAIL / ADMIN_PASSWORD / ADMIN_NAME and DATABASE_URL from .env.local */
import bcrypt from "bcryptjs";
import { prisma } from "../src/lib/db";
import { productData } from "../src/lib/db-map";
import { banners, products } from "../src/lib/seed-data";

const adminOnly = process.argv.includes("--admin-only");

async function main() {
  const url = process.env.DATABASE_URL;
  const email = process.env.ADMIN_EMAIL?.toLowerCase().trim();
  const password = process.env.ADMIN_PASSWORD;
  if (!url) throw new Error("DATABASE_URL is missing in .env.local");
  if (!email || !password) throw new Error("Set ADMIN_EMAIL and ADMIN_PASSWORD in .env.local first");
  if (password.length < 8) throw new Error("ADMIN_PASSWORD must be at least 8 characters");

  await prisma.$connect();
  console.log("Connected to PostgreSQL");

  if (await prisma.admin.findUnique({ where: { email }, select: { id: true } })) {
    console.log(`Admin ${email} already exists (password unchanged)`);
  } else {
    await prisma.admin.create({ data: { name: (process.env.ADMIN_NAME || "Store owner").trim(), email, passwordHash: await bcrypt.hash(password, 10) } });
    console.log(`Created admin ${email}`);
  }

  if (!adminOnly) {
    if ((await prisma.product.count()) === 0) {
      for (const { id: _id, createdAt, ...p } of products) {
        await prisma.product.create({ data: productData({ ...p, quantity: p.sizes?.length ? p.sizes.reduce((n, s) => n + s.qty, 0) : (p.quantity ?? 0), createdAt: new Date(createdAt) }, "create") });
      }
      console.log(`Inserted ${products.length} sample products`);
    } else console.log("Products already exist, skipping sample products");

    if ((await prisma.banner.count()) === 0) {
      await prisma.banner.createMany({ data: banners.map(({ id: _id, ...b }) => b) });
      console.log(`Inserted ${banners.length} sample banners`);
    } else console.log("Banners already exist, skipping sample banners");

    if ((await prisma.announcement.count()) === 0) {
      await prisma.announcement.createMany({
        data: [
          { text: "🚚 Free delivery on orders above ₹999", active: true },
          { text: "✨ New festive collection is live", href: "/shop?sort=new", active: true },
          { text: "💬 Chat with us on WhatsApp for sizing help", active: true },
        ],
      });
      console.log("Inserted 3 sample top-bar messages");
    } else console.log("Top-bar messages already exist, skipping");
  }

  await prisma.$disconnect();
  console.log("Done.");
}

main().catch((e) => {
  console.error("\nSeed failed:", e.message);
  process.exit(1);
});
