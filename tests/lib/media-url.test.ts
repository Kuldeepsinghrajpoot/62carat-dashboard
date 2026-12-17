import { describe, expect, it } from "vitest";
import { isAllowedExternalImageUrl, localImageUrl } from "@/lib/media-url";

describe("media URL handling", () => {
  it("routes external HTTPS images through local VPS caching", () => {
    const source = "https://res.cloudinary.com/store/image/upload/photo.webp";
    expect(localImageUrl(source)).toBe(`/api/external-images?url=${encodeURIComponent(source)}`);
  });

  it("leaves local and temporary preview URLs unchanged", () => {
    expect(localImageUrl("/api/images/0123456789abcdef01234567")).toBe("/api/images/0123456789abcdef01234567");
    expect(localImageUrl("blob:preview")).toBe("blob:preview");
  });

  it("only allows known or explicitly configured HTTPS hosts", () => {
    expect(isAllowedExternalImageUrl("https://lh3.googleusercontent.com/avatar")).not.toBeNull();
    expect(isAllowedExternalImageUrl("https://example.com/image.webp")).toBeNull();
    expect(isAllowedExternalImageUrl("http://i.ytimg.com/image.webp")).toBeNull();

    expect(isAllowedExternalImageUrl("https://images.example.com/photo.webp", ["images.example.com"])).not.toBeNull();
    expect(isAllowedExternalImageUrl("https://sub.images.example.com/photo.webp", ["images.example.com"])).not.toBeNull();
  });
});
