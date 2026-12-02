/** the compressor's own static curve (Compressor::computeGainDb): the gain change in dB for a level, at most 0 */
export function gainDb(x: number, T: number, R: number, W: number) {
  const over = x - T
  if (W <= 0 || over <= -W / 2) return over <= 0 ? 0 : over * (1 / R - 1)
  if (over >= W / 2) return over * (1 / R - 1)
  const t = over + W / 2
  return ((1 / R - 1) * t * t) / (2 * W)
}
