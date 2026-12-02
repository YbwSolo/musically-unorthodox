import type { StutterSettings } from '../bridge/protocol'

// The run of repeats, worked out the way the engine builds it, so the page can draw what will be heard.
// Positions and lengths are in steps (one step is the chosen note length); the run ends where the word begins.
// The run always lasts `repeats` steps, so it stays on the song's grid; speeding up plays the later steps as
// two repeats, then four, in the same time.
export interface RunStep { at: number; length: number; sounding: number; level: number; pan: number; semis: number }

export function runSteps(s: StutterSettings): { steps: RunStep[]; total: number } {
  const count = Math.min(16, Math.max(1, Math.round(s.repeats)))
  const hitsIn = (k: number) => 1 << Math.round(2 * s.speed * (count > 1 ? k / (count - 1) : 0))
  let hits = 0
  for (let k = 0; k < count; k++) hits += hitsIn(k)
  const steps: RunStep[] = []
  let hit = 0
  for (let k = 0; k < count; k++) {
    const inStep = hitsIn(k), length = 1 / inStep
    for (let j = 0; j < inStep; j++, hit++)
      steps.push({
        at: k + j * length, length,
        sounding: length * Math.min(1, Math.max(0.2, s.gate)),
        level: (1 - s.fade) + s.fade * Math.pow((hit + 1) / (hits + 1), 1.5),
        pan: (hit % 2 === 0 ? -1 : 1) * s.spread,
        semis: s.pitch * (1 - hit / hits),
      })
  }
  return { steps, total: count }
}

/** how long the run lasts, in seconds, at this tempo */
export const runSeconds = (s: StutterSettings, bpm: number) => runSteps(s).total * s.step * 60 / Math.min(300, Math.max(40, bpm))

export const NOTES: { beats: number; label: string }[] = [
  { beats: 0.125, label: '1/32' }, { beats: 1 / 6, label: '1/16T' }, { beats: 0.25, label: '1/16' },
  { beats: 1 / 3, label: '1/8T' }, { beats: 0.5, label: '1/8' }, { beats: 1, label: '1/4' },
]
export const noteIndex = (beats: number) => NOTES.reduce((best, n, i) => Math.abs(n.beats - beats) < Math.abs(NOTES[best].beats - beats) ? i : best, 0)
