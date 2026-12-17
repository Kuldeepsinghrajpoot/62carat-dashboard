// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";

const storage = vi.hoisted(() => ({ read: vi.fn(), write: vi.fn() }));
const remote = vi.hoisted(() => ({ allowed: vi.fn(), download: vi.fn() }));
vi.mock("@/lib/local-media", () => ({ readLocalImage: storage.read, writeLocalImage: storage.write }));
vi.mock("@/lib/external-image", () => ({ allowedExternalImageUrl: remote.allowed, downloadExternalImage: remote.download }));

import { GET } from "@/app/api/external-images/route";

beforeEach(() => {
  vi.clearAllMocks();
  storage.read.mockResolvedValue(null);
  storage.write.mockResolvedValue(undefined);
  remote.allowed.mockImplementation((source: string) => {
    const url = new URL(source);
    return url.hostname === "res.cloudinary.com" ? url : null;
  });
});

describe("external image cache", () => {
  it("writes allowed external image bytes to VPS storage before serving them", async () => {
    const png = await sharp({ create: { width: 10, height: 10, channels: 3, background: "#f00" } }).png().toBuffer();
    remote.download.mockResolvedValue(png);
    const source = "https://res.cloudinary.com/store/image/upload/a.png";
    const response = await GET(new Request(`http://localhost/api/external-images?url=${encodeURIComponent(source)}`));

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/webp");
    await expect(sharp(Buffer.from(await response.arrayBuffer())).metadata()).resolves.toMatchObject({ format: "webp" });
    expect(storage.write).toHaveBeenCalledWith(expect.stringMatching(/^[a-f0-9]{64}\.webp$/), expect.any(Buffer));
  });

  it("rejects hosts outside the allowlist", async () => {
    const response = await GET(new Request("http://localhost/api/external-images?url=https%3A%2F%2Fexample.com%2Fimage.webp"));
    expect(response.status).toBe(403);
    expect(remote.download).not.toHaveBeenCalled();
  });
});
