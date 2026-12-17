"use client";
import * as React from "react";
import { CalendarClock, ChevronDown, ChevronUp, ImageOff, Images, Monitor, Pencil, Plus, Smartphone, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { slideState, type Slide, type SlideState } from "@/lib/carousel-types";
import { postJson, uploadImages } from "@/lib/api";
import { localImageUrl } from "@/lib/media-url";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Field, Input, Switch } from "@/components/ui/form";
import { Dialog } from "@/components/ui/drawer";
import { PhotoUpload } from "@/components/shared/photo-upload";
import { AdminPageHeader } from "./shell";

type Draft = Omit<Slide, "id" | "order">;

/** <input type="datetime-local"> works in the browser's own time zone; the database stores ISO (UTC). */
const toLocalInput = (iso?: string) => {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : undefined);
const fmt = (iso?: string) => (iso ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "");

const STATE_UI: Record<SlideState, { label: string; cls: string }> = {
  live: { label: "Live", cls: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" },
  scheduled: { label: "Scheduled", cls: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300" },
  expired: { label: "Expired", cls: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300" },
  hidden: { label: "Hidden", cls: "bg-surface text-muted border border-line" },
};

/** The slide as the visitor will see it: wide banner on desktop, 4:3 on phones, with the optional caption and button. */
function SlidePreview({ src, mobileSrc, heading, subtext, buttonLabel }: { src?: string; mobileSrc?: string; heading?: string; subtext?: string; buttonLabel?: string }) {
  const [mode, setMode] = React.useState<"desktop" | "mobile">("desktop");
  const shown = mode === "mobile" ? mobileSrc || src : src;
  const hasText = !!(heading || subtext || buttonLabel);
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <p className="text-sm font-medium text-ink">Preview</p>
        <div className="flex gap-1" role="group" aria-label="Preview size">
          <Button type="button" size="sm" variant={mode === "desktop" ? "primary" : "outline"} onClick={() => setMode("desktop")}><Monitor className="h-4 w-4" /> Desktop</Button>
          <Button type="button" size="sm" variant={mode === "mobile" ? "primary" : "outline"} onClick={() => setMode("mobile")}><Smartphone className="h-4 w-4" /> Phone</Button>
        </div>
      </div>
      <div className={cn("relative mx-auto overflow-hidden rounded-sm border border-line bg-surface", mode === "desktop" ? "aspect-[8/3] w-full" : "aspect-[4/3] w-60")}>
        {shown ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={localImageUrl(shown)} alt="Slide preview" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full items-center justify-center text-xs">Add the main image to see the preview</div>
        )}
        {shown && hasText && (
          <div className="absolute inset-0 flex flex-col justify-end gap-1 bg-gradient-to-t from-black/65 via-black/10 to-transparent p-[4%] text-white">
            {heading && <p className={cn("font-semibold leading-tight", mode === "desktop" ? "text-xl" : "text-sm")}>{heading}</p>}
            {subtext && <p className={cn("opacity-90", mode === "desktop" ? "text-sm" : "text-[11px]")}>{subtext}</p>}
            {buttonLabel && <span className={cn("mt-1 w-fit rounded-sm bg-white font-semibold text-black", mode === "desktop" ? "px-4 py-2 text-sm" : "px-2.5 py-1 text-[11px]")}>{buttonLabel}</span>}
          </div>
        )}
      </div>
      <p className="mt-1.5 text-center text-xs">The full photo is shown without cropping on the website; this preview fills the frame.</p>
    </div>
  );
}

/** Object URL for a picked file (so the preview works before anything is uploaded). */
function useFileUrl(file?: File) {
  const [url, setUrl] = React.useState<string>();
  React.useEffect(() => {
    if (!file) { setUrl(undefined); return; } // eslint-disable-line react-hooks/set-state-in-effect
    const u = URL.createObjectURL(file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  return url;
}

function SlideForm({ slide, onSave, onCancel }: { slide: Slide | null; onSave: (d: Draft) => Promise<boolean>; onCancel: () => void }) {
  const [title, setTitle] = React.useState(slide?.title ?? "");
  const [href, setHref] = React.useState(slide?.href ?? "");
  const [active, setActive] = React.useState(slide?.active ?? true);
  const [image, setImage] = React.useState<string | undefined>(slide?.image);
  const [mobileImage, setMobileImage] = React.useState<string | undefined>(slide?.mobileImage);
  const [files, setFiles] = React.useState<File[]>([]);
  const [mFiles, setMFiles] = React.useState<File[]>([]);
  const [heading, setHeading] = React.useState(slide?.heading ?? "");
  const [subtext, setSubtext] = React.useState(slide?.subtext ?? "");
  const [buttonLabel, setButtonLabel] = React.useState(slide?.buttonLabel ?? "");
  const [startsAt, setStartsAt] = React.useState(toLocalInput(slide?.startsAt));
  const [endsAt, setEndsAt] = React.useState(toLocalInput(slide?.endsAt));
  const [errors, setErrors] = React.useState<{ title?: string; href?: string; image?: string; endsAt?: string; buttonLabel?: string }>({});
  const [busy, setBusy] = React.useState(false);
  const previewMain = useFileUrl(files[0]) ?? image;
  const previewMobile = useFileUrl(mFiles[0]) ?? mobileImage;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: typeof errors = {};
    if (title.trim().length < 2) next.title = "Enter a name for this slide";
    const h = href.trim();
    if (h && !h.startsWith("/") && !/^https?:\/\//i.test(h)) next.href = "Use a page path such as /shop or a full https:// link";
    if (!image && !files[0]) next.image = "Add the main image";
    if (startsAt && endsAt && new Date(endsAt) <= new Date(startsAt)) next.endsAt = "The end must be after the start";
    if (buttonLabel.trim() && !h) next.buttonLabel = "A button needs a click link above";
    setErrors(next);
    if (Object.keys(next).length) return;

    setBusy(true);
    try {
      let img = image;
      let mImg = mobileImage;
      try {
        if (files[0]) [img] = await uploadImages([files[0]]);
        if (mFiles[0]) [mImg] = await uploadImages([mFiles[0]]);
      } catch (err) {
        toast.error("Image upload failed", { description: err instanceof Error ? err.message : "Please try again." });
        return;
      }
      await onSave({ title: title.trim(), href: h, active, image: img!, mobileImage: mImg, heading: heading.trim() || undefined, subtext: subtext.trim() || undefined, buttonLabel: buttonLabel.trim() || undefined, startsAt: fromLocalInput(startsAt), endsAt: fromLocalInput(endsAt) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <Field label="Slide name" error={errors.title} hint="Only for you and for screen readers. Not shown on the image.">
        <Input value={title} onChange={(e) => setTitle(e.target.value)} aria-invalid={!!errors.title} placeholder="e.g. Festive collection" />
      </Field>
      <Field label="Click link (optional)" error={errors.href} hint="Where the slide goes when tapped, e.g. /collections/suit-sets. Leave empty for no link.">
        <Input value={href} onChange={(e) => setHref(e.target.value)} aria-invalid={!!errors.href} placeholder="/shop" />
      </Field>

      <div>
        <p className="mb-1 text-sm font-medium text-ink">Main image (desktop)</p>
        <p className="mb-2 text-xs">Best size 1920 × 720 px (8:3 wide banner). Any size works — the full photo is always shown, never cropped.</p>
        {image && !files.length && (
          <div className="mb-3 flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={localImageUrl(image)} alt="Current slide" className="h-14 w-40 rounded-lg border border-line object-cover" />
          </div>
        )}
        <PhotoUpload files={files} onChange={(f) => setFiles(f.slice(-1))} max={1} />
        {errors.image && <p className="mt-1.5 text-xs text-red-600">{errors.image}</p>}
      </div>

      <div>
        <p className="mb-1 text-sm font-medium text-ink">Mobile image (optional)</p>
        <p className="mb-2 text-xs">Best size 800 × 600 px (4:3). If empty, phones show the main image.</p>
        {mobileImage && !mFiles.length && (
          <div className="mb-3 flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={localImageUrl(mobileImage)} alt="Current mobile slide" className="h-16 w-20 rounded-lg border border-line object-cover" />
            <Button type="button" variant="dangerSoft" size="sm" onClick={() => setMobileImage(undefined)}>Remove</Button>
          </div>
        )}
        <PhotoUpload files={mFiles} onChange={(f) => setMFiles(f.slice(-1))} max={1} />
      </div>

      <fieldset className="space-y-4 rounded-sm border border-line p-4">
        <legend className="px-1 text-sm font-medium text-ink">Caption and button (optional)</legend>
        <Field label="Heading"><Input value={heading} maxLength={80} onChange={(e) => setHeading(e.target.value)} placeholder="e.g. Festive edit — up to 40% off" /></Field>
        <Field label="Subtext"><Input value={subtext} maxLength={160} onChange={(e) => setSubtext(e.target.value)} placeholder="e.g. Earrings, necklaces and bangles for every celebration" /></Field>
        <Field label="Button label" error={errors.buttonLabel} hint="The button opens the click link above."><Input value={buttonLabel} maxLength={30} onChange={(e) => setButtonLabel(e.target.value)} placeholder="Shop now" /></Field>
      </fieldset>

      <fieldset className="space-y-4 rounded-sm border border-line p-4">
        <legend className="px-1 text-sm font-medium text-ink">Schedule (optional)</legend>
        <p className="text-xs">Leave both empty to show the slide whenever it is switched on. Times are in your local time.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Show from"><Input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} /></Field>
          <Field label="Hide after" error={errors.endsAt}><Input type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} aria-invalid={!!errors.endsAt} /></Field>
        </div>
      </fieldset>

      <SlidePreview src={previewMain} mobileSrc={previewMobile} heading={heading.trim()} subtext={subtext.trim()} buttonLabel={buttonLabel.trim()} />

      <div className="flex items-center justify-between rounded-sm border border-line bg-surface p-4">
        <p className="text-sm font-semibold text-ink">Show on the website</p>
        <Switch checked={active} onChange={setActive} label="Show slide on website" />
      </div>
      <div className="flex justify-end gap-3 border-t border-line pt-5">
        <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>Cancel</Button>
        <Button type="submit" disabled={busy}>{busy ? "Saving…" : slide ? "Save changes" : "Add slide"}</Button>
      </div>
    </form>
  );
}

function BulkForm({ onDone, onCancel }: { onDone: (made: Slide[]) => void; onCancel: () => void }) {
  const [files, setFiles] = React.useState<File[]>([]);
  const [rows, setRows] = React.useState<{ title: string; href: string }[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [urls, setUrls] = React.useState<string[]>([]);

  React.useEffect(() => {
    const u = files.map((f) => URL.createObjectURL(f));
    setUrls(u); // eslint-disable-line react-hooks/set-state-in-effect
    return () => u.forEach((x) => URL.revokeObjectURL(x));
  }, [files]);

  const change = (f: File[]) => {
    setFiles(f);
    // keep what was typed for the files that remain; new files get a name from the file name
    setRows((cur) => f.map((file, i) => cur[i] ?? { title: file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim() || `Slide ${i + 1}`, href: "" }));
  };
  const set = (i: number, patch: Partial<{ title: string; href: string }>) => setRows((cur) => cur.map((r, k) => (k === i ? { ...r, ...patch } : r)));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!files.length) return setError("Choose at least one image");
    const bad = rows.findIndex((r) => r.title.trim().length < 2 || (r.href.trim() && !r.href.trim().startsWith("/") && !/^https?:\/\//i.test(r.href.trim())));
    if (bad >= 0) return setError(`Check slide ${bad + 1}: it needs a name of 2+ letters, and the link must be a page path like /shop or a full https:// link`);
    setError("");
    setBusy(true);
    try {
      let uploaded: string[];
      try { uploaded = await uploadImages(files); } catch (err) { toast.error("Image upload failed", { description: err instanceof Error ? err.message : "Please try again." }); return; }
      const made: Slide[] = [];
      const failed: string[] = [];
      for (let i = 0; i < files.length; i++) {
        const d: Draft = { title: rows[i].title.trim(), href: rows[i].href.trim(), active: true, image: uploaded[i] };
        try {
          const { id } = await postJson<{ id: string }>("/api/admin/slides", d);
          made.push({ ...d, id, order: 0 });
        } catch { failed.push(rows[i].title); }
      }
      if (failed.length) toast.error(`${failed.length} slide${failed.length > 1 ? "s" : ""} could not be saved`, { description: failed.join(", ") });
      if (made.length) toast.success(`${made.length} slide${made.length > 1 ? "s" : ""} added`, { description: "Updated on the website." });
      onDone(made);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <div>
        <p className="mb-1 text-sm font-medium text-ink">Images</p>
        <p className="mb-2 text-xs">Best size 1920 × 720 px each. Each image becomes its own slide, added in the order shown. Add a phone image, caption or schedule later with the pencil button.</p>
        <PhotoUpload files={files} onChange={change} max={10} />
      </div>
      {files.length > 0 && (
        <ul className="space-y-3">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex flex-col gap-3 rounded-sm border border-line p-3 sm:flex-row sm:items-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {urls[i] && <img src={localImageUrl(urls[i])} alt="" className="aspect-[8/3] w-full rounded-sm border border-line object-cover sm:w-36" />}
              <div className="grid flex-1 gap-3 sm:grid-cols-2">
                <Input value={rows[i]?.title ?? ""} onChange={(e) => set(i, { title: e.target.value })} aria-label={`Name of slide ${i + 1}`} placeholder="Slide name" />
                <Input value={rows[i]?.href ?? ""} onChange={(e) => set(i, { href: e.target.value })} aria-label={`Link of slide ${i + 1}`} placeholder="/shop (optional link)" />
              </div>
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="text-xs font-medium text-red-600">{error}</p>}
      <div className="flex justify-end gap-3 border-t border-line pt-5">
        <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>Cancel</Button>
        <Button type="submit" disabled={busy || !files.length}>{busy ? "Adding…" : `Add ${files.length || ""} slide${files.length === 1 ? "" : "s"}`}</Button>
      </div>
    </form>
  );
}

export function SlideAdmin({ initial }: { initial: Slide[] }) {
  const [items, setItems] = React.useState<Slide[]>(initial);
  const [editing, setEditing] = React.useState<Slide | "new" | null>(null);
  const [bulk, setBulk] = React.useState(false);
  const [deleting, setDeleting] = React.useState<Slide | null>(null);

  const save = async (d: Draft): Promise<boolean> => {
    try {
      if (editing === "new") {
        const { id } = await postJson<{ id: string }>("/api/admin/slides", d);
        setItems((cur) => [...cur, { ...d, id, order: cur.length }]);
      } else if (editing) {
        const id = editing.id;
        await postJson(`/api/admin/slides/${id}`, d, "PUT");
        setItems((cur) => cur.map((x) => (x.id === id ? { ...x, ...d } : x)));
      }
      toast.success(editing === "new" ? "Slide added" : "Changes saved", { description: "Updated on the website." });
      setEditing(null);
      return true;
    } catch (e) {
      toast.error("Could not save slide", { description: e instanceof Error ? e.message : "Please try again." });
      return false;
    }
  };

  const toggle = async (s: Slide, v: boolean) => {
    setItems((cur) => cur.map((x) => (x.id === s.id ? { ...x, active: v } : x)));
    try {
      await postJson(`/api/admin/slides/${s.id}`, { active: v }, "PUT");
      toast.success(v ? "Slide shown on website" : "Slide hidden from website");
    } catch (e) {
      setItems((cur) => cur.map((x) => (x.id === s.id ? { ...x, active: !v } : x)));
      toast.error("Could not update slide", { description: e instanceof Error ? e.message : "Please try again." });
    }
  };

  const move = async (idx: number, dir: -1 | 1) => {
    const j = idx + dir;
    if (j < 0 || j >= items.length) return;
    const prev = items;
    const next = [...items];
    [next[idx], next[j]] = [next[j], next[idx]];
    setItems(next);
    try {
      await postJson("/api/admin/slides/reorder", { ids: next.map((x) => x.id) });
    } catch (e) {
      setItems(prev);
      toast.error("Could not change the order", { description: e instanceof Error ? e.message : "Please try again." });
    }
  };

  const remove = async () => {
    if (!deleting) return;
    try {
      await postJson(`/api/admin/slides/${deleting.id}`, {}, "DELETE");
      setItems((c) => c.filter((x) => x.id !== deleting.id));
      toast.success("Slide deleted");
      setDeleting(null);
    } catch (e) {
      toast.error("Could not delete slide", { description: e instanceof Error ? e.message : "Please try again." });
    }
  };

  return (
    <>
      <AdminPageHeader
        title="Hero carousel"
        description="Wide image slides shown right below the hero on the home page. Use the arrows to change the order."
        action={<div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => setBulk(true)}><Images className="h-4 w-4" /> Add several</Button><Button onClick={() => setEditing("new")}><Plus className="h-4 w-4" /> Add slide</Button></div>}
      />
      {items.length === 0 ? (
        <div className="flex flex-col items-center rounded-sm border border-dashed border-line bg-card px-6 py-14 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-sm bg-primary-faint text-primary"><ImageOff className="h-7 w-7" /></span>
          <h2 className="mt-4 text-lg">No slides yet</h2>
          <p className="mt-1 text-sm">Add your first banner image to show the carousel on the home page.</p>
          <Button className="mt-5" onClick={() => setEditing("new")}>Add slide</Button>
        </div>
      ) : (
        <ul className="grid gap-4">
          {items.map((s, idx) => (
            <li key={s.id} className={cn("flex flex-col gap-4 rounded-sm border border-line bg-card p-4 shadow-card xl:flex-row xl:items-center", !s.active && "opacity-75")}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={localImageUrl(s.image)} alt={s.title} className="aspect-[4/1] w-full shrink-0 rounded-sm border border-line object-cover xl:w-72" />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-semibold text-ink">
                  {s.title}
                  {(() => { const st = slideState(s); return <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", STATE_UI[st].cls)}>{STATE_UI[st].label}</span>; })()}
                </p>
                <p className="mt-0.5 truncate text-sm">{s.href ? `Links to ${s.href}` : "No link"}{s.mobileImage ? " · has mobile image" : ""}{s.heading || s.buttonLabel ? " · has caption" : ""}</p>
                {(s.startsAt || s.endsAt) && (
                  <p className="mt-0.5 flex items-center gap-1 text-xs"><CalendarClock className="h-3.5 w-3.5" />{s.startsAt ? `From ${fmt(s.startsAt)}` : ""}{s.startsAt && s.endsAt ? " · " : ""}{s.endsAt ? `Until ${fmt(s.endsAt)}` : ""}</p>
                )}
                <p className="mt-0.5 text-xs">Position {idx + 1} of {items.length}</p>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 xl:justify-end">
                <label className="flex items-center gap-2 text-sm font-medium text-ink">
                  <Switch checked={s.active} onChange={(v) => toggle(s, v)} label={`${s.active ? "Hide" : "Show"} ${s.title}`} />
                  {s.active ? "Active" : "Inactive"}
                </label>
                <div className="flex gap-1">
                  <Button variant="ghost" size="icon" aria-label={`Move ${s.title} up`} disabled={idx === 0} onClick={() => move(idx, -1)}><ChevronUp className="h-4 w-4" /></Button>
                  <Button variant="ghost" size="icon" aria-label={`Move ${s.title} down`} disabled={idx === items.length - 1} onClick={() => move(idx, 1)}><ChevronDown className="h-4 w-4" /></Button>
                  <Button variant="ghost" size="icon" aria-label={`Edit ${s.title}`} onClick={() => setEditing(s)}><Pencil className="h-4 w-4" /></Button>
                  <Button variant="dangerSoft" size="icon" aria-label={`Delete ${s.title}`} onClick={() => setDeleting(s)}><Trash2 className="h-4 w-4" /></Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={editing !== null} onClose={() => setEditing(null)} title={editing === "new" ? "Add slide" : "Edit slide"}>
        {editing !== null && <SlideForm key={editing === "new" ? "new" : editing.id} slide={editing === "new" ? null : editing} onSave={save} onCancel={() => setEditing(null)} />}
      </Dialog>
      <Dialog open={bulk} onClose={() => setBulk(false)} title="Add several slides">
        {bulk && <BulkForm onCancel={() => setBulk(false)} onDone={(made) => { setItems((cur) => [...cur, ...made.map((m, i) => ({ ...m, order: cur.length + i }))]); setBulk(false); }} />}
      </Dialog>
      <Dialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title="Delete this slide?"
        footer={<><Button variant="outline" onClick={() => setDeleting(null)}>Cancel</Button><Button variant="danger" onClick={remove}>Delete slide</Button></>}
      >
        <p className="text-sm">“{deleting?.title}” and its images will be removed. This cannot be undone.</p>
      </Dialog>
    </>
  );
}
