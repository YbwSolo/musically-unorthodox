import type { StutterSettings } from '../bridge/protocol'

// The run of repeats, worked out the way the engine builds it, so the page can draw what will be heard.
// Positions and lengths are in steps (one step is the chosen note length); the run ends where the word begins.
export interface RunStep { at: number; length: number; sounding: number; level: number; pan: number; semis: number }

export function runSteps(s: StutterSettings): { steps: RunStep[]; total: number } {
  const count = Math.min(16, Math.max(1, Math.round(s.repeats)))
  const steps: RunStep[] = []
  let at = 0
  for (let k = 0; k < count; k++) {
    // speeding up goes in halves: full steps, then half, then quarter
    const length = Math.pow(0.5, Math.round(2 * s.speed * (count > 1 ? k / (count - 1) : 0)))
    steps.push({
      at, length,
      sounding: length * Math.min(1, Math.max(0.2, s.gate)),
      level: (1 - s.fade) + s.fade * Math.pow((k + 1) / (count + 1), 1.5),
      pan: (k % 2 === 0 ? -1 : 1) * s.spread,
      semis: s.pitch * (1 - k / count),
    })
    at += length
  }
  return { steps, total: at }
}

/** how long the run lasts, in seconds, at this tempo */
export const runSeconds = (s: StutterSettings, bpm: number) => runSteps(s).total * s.step * 60 / Math.min(300, Math.max(40, bpm))

export const NOTES: { beats: number; label: string }[] = [
  { beats: 0.125, label: '1/32' }, { beats: 1 / 6, label: '1/16T' }, { beats: 0.25, label: '1/16' },
  { beats: 1 / 3, label: '1/8T' }, { beats: 0.5, label: '1/8' }, { beats: 1, label: '1/4' },
]
export const noteIndex = (beats: number) => NOTES.reduce((best, n, i) => Math.abs(n.beats - beats) < Math.abs(NOTES[best].beats - beats) ? i : best, 0)
