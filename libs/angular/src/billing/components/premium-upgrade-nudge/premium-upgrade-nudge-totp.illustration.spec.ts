import { PremiumUpgradeNudgeTotpIllustration } from "./premium-upgrade-nudge-totp.illustration";

describe("PremiumUpgradeNudgeTotpIllustration", () => {
  const logosId = "premium-nudge-totp-logos";
  const shapeSelector = "path, rect, circle, ellipse, line, polygon, polyline";
  const tokenClasses = [
    "tw-fill-bg-primary",
    "tw-fill-fg-body",
    "tw-fill-fg-body-subtle",
    "tw-fill-fg-brand",
    "tw-fill-fg-heading",
    "tw-fill-shadow",
    "tw-stroke-border-base",
  ];
  const host = document.createElement("div");
  host.innerHTML = PremiumUpgradeNudgeTotpIllustration.svg;
  const svg = host.querySelector("svg");

  it("is one SVG at its display size", () => {
    expect(host.querySelectorAll("svg").length).toBe(1);
    expect(svg?.getAttribute("viewBox")).toBe("0 0 339 138");
    expect(svg?.getAttribute("width")).toBe("339");
    expect(svg?.getAttribute("height")).toBe("138");
  });

  it("takes every colour outside the brand logos from theme token classes", () => {
    const drawn = (svg == null ? [] : [svg, ...Array.from(svg.querySelectorAll("*"))]).filter(
      (el) => !el.closest(`#${logosId}`),
    );
    const paintAttributes = ["fill", "stroke", "stop-color", "flood-color", "lighting-color"];
    const literalPaints = drawn.filter(
      (el) =>
        el.hasAttribute("style") ||
        paintAttributes.some((name) => (el.getAttribute(name) ?? "none") !== "none"),
    );
    const offTheme = drawn
      .flatMap((el) => Array.from(el.classList))
      .filter((name) => /^tw-(fill|stroke)-/.test(name) && !tokenClasses.includes(name));
    const shapes = drawn.filter((el) => el.matches(shapeSelector) && !el.closest("defs"));
    const tokenSelector = tokenClasses.map((name) => `.${name}`).join(", ");
    const unthemed = shapes.filter((el) => {
      const themed = el.closest(tokenSelector);
      return themed == null || !svg?.contains(themed);
    });

    expect(svg?.getAttribute("fill")).toBe("none");
    expect(shapes.length).toBeGreaterThan(0);
    expect(literalPaints.map((el) => el.tagName)).toEqual([]);
    expect(offTheme).toEqual([]);
    expect(unthemed.map((el) => el.tagName)).toEqual([]);
  });

  it("keeps the three brand logos", () => {
    const logos = Array.from(svg?.querySelector(`#${logosId}`)?.children ?? []);

    expect(
      logos.map((logo) =>
        Array.from(logo.querySelectorAll(shapeSelector)).some((el) => !el.closest("defs")),
      ),
    ).toEqual([true, true, true]);
  });

  it("points every internal reference at an element inside the illustration", () => {
    const ids = Array.from(svg?.querySelectorAll("[id]") ?? [], (el) => el.id);
    const references = Array.from(
      (svg?.outerHTML ?? "").matchAll(/(?:url\(#|href="#)([^")]+)/g),
      (match) => match[1],
    );

    expect(references.length).toBeGreaterThan(0);
    expect(references.filter((id) => !ids.includes(id))).toEqual([]);
  });

  it("is drawn as vectors with no embedded raster images", () => {
    expect(svg?.querySelectorAll("image").length).toBe(0);
    expect(PremiumUpgradeNudgeTotpIllustration.svg.includes("data:")).toBe(false);
  });
});
