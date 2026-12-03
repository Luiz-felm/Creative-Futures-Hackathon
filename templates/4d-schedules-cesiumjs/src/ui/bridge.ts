// ── T007: Pure mapping helpers (Constitution V — unit-tested pure logic) ─────
// No side effects, no React, no Cesium — safe for unit testing.

/**
 * Convert a 0–1 progress fraction to a 0–100 integer percentage, clamped
 * and rounded, for use with MUI LinearProgress `value` prop.
 */
export function fractionToPercent(fraction: number): number {
  return Math.round(Math.max(0, Math.min(1, fraction)) * 100);
}
