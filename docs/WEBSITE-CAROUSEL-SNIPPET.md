> Note: the dashboard now uses PostgreSQL/Prisma. The `Slide` table is in `prisma/schema.prisma`; where this guide says Mongoose model/query, use `prisma.slide.findMany({ where: { active: true }, orderBy: { order: "asc" } })` and apply the same date filter (startsAt/endsAt).

# Website changes (landing page carousel)

1. Add these optional fields to the website's Slide model/type (same MongoDB collection "slides"):
   heading, subtext, buttonLabel (String), startsAt, endsAt (Date)

2. Where the site loads slides, only keep slides inside their schedule:

   const now = new Date();
   const slides = await SlideModel.find({
     active: true,
     $and: [
       { $or: [{ startsAt: null }, { startsAt: { $exists: false } }, { startsAt: { $lte: now } }] },
       { $or: [{ endsAt: null }, { endsAt: { $exists: false } }, { endsAt: { $gt: now } }] },
     ],
   }).sort({ order: 1, createdAt: -1 }).lean();

   (If the site shares this dashboard's repo-carousel.ts, getSlides(true) already does this.)

3. Overlay inside each slide's container (position: relative), only when a field is set:

   {(s.heading || s.subtext || s.buttonLabel) && (
     <div className="absolute inset-0 flex flex-col justify-end gap-1 bg-gradient-to-t from-black/65 via-black/10 to-transparent p-[4%] text-white">
       {s.heading && <p className="text-xl font-semibold leading-tight md:text-3xl">{s.heading}</p>}
       {s.subtext && <p className="text-sm opacity-90">{s.subtext}</p>}
       {s.buttonLabel && s.href && <a href={s.href} className="mt-1 w-fit rounded-sm bg-white px-4 py-2 text-sm font-semibold text-black">{s.buttonLabel}</a>}
     </div>
   )}
   If the whole slide is already wrapped in a link, render the button as a <span> instead to avoid nested links.
