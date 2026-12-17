# 62carat Dashboard (admin panel)

Admin panel for the **62carat** jewellery store. It is the QRtoPrint-style dashboard you already use for The Aaruh, adapted for jewellery:
same layout, same features (orders, returns, carts, customers, coupons, collections, banners, hero carousel, videos, reviews, wallet, invoices, Shiprocket, Razorpay, push notifications, insights, backups),
with the clothing-only parts replaced.

Next.js 16 · PostgreSQL (Prisma) · VPS media storage · Resend. Separate from the public 62carat website: both use the SAME PostgreSQL database, so use the same `DATABASE_URL`.

```bash
cp .env.example .env.local     # fill in DATABASE_URL, AUTH_SECRET, admin email + password, media directory ...
npm install                    # also runs `prisma generate`
npm run db:migrate -- --name init   # creates the tables (production: `npm run db:deploy`)
npm run seed:admin             # creates your admin only (or `npm run seed` for admin + 12 sample jewellery pieces)
npm run dev                    # http://localhost:3000   (use `npm run dev -- -p 3001` if the website runs locally too)
```

- `/` opens `/admin`; signed-out visitors go to `/login` (sign in, forgot / reset password).
- Deploy as its own project (e.g. `admin.62carat.com`). Set `NEXT_PUBLIC_DASHBOARD_URL` to that address and `NEXT_PUBLIC_SITE_URL` to the website address.

## What changed from the clothing version
| Clothing version | 62carat version |
|---|---|
| Clothing (menu, product type `clothing`) | **Jewellery** (menu `/admin/jewellery`, product type `jewellery`) |
| Fabric | **Material** (Brass, Sterling silver, Stainless steel ...) |
| Fit | **Plating / finish** (18k gold plated, Rose gold, Oxidised ...) |
| Wash care | **Care instructions** |
| Fabric & care icons (cotton, hand wash ...) | **Material & care icons** (gold plated, hypoallergenic, keep dry, avoid perfume ...) |
| Sizes S to XXXL, Kids age sizes | Sizes are optional: ring / bangle sizes or Free Size / Adjustable. Kids sizes removed |
| Size guides Women / Kids | Starter guides **Ring size**, **Bangle size**, **Necklace length** (edit in Size guides) |
| Size recommender (height / weight), custom stitching | Removed from the product form and Store rules (switched off) |
| Placeholder picture: a kurti | Placeholder picture: a ring with a stone |
| Invoice defaults: HSN 6204, GST 5% / 18% | HSN **7117**, GST **3%**, see the GST note below |
| Parcel default 0.5 kg, 25 x 20 x 5 cm | 0.25 kg, 15 x 12 x 5 cm (edit in Store rules) |

**The stored field names did not change** (so the same data format and tests keep working). For whoever builds the 62carat website, a product's fields mean:
`category` = collection, `fabric` = Material, `fit` = Plating / finish, `washCare` = Care instructions, `careIcons` = keys from `src/lib/extras.ts` (`CARE_ICONS`),
`colors` = metal / stone colours, `sizes` = optional ring / bangle sizes with stock (if there are no sizes, `quantity` is the stock).

## GST and HSN (please check with your CA)
GST is switched OFF until you enter a GSTIN in Invoice settings. The starting values are HSN 7117 (imitation / fashion jewellery) and one 3% rate.
Real gold or silver jewellery uses HSN 7113, and published guides disagree on rates, so confirm both for what you actually sell and edit them in **Invoice settings** (per-category HSN codes are supported).

## Logo and icons
`public/logo-mark.png`, `public/logo.png`, `public/icons/*`, `public/splash/*` and the favicon are **simple placeholders** ("62 CARAT" in gold). Replace them with the real 62carat logo files (same file names and sizes).
In **Settings → Appearance** the colour can be switched (there is a Gold option).

## Running on your own server (DigitalOcean) instead of Vercel
- `npm run build && npm start` behind Nginx, kept alive with PM2.
- Vercel runs the daily "ask for a review" job by itself. On your own server add a crontab line (use the same `CRON_SECRET` as in `.env.local`):
  `30 4 * * * curl -fsS -H "Authorization: Bearer YOUR_CRON_SECRET" http://127.0.0.1:3000/api/cron/review-requests >/dev/null`
- Tests: `npm test`. On a small machine use `npx vitest run --maxWorkers=3 --testTimeout=60000`.

## New in this version
**Wallet** (refund returns to the customer's wallet with an optional bonus %, gift or correct credit from Customers → Wallet) ·
**Delivery time rules** (cut-off hour, packing days, transit days, Sundays, faster areas) · **Flash sale** per product (price + end time) ·
**Print packing slip + shipping label** (Orders → open an order, or "Print slips for N orders to pack") ·
**Carts** now shows who the shopper is: purchase history, wallet, address, how long ago they left, with WhatsApp / call / email / copy-details.

## Pages
Dashboard · Orders · **Returns** · Carts · Customers · Jewellery (**bulk upload**) · Accessories · Top bar · Hero carousel · Banners · Enquiries ·
**Insights** (sales per day, best-selling sizes (for rings and bangles), return reasons) · **Notifications** (push) · **Store rules** · Settings.

## Store rules (Dashboard → Store rules)
Delivery fee and free-shipping amount · **delivery time promise** · **wallet bonus** · COD on/off, limit, **advance** (₹100–200 stops most fake COD orders) · **blocked pincodes** (COD only, or no delivery) ·
guest checkout · return/exchange on/off, windows, reasons · **sale countdown** · parcel size for Shiprocket.
Returns and exchanges can also be switched off **per product** (edit product).

## Shiprocket
Set the `SHIPROCKET_*` variables (see `.env.example`). Then in **Orders** → open an order → **Ship with Shiprocket** creates the shipment, picks a courier,
schedules pickup, saves the AWB + label and emails the customer. Add the webhook in Shiprocket (URL `https://YOUR-DASHBOARD/api/shiprocket/webhook`,
token = `SHIPROCKET_WEBHOOK_TOKEN`) and every courier scan updates the order, the customer's tracking page and marks it delivered automatically.
In **Returns**, "Book pickup with Shiprocket" arranges the reverse pickup. *This integration was written to Shiprocket's public API docs and tested against
mocked responses only — ship one test order first and check the weight, address and COD amount in your Shiprocket panel.*

## Photos & videos (VPS storage)
Uploaded and imported photos are resized to WebP and stored on the VPS filesystem in `MEDIA_STORAGE_DIR` (see `.env.example`); PostgreSQL keeps their metadata and stable `/api/images/<id>` URLs. Create the directory on the VPS and grant the app process read/write access. Use persistent disk (the example is `/var/lib/62carat/media`) and include that directory in backups.

Run `pnpm media:migrate` once on the VPS with the application environment loaded to copy existing uploaded images and stored review photos/posters to local disk. The migration clears old image bytes/URLs from PostgreSQL and removes migrated Cloudinary images when credentials are configured. Keep `CLOUDINARY_*` set until the migration completes; these credentials are still required for uploaded video storage. If external images use a host outside the built-in allowlist, add its hostname to `MEDIA_EXTERNAL_IMAGE_HOSTS`. Known external images are copied into the VPS cache the first time they are displayed; the original external provider controls its own copy.

**The website must use the same updated `/api/images/[id]` and `/api/external-images` routes**, because it displays these addresses too.

## Razorpay
Set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` (refunds on cancel/return, COD advance) and `RAZORPAY_WEBHOOK_SECRET`.
In Razorpay → Settings → Webhooks add `https://YOUR-DASHBOARD/api/razorpay/webhook` with events `payment.captured` and `order.paid`.
It confirms orders whose customer paid but never returned to the site (signature- and amount-checked, safe to receive twice).

## Returns & exchanges
Customer asks from the order page → you **Approve / Reject** → arrange pickup → **Mark received** (puts the piece back in the right size) → **Refund**
(online via Razorpay, or record a manual UPI/bank refund for COD) or **Mark replacement shipped** (takes the new size out of stock). Customers get an email at each step.

## Bulk upload
Jewellery → **Bulk upload**: download the template, fill it in Excel, save as .xlsx or .csv, upload. You see every row checked before anything is saved. Photos are added afterwards.

## Adding a product
Admin → **Jewellery** → Add product: name, **collection** (e.g. Earrings, Necklaces — this creates the collection on the website), price + MRP (discount % is automatic),
**sizes** only for rings and bangles (tap the sizes you have and enter pieces per size; for earrings, pendants and other pieces without sizes enter **Units in stock**),
**colours** (metal / stone colours), **material**, **plating / finish**, occasion, **care instructions**, material & care icons, tags (New, Best Seller, Trending, Deal), photos (square or portrait both work).
Stock reduces per size when customers buy, and a sold-out size is greyed out on the website.

## Printing slips & labels
Set `NEXT_PUBLIC_STORE_ADDRESS` and `NEXT_PUBLIC_STORE_PHONE` (the "From" address on the label). The page prints one A4 sheet per order: packing slip (tick-boxes, COD amount to collect, thanks note) and a ready label below it.
If you shipped with Shiprocket, its own label PDF (with the courier barcode) is linked on the page — use that one on the parcel when the courier needs to scan it.

## Carts = abandoned-cart list
Shoppers who are signed in show their name, phone, email, past orders, wallet and address. *Guests* (not signed in) show only their items until they sign in or check out — that is a limit of the web, not a bug.

## Database (PostgreSQL + Prisma)
- Schema: `prisma/schema.prisma`. Create/upgrade tables with `npm run db:migrate` (dev) or `npm run db:deploy` (production). Browse data with `npm run db:studio`.
- Ids are 24-character hex text (same look as the old MongoDB ids), so existing `/api/images/<id>` links stay valid.
- Stock per size is its own table (`ProductSize`), so reserving stock is one atomic update and two buyers can never take the last piece.
- **Moving from MongoDB:** run the migrations first, then `MONGODB_URI="…" npm run migrate:mongo` (add `-- --dry-run` to preview, `-- --wipe` to empty the Postgres tables first). It only reads from MongoDB and lists anything it had to skip.
- **The public website uses the same database**, so it must be moved to the same Prisma schema (copy `prisma/` and `src/lib/db.ts`) before you point it at Postgres.
- Tests use a mocked Prisma client, so `npm test` needs no database.
