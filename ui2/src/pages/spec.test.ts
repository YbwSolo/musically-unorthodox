import { describe, expect, it } from 'vitest'
import source from '../../../Source/state/ParameterIDs.h?raw'
import { LESSONS, RINGS } from '../learn/lessons'
import type { BoothPicture, BoothSettings } from '../bridge/protocol'
import { gainDb } from './curve'
import { FX, MASTER, TONE, TUNE, type Tool } from './spec'

// The ids the plugin declares, read from its own source: the plain ones, and the families made by a function.
const plain = new Set([...source.matchAll(/inline const juce::String \w+\s*\{ "(\w+)" \}/g)].map((m) => m[1]))
const families = [/^eqB[0-7](On|Type|Freq|Gain|Q|Dyn|Thr|Range|Slope|Mode)$/, /^mdP([0-9]|1[0-5])$/, /^chS([0-9]|1[0-5])$/, /^hmV[1-4](On|Steps|Level|Pan|Delay|Size|Detune)$/,
                  /^vs(Freq|Cut|Q)[1-3]$/, /^mb(On|Thr|Ratio|Att|Rel|Gain)[1-3]$/]
const real = (id: string) => plain.has(id) || families.some((f) => f.test(id))
const idsOf = (tools: Tool[]) => tools.flatMap((t) => [...(t.power ? [t.power] : []), ...t.groups.flatMap((g) => g.ids)])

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
