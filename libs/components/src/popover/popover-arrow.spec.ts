import { trackedArrowOffset, viewportNudge } from "./popover-arrow";

const box = (left: number, top: number, width: number, height: number) => ({
  left,
  top,
  width,
  height,
});

describe("viewportNudge", () => {
  it("leaves a panel that is inside the viewport where it is", () => {
    expect(viewportNudge(8, 362, 380)).toBe(0);
    expect(viewportNudge(200, 362, 1200)).toBe(0);
  });

  it("moves a panel in from the start of the viewport, leaving a gap", () => {
    expect(viewportNudge(0, 362, 1200)).toBe(8);
    expect(viewportNudge(-22, 362, 380)).toBe(30);
  });

  it("moves a panel back from the end of the viewport, leaving a gap", () => {
    expect(viewportNudge(838, 362, 1200)).toBe(-8);
    expect(viewportNudge(24, 362, 380)).toBe(-14);
  });

  it("leaves a panel too large for the viewport where it is", () => {
    expect(viewportNudge(-10, 362, 370)).toBe(0);
  });
});

describe("trackedArrowOffset", () => {
  // A 360px panel, 10px in from the left of the viewport, above or below its anchor
  const panel = box(10, 100, 360, 200);

  it("leaves the arrow alone when it already points at the anchor", () => {
    const arrow = box(184, 294, 12, 12);
    const anchor = box(170, 320, 40, 40);

    expect(trackedArrowOffset(panel, anchor, arrow, "x")).toBeNull();
  });

  it("allows for the rounding of a measured position", () => {
    const arrow = box(184, 294, 12, 12);
    const anchor = box(171.5, 320, 40, 40);

    expect(trackedArrowOffset(panel, anchor, arrow, "x")).toBeNull();
  });

  it("moves the arrow to the anchor's centre when the panel has been pushed along", () => {
    // The arrow sits at the panel's middle, the anchor's centre is 74px further on
    const arrow = box(184, 294, 12, 12);
    const anchor = box(227, 320, 74, 40);

    expect(trackedArrowOffset(panel, anchor, arrow, "x")).toBe(254);
  });

  it("keeps the arrow off the panel's corners", () => {
    const arrow = box(184, 294, 12, 12);

    expect(trackedArrowOffset(panel, box(0, 320, 16, 16), arrow, "x")).toBe(20);
    expect(trackedArrowOffset(panel, box(380, 320, 16, 16), arrow, "x")).toBe(340);
  });

  it("measures down the panel for a popover beside its anchor", () => {
    const beside = box(100, 50, 360, 200);
    const arrow = box(94, 68, 12, 12);
    const anchor = box(40, 180, 40, 40);

    expect(trackedArrowOffset(beside, anchor, arrow, "y")).toBe(150);
    expect(trackedArrowOffset(beside, anchor, arrow, "x")).toBe(20);
  });

  it("keeps the arrow inside a panel too small for the usual inset", () => {
    const small = box(0, 0, 30, 30);

    expect(trackedArrowOffset(small, box(100, 0, 10, 10), box(9, 24, 12, 12), "x")).toBe(20);
  });
});
