/** Canvas and post-processing targets share physical pixels, including at fractional OS scales. */
export function renderSize(
  width: number,
  height: number,
  dpr: number,
  high: boolean,
  scale: number,
  limit: number,
) {
  const budget = high ? 5_760_000 : 2_073_600
  const ratio =
    Math.min(dpr, 2, Math.sqrt(budget / (width * height)), limit / Math.max(width, height)) * scale
  return { width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)) }
}
