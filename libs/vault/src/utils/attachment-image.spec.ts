import { getImageMimeType } from "./attachment-image";

describe("getImageMimeType", () => {
  it.each([
    ["photo.jpg", "image/jpeg"],
    ["photo.JPEG", "image/jpeg"],
    ["shot.png", "image/png"],
    ["anim.gif", "image/gif"],
    ["pic.webp", "image/webp"],
    ["fa7e564ede211864168d62e75b9a08ce.jpg", "image/jpeg"],
    ["archive.tar.png", "image/png"],
  ])("returns the MIME type for %s", (fileName, expected) => {
    expect(getImageMimeType(fileName)).toBe(expected);
  });

  it.each(["doc.pdf", "vector.svg", "png", "photo.", ".hidden", "", null, undefined])(
    "returns null for %s",
    (fileName) => {
      expect(getImageMimeType(fileName)).toBeNull();
    },
  );
});
