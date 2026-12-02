import { describe, expect, it } from 'vitest'
import type { StutterSettings } from '../bridge/protocol'
import { NOTES, noteIndex, runSeconds, runSteps } from './stutterRun'

const base: StutterSettings = { on: true, repeats: 4, step: 0.25, gate: 0.85, fade: 0, speed: 0, pitch: 0, spread: 0, reverse: false, level: 0 }

describe('the run of repeats, as the page draws it', () => {
  it('is even by default: four sixteenth notes at 120 BPM last half a second', () => {
    const { steps, total } = runSteps(base)
    expect(steps.map((s) => s.length)).toEqual([1, 1, 1, 1])
    expect(total).toBe(4)
    expect(runSeconds(base, 120)).toBeCloseTo(0.5, 6)
  })
  it('speeds up as a roll that stays on the grid, the same way the engine builds it', () => {
    // the engine's own test: five steps at full speed-up still last five sixteenths, and hold 1, 2, 2, 4 and 4 repeats
    const s = { ...base, repeats: 5, speed: 1 }
    const { steps, total } = runSteps(s)
    expect(total).toBe(5)
    expect(steps.length).toBe(13)
    expect(steps.map((r) => r.length)).toEqual([1, 0.5, 0.5, 0.5, 0.5, 0.25, 0.25, 0.25, 0.25, 0.25, 0.25, 0.25, 0.25])
    expect(steps[steps.length - 1].at + steps[steps.length - 1].length).toBeCloseTo(5, 9)
    expect(runSeconds(s, 120)).toBeCloseTo(0.625, 6)
  })
  it('grows towards the word when faded in, and never reaches full before it', () => {
    const levels = runSteps({ ...base, fade: 1 }).steps.map((r) => r.level)
    for (let i = 1; i < levels.length; i++) expect(levels[i]).toBeGreaterThan(levels[i - 1])
    expect(levels[levels.length - 1]).toBeLessThan(1)
    expect(runSteps(base).steps.every((r) => r.level === 1)).toBe(true)
  })
  it('alternates sides starting on the left, and glides the pitch home', () => {
    const { steps } = runSteps({ ...base, spread: 1, pitch: -8 })
    expect(steps.map((r) => r.pan)).toEqual([-1, 1, -1, 1])
    expect(steps.map((r) => r.semis)).toEqual([-8, -6, -4, -2])
  })
  it('holds the count to what the engine allows and names the note lengths', () => {
    expect(runSteps({ ...base, repeats: 40 }).steps.length).toBe(16)
    expect(runSteps({ ...base, repeats: 0 }).steps.length).toBe(1)
    expect(NOTES[noteIndex(0.25)].label).toBe('1/16')
    expect(NOTES[noteIndex(1 / 3)].label).toBe('1/8T')
    expect(NOTES[noteIndex(0.24)].label).toBe('1/16')
  })
})
