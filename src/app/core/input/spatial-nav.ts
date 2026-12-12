import { UiDirection } from './ui-action';

/** A screen rectangle (a `DOMRect` fits). */
export interface NavRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** Candidate centres must lie more than this far beyond the origin's centre. */
const HALF_PLANE_TOLERANCE = 1;
/** Weight of the cross-axis centre offset against the primary-axis gap. */
const CROSS_AXIS_WEIGHT = 2;

/**
 * Picks the best focus target from `from` in direction `dir`: only candidates in
 * that half-plane count; score = edge gap along the axis + 2 × cross-axis centre
 * offset, lowest wins. Returns the candidate index, or -1 if there is none.
 */
export function pickNext(from: NavRect, candidates: readonly NavRect[], dir: UiDirection): number {
  const horizontal = dir === 'left' || dir === 'right';
  const sign = dir === 'right' || dir === 'down' ? 1 : -1;
  const fromCx = (from.left + from.right) / 2;
  const fromCy = (from.top + from.bottom) / 2;
  let best = -1;
  let bestScore = Infinity;
  candidates.forEach((c, i) => {
    const cx = (c.left + c.right) / 2;
    const cy = (c.top + c.bottom) / 2;
    const ahead = horizontal ? (cx - fromCx) * sign : (cy - fromCy) * sign;
    if (ahead <= HALF_PLANE_TOLERANCE) return;
    const gap = horizontal
      ? sign > 0 ? c.left - from.right : from.left - c.right
      : sign > 0 ? c.top - from.bottom : from.top - c.bottom;
    const cross = horizontal ? Math.abs(cy - fromCy) : Math.abs(cx - fromCx);
    const score = Math.max(0, gap) + CROSS_AXIS_WEIGHT * cross;
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  });
  return best;
}
