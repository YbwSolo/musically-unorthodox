// The order the six in-line FX tools run in, packed into one number the way the engine packs it
// (Source/state/FxOrder.h): 720 orders, 0 is Phone, Lo-fi, Motion, Chop, Delay, Reverb.
export const FX_TOOLS = ['Phone', 'Lo-fi', 'Motion', 'Chop', 'Delay', 'Reverb'] as const
export const FX_ORDERS = 720

export function decodeOrder(number: number): number[] {
  let n = Math.min(FX_ORDERS - 1, Math.max(0, Math.round(number)))
  const left = [0, 1, 2, 3, 4, 5], out: number[] = []
  let radix = 120
  for (let place = 0; place < 6; place++) {
    const remaining = 6 - place
    const pick = Math.floor(n / radix)
    n %= radix
    out.push(left[pick]); left.splice(pick, 1)
    if (remaining > 1) radix /= remaining - 1
  }
  return out
}

export function encodeOrder(order: number[]): number {
  const left = [0, 1, 2, 3, 4, 5]
  let radix = 120, number = 0
  for (let place = 0; place < 6; place++) {
    const remaining = 6 - place
    const pick = left.indexOf(order[place])
    if (pick < 0) return 0
    number += pick * radix
    left.splice(pick, 1)
    if (remaining > 1) radix /= remaining - 1
  }
  return number
}
