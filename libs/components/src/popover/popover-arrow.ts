/** The gap a popover keeps from the edges of the viewport. */
export const POPOVER_VIEWPORT_MARGIN_PX = 8;

/** Set on the overlay pane while the arrow is placed by `--bit-popover-arrow-offset`. */
export const POPOVER_ARROW_TRACKED_CLASS = "bit-popover-arrow-tracked";

/** The arrow's centre, measured from the start of the panel along the edge the arrow sits on. */
export const POPOVER_ARROW_OFFSET_PROPERTY = "--bit-popover-arrow-offset";

/** Keeps the arrow clear of the panel's rounded corners. */
const ARROW_EDGE_INSET_PX = 20;

/**
 * How far the arrow may sit from the anchor's centre before it is moved. Wide enough to leave an
 * arrow in its fixed place when only the rounding of half pixels separates the two.
 */
const TOLERANCE_PX = 2;

type Box = Pick<DOMRect, "left" | "top" | "width" | "height">;

/** The edge the arrow runs along: `x` for a popover above or below its anchor, `y` beside it. */
export type PopoverArrowAxis = "x" | "y";

/**
 * Works out how far to move a panel along one axis to bring it inside the viewport, with a gap.
 *
 * The overlay's own push leaves the panel flush with the edge, and does not count the offset that
 * the `start` and `end` positions add, which can leave part of the panel off screen.
 *
 * @param start Where the panel starts, measured from the start of the viewport.
 * @param size The panel's size along the axis.
 * @param viewportSize The viewport's size along the axis.
 * @returns The distance to move the panel. Zero for a panel that is already inside, and for one
 * too large to fit, which is left where it is.
 */
export function viewportNudge(start: number, size: number, viewportSize: number): number {
  const first = POPOVER_VIEWPORT_MARGIN_PX;
  const last = viewportSize - POPOVER_VIEWPORT_MARGIN_PX;
  if (size > last - first) {
    return 0;
  }
  if (start < first) {
    return Math.round(first - start);
  }
  if (start + size > last) {
    return Math.round(last - (start + size));
  }
  return 0;
}

/**
 * Works out where the arrow must sit to point at the centre of the anchor.
 *
 * A popover's arrow has three fixed places: the start, middle or end of the panel. They line up
 * with the anchor only while the panel is where its position put it. When the panel is pushed
 * along to stay inside the viewport, the arrow is carried with it and points beside the anchor.
 *
 * @param panel The box the arrow is positioned in.
 * @param anchor The element the popover is attached to.
 * @param arrow The arrow where its fixed place puts it.
 * @returns The arrow's centre as a distance from the start of the panel, or `null` when the
 * arrow already points at the anchor and should be left where it is.
 */
export function trackedArrowOffset(
  panel: Box,
  anchor: Box,
  arrow: Box,
  axis: PopoverArrowAxis,
): number | null {
  const start = axis === "x" ? "left" : "top";
  const size = axis === "x" ? "width" : "height";
  const centre = (box: Box) => box[start] + box[size] / 2;

  if (Math.abs(centre(anchor) - centre(arrow)) <= TOLERANCE_PX) {
    return null;
  }

  const offset = centre(anchor) - panel[start];
  const furthest = Math.max(ARROW_EDGE_INSET_PX, panel[size] - ARROW_EDGE_INSET_PX);
  return Math.round(Math.min(Math.max(offset, ARROW_EDGE_INSET_PX), furthest));
}
