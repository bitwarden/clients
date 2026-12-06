import { ThemeTypes } from "@bitwarden/common/platform/enums";

import { litHandler, litValues } from "../lit-stories/lit-values";

import { CipherIcon } from "./cipher-icon";

jest.mock("lit", () => jest.requireActual("../lit-stories/lit-jest-mocks").litMock);
jest.mock("../../../content/components/icons", () => ({ Globe: jest.fn(() => "globe") }));

describe("CipherIcon", () => {
  const baseProps = {
    color: "#000000",
    size: "24px",
    theme: ThemeTypes.Light,
  };

  const IMG_CLASS_SLOT = 0;
  const IMG_SRC_SLOT = 1;
  const IMG_ERROR_SLOT = 2;
  const IMG_LOAD_SLOT = 3;
  const FALLBACK_CLASS_SLOT = 4;
  const FALLBACK_GLOBE_SLOT = 5;
  const NO_URI_GLOBE_SLOT = 1;

  function renderImageWithFallback() {
    const image = document.createElement("img");
    const fallback = document.createElement("span");
    const container = document.createElement("div");
    container.append(image, fallback);
    return { image, fallback };
  }

  describe("without a uri", () => {
    it("renders only the globe fallback", () => {
      const values = litValues(CipherIcon(baseProps));

      expect(values).toHaveLength(2);
      expect(values[NO_URI_GLOBE_SLOT]).toBe("globe");
    });
  });

  describe("with a uri", () => {
    const uri = "https://icons.bitwarden.net/example.com/icon.png";

    it("renders the favicon image with error and load handlers and a hidden globe fallback", () => {
      const values = litValues(CipherIcon({ ...baseProps, uri }));

      expect(values).toHaveLength(6);
      expect(values[IMG_CLASS_SLOT]).toEqual(expect.any(String));
      expect(values[IMG_SRC_SLOT]).toBe(uri);
      expect(typeof values[IMG_ERROR_SLOT]).toBe("function");
      expect(typeof values[IMG_LOAD_SLOT]).toBe("function");
      expect(values[FALLBACK_CLASS_SLOT]).toEqual(expect.any(String));
      expect(values[FALLBACK_GLOBE_SLOT]).toBe("globe");
    });

    it("hides the image and shows the globe fallback when the image fails to load", () => {
      const values = litValues(CipherIcon({ ...baseProps, uri }));
      const onImageError = litHandler(values, IMG_ERROR_SLOT);
      const { image, fallback } = renderImageWithFallback();

      onImageError({ target: image } as unknown as Event);

      expect(image.style.display).toBe("none");
      expect(fallback.style.display).toBe("");
    });

    it("restores the image and hides the globe fallback when the image loads", () => {
      const values = litValues(CipherIcon({ ...baseProps, uri }));
      const onImageError = litHandler(values, IMG_ERROR_SLOT);
      const onImageLoad = litHandler(values, IMG_LOAD_SLOT);
      const { image, fallback } = renderImageWithFallback();

      onImageError({ target: image } as unknown as Event);
      onImageLoad({ target: image } as unknown as Event);

      expect(image.style.display).toBe("");
      expect(fallback.style.display).toBe("none");
    });
  });
});
