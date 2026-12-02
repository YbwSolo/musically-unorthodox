import { describe, expect, it } from 'vitest'
import source from '../../../Source/state/ParameterIDs.h?raw'
import { LESSONS, RINGS } from '../learn/lessons'
import type { BoothPicture, BoothSettings } from '../bridge/protocol'
import { gainDb } from './curve'
import { FX_ORDERS, decodeOrder, encodeOrder } from './orderCode'
import { noteSeconds, scopeIds } from '../hw/scopeSpec'
import { FX, MASTER, TONE, TUNE, type Tool } from './spec'

// The ids the plugin declares, read from its own source: the plain ones, and the families made by a function.
const plain = new Set([...source.matchAll(/inline const juce::String \w+\s*\{ "(\w+)" \}/g)].map((m) => m[1]))
const families = [/^eqB[0-7](On|Type|Freq|Gain|Q|Dyn|Thr|Range|Slope|Mode)$/, /^mdP([0-9]|1[0-5])$/, /^chS([0-9]|1[0-5])$/, /^hmChord([0-9]|1[0-5])$/, /^hmV[1-4](On|Steps|Level|Pan|Delay|Size|Detune)$/,
                  /^vs(Freq|Cut|Q)[1-3]$/, /^mb(On|Thr|Ratio|Att|Rel|Gain)[1-3]$/]
const real = (id: string) => plain.has(id) || families.some((f) => f.test(id))
const idsOf = (tools: Tool[]) => tools.flatMap((t) => [...(t.power ? [t.power] : []), ...t.groups.flatMap((g) => [...g.ids, ...(g.notes ? [g.notes] : []), ...(g.chords ?? [])])])

describe('the pages', () => {
  it('found the plugin\'s parameter list', () => { expect(plain.size).toBeGreaterThan(150); expect(plain.has('compThreshold')).toBe(true) })
  it('name only parameters the plugin really has', () => {
    const hand = ['bypass', 'eqEnabled', 'eqAutoGain', 'compEnabled', 'satOn', 'rvOn', 'compThreshold', 'compRatio', 'satDrive', 'rvMix', 'outputGain', 'compKnee', 'compAttack', 'compRelease', 'compMakeup',
                  'compAutoMakeup', 'compMix', 'compScHp', 'compStyle', 'gateOn', 'gateThreshold', 'gateRange', 'gateAttack', 'gateHold', 'gateRelease', 'dsOn', 'dsFreq', 'dsThreshold', 'dsRange', 'dsMode']
    const wrong = [...hand, ...idsOf(TONE), ...idsOf(TUNE), ...idsOf(FX), ...idsOf(MASTER)].filter((id) => !real(id))
    expect(wrong).toEqual([])
  })
  it('put no parameter on a page twice', () => {
    for (const tools of [TONE, TUNE, FX, MASTER]) { const ids = idsOf(tools); expect(new Set(ids).size).toBe(ids.length) }
  })
  it('draw the compressor curve with the engine\'s own formula', () => {
    expect(gainDb(-30, -18, 4, 0)).toBe(0)                       // under the threshold: untouched
    expect(gainDb(-6, -18, 4, 0)).toBeCloseTo(-9)                // 12 dB over at 4:1 comes out 3 dB over
    expect(gainDb(-18, -18, 4, 6)).toBeCloseTo(-0.5625)          // the middle of a 6 dB knee
    expect(gainDb(-15, -18, 4, 6)).toBeCloseTo(-2.25)            // where the knee meets the straight line
  })
})

describe('the lessons', () => {
  const s: BoothSettings = { tool: 1, bypass: false, threshold: -20, ratio: 4, attack: 5, release: 120, makeup: 0, eqType: 2, eqFreq: 1000, eqGain: 0, eqQ: 1, eqSolo: false, rvType: 0, rvDecay: 1.2, rvMix: 0.3, rvPre: 0, rvSize: 1 }
  const p: BoothPicture = { before: [], after: [], reduction: [], curve: [], spectrum: [], decay: [], tailSeconds: 2, rt60: 1, maxReduction: 0, avgReduction: 0, peakBefore: -6, peakAfter: -6, loudBefore: -20, loudAfter: -20, crestBefore: 14, crestAfter: 14, spreadBefore: 17, spreadAfter: 17 }
  it('each have steps, a tool and a way to hear it', () => {
    for (const l of LESSONS) { expect(l.steps.length).toBeGreaterThanOrEqual(5); expect([1, 2, 3]).toContain(l.tool); expect(l.examples.map((e) => e[0])).toContain(l.example) }
  })
  it('judge a compression goal by what the compressor did, not by where a knob points', () => {
    const threshold = LESSONS[0].steps[1].goal!
    expect(threshold.check({ ...s, threshold: -50 }, p, 0)).toBe(false)                           // the knob is right down, but nothing was turned down
    expect(threshold.check(s, { ...p, maxReduction: 6 }, 0)).toBe(true)
    expect(threshold.check(s, { ...p, maxReduction: 20 }, 0)).toBe(false)                         // far too much
    const ratio = LESSONS[0].steps[2].goal!
    expect(ratio.check(s, { ...p, maxReduction: 6, spreadAfter: 13 }, 0)).toBe(true)
    expect(ratio.done(s, { ...p, spreadAfter: 13 })).toContain('13 dB')
  })
  it('accept the ring only where it really is', () => {
    const sweep = LESSONS[1].steps[1].goal!, cut = LESSONS[1].steps[2].goal!
    for (const ring of RINGS) {
      expect(sweep.check({ ...s, eqFreq: ring * 1.08, eqGain: 12 }, p, ring)).toBe(true)
      expect(sweep.check({ ...s, eqFreq: ring * 1.6, eqGain: 12 }, p, ring)).toBe(false)
      expect(cut.check({ ...s, eqFreq: ring, eqGain: -10 }, p, ring)).toBe(true)
      expect(cut.check({ ...s, eqFreq: ring, eqGain: 10 }, p, ring)).toBe(false)
    }
  })
  it('judge a room by the measured decay', () => {
    const small = LESSONS[2].steps[2].goal!, hall = LESSONS[2].steps[3].goal!
    expect(small.check({ ...s, rvDecay: 0.3 }, { ...p, rt60: 1.4 }, 0)).toBe(false)                // set short, measured long: not there
    expect(small.check(s, { ...p, rt60: 0.5 }, 0)).toBe(true)
    expect(hall.check(s, { ...p, rt60: 2.2 }, 0)).toBe(true)
  })
})


describe('build 13: courses and displays', () => {
  const base: BoothSettings = { tool: 0, bypass: false, threshold: 0, ratio: 4, attack: 5, release: 120, makeup: 0, eqType: 2, eqFreq: 1000, eqGain: 0, eqQ: 1, eqSolo: false, rvType: 0, rvDecay: 1.2, rvMix: 0, rvPre: 0, rvSize: 1 }
  const picture = (over: Partial<BoothPicture>): BoothPicture => ({ before: [], after: [], reduction: [], curve: [], spectrum: [], decay: [], tailSeconds: 0, rt60: 0, maxReduction: 0, avgReduction: 0,
    peakBefore: -6, peakAfter: -6, loudBefore: -20, loudAfter: -20, crestBefore: 12, crestAfter: 12, spreadBefore: 10, spreadAfter: 10, ...over })
  const lesson = (id: string) => LESSONS.find((l) => l.id === id)!

  it('there are two courses and seven lessons, and no goal is already met when its lesson starts', () => {
    expect(LESSONS.length).toBe(7)
    expect(new Set(LESSONS.map((l) => l.course)).size).toBe(2)
    for (const l of LESSONS) {
      const start = { ...base, tool: l.tool, ...l.start }
      const untouched = picture({ rt60: start.rvDecay })
      const first = l.steps.find((st) => st.goal)!
      expect(first.goal!.check(start, untouched, RINGS[0]), `${l.id}: ${first.title}`).toBe(false)
    }
  })
  it('the vocal lessons accept the settings they teach and refuse the mistake they demonstrate', () => {
    const clean = lesson('vocal-clean')
    expect(clean.steps[1].goal!.check({ ...base, eqType: 0, eqFreq: 95 }, picture({}), 0)).toBe(true)
    expect(clean.steps[1].goal!.check({ ...base, eqType: 0, eqFreq: 300 }, picture({}), 0)).toBe(false)
    expect(clean.steps[2].goal!.check({ ...base, eqType: 0, eqFreq: 300 }, picture({}), 0)).toBe(true)
    expect(clean.steps[4].goal!.check({ ...base, ...clean.steps[4].set }, picture({}), 0)).toBe(false)
    expect(clean.steps[4].goal!.check({ ...base, eqType: 2, eqFreq: 280, eqGain: -4, eqQ: 1.6 }, picture({}), 0)).toBe(true)
    const control = lesson('vocal-control')
    expect(control.steps[1].goal!.check({ ...base, ratio: 3 }, picture({ maxReduction: 5 }), 0)).toBe(true)
    expect(control.steps[1].goal!.check({ ...base, ratio: 3 }, picture({ maxReduction: 14 }), 0)).toBe(false)
    expect(control.steps[2].goal!.check({ ...base, ratio: 8 }, picture({ maxReduction: 14 }), 0)).toBe(true)
    const shine = lesson('vocal-shine')
    expect(shine.steps[1].goal!.check({ ...base, eqFreq: 4000, eqGain: 4, eqQ: 0.9 }, picture({}), 0)).toBe(true)
    expect(shine.steps[1].goal!.check({ ...base, eqFreq: 4000, eqGain: 11, eqQ: 0.9 }, picture({}), 0)).toBe(false)
    expect(shine.steps[3].goal!.check({ ...base, ...shine.steps[3].set }, picture({}), 0)).toBe(false)
    expect(shine.steps[3].goal!.check({ ...base, eqType: 3, eqFreq: 10000, eqGain: 3 }, picture({}), 0)).toBe(true)
    const space = lesson('vocal-space')
    expect(space.steps[1].goal!.check({ ...base, ...space.start }, picture({ rt60: 3.2 }), 0)).toBe(false)
    expect(space.steps[1].goal!.check({ ...base, rvMix: 0.15 }, picture({ rt60: 3.2 }), 0)).toBe(true)
    expect(space.steps[2].goal!.check({ ...base, rvMix: 0.15 }, picture({ rt60: 1.0 }), 0)).toBe(true)
    expect(space.steps[3].goal!.check({ ...base, rvMix: 0.15, rvPre: 50 }, picture({ rt60: 1.0 }), 0)).toBe(true)
  })
  it('a tool display only reads real parameters, and note values turn into the right time', () => {
    for (const tool of [...TONE, ...TUNE, ...FX, ...MASTER]) for (const id of tool.scope ? scopeIds(tool.scope) : []) expect(real(id), `${tool.id}: ${id}`).toBe(true)
    expect(noteSeconds('1/4', 120)).toBeCloseTo(0.5)
    expect(noteSeconds('1/8 dotted', 120)).toBeCloseTo(0.375)
    expect(noteSeconds('1/4 triplet', 90)).toBeCloseTo(0.4444, 3)
    expect(noteSeconds('1 bar', 100)).toBeCloseTo(2.4)
  })
})

describe('the order of the FX tools', () => {
  it('packs and unpacks every one of the 720 orders the way the engine does', () => {
    expect(decodeOrder(0)).toEqual([0, 1, 2, 3, 4, 5])
    expect(decodeOrder(FX_ORDERS - 1)).toEqual([5, 4, 3, 2, 1, 0])
    expect(decodeOrder(1)).toEqual([0, 1, 2, 3, 5, 4])                 // the last two swapped: reverb before delay
    expect(decodeOrder(137)).toEqual([1, 0, 4, 5, 3, 2])               // the same values the engine's own test checks
    expect(decodeOrder(500)).toEqual([4, 0, 5, 2, 1, 3])
    for (let n = 0; n < FX_ORDERS; n++) { const o = decodeOrder(n); expect(new Set(o).size).toBe(6); expect(encodeOrder(o)).toBe(n) }
  })
})

describe('file names', () => {
  it('no two source files differ only by capital letters (Mac and Windows treat those as one file, and the build fails there)', () => {
    const names = Object.keys(import.meta.glob('../**/*.{ts,tsx,css}')).map((n) => n.replace(/\.(tsx?|css)$/, '').toLowerCase())
    expect(names.length).toBeGreaterThan(30)
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([])
  })
})
