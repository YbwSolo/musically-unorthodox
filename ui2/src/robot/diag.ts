import { useSyncExternalStore } from 'react'

// Measurements of the page's own drawing, shown in the diagnostics panel and sent to the plugin so that a
// test build can say what it really achieved on the machine it ran on.
export interface Diag {
  fps: number            // frames actually drawn in the last second
  frameMs: number        // average time to step and draw one frame
  worstMs: number        // the slowest frame in the last two seconds
  target: number         // the frame rate being aimed for right now
  engineHz: number       // frames a second arriving from the audio engine
  webgl: 'starting' | 'ok' | 'unavailable' | 'lost' | 'off'
  renderer: string
  calls: number
  triangles: number
  clips: number
  joints: number
  width: number          // the 3D view's size in pixels
  height: number
  line: string           // what the robot is doing, in words
}

let diag: Diag = { fps: 0, frameMs: 0, worstMs: 0, target: 60, engineHz: 0, webgl: 'starting', renderer: '', calls: 0, triangles: 0, clips: 0, joints: 0, width: 0, height: 0, line: 'Starting up.' }
const listeners = new Set<() => void>()

export function setDiag(patch: Partial<Diag>) {
  let changed = false
  for (const k of Object.keys(patch) as (keyof Diag)[]) if (diag[k] !== patch[k]) changed = true
  if (!changed) return
  diag = { ...diag, ...patch }
  listeners.forEach((fn) => fn())
}
export const getDiag = () => diag
export const useDiag = () => useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn) } }, getDiag)
