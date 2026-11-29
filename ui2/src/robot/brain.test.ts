import { describe, expect, it } from 'vitest'
import { SILENT_FRAME, type Frame, type SlowState } from '../bridge/protocol'
import { FINISH_DONE, grooveTime, newMemory, stepBot, type BotInput } from './brain'

const state: SlowState = { role: 'vocal', roleName: 'Lead vocal', master: false, bypass: false, preset: 'A', sound: '', finish: 0, mastering: 0, listening: false,
                           tutorReady: true, tutorBusy: false, tutorAnswers: 0, lessonsDone: 3, update: { phase: 0, build: 0, version: '', message: '', notes: '', percent: 0 }, track: 'Vox', instances: 2 }
const playing: Frame = { ...SILENT_FRAME, play: true, sound: true, mo: -18, pk: [-10, -10], bpm: 96, bpmKnown: true, beats: 4.0 }
const input = (over: Partial<BotInput> = {}): BotInput => ({ frame: SILENT_FRAME, state, frameAge: 0, pointer: null, pointerAge: 99, clicked: false, ...over })
const run = (m = newMemory(), i: BotInput, seconds: number, dt = 1 / 30) => { let out = stepBot(m, i, dt); for (let t = dt; t < seconds; t += dt) out = stepBot(m, i, dt); return out }

describe('the robot follows the engine', () => {
  it('stands by when nothing plays and grooves when the song does', () => {
    expect(stepBot(newMemory(), input(), 1 / 30).base).toBe('Idle')
    const out = run(newMemory(), input({ frame: playing }), 1)
    expect(out.base).toBe('Groove'); expect(out.face).toBe('groove'); expect(out.beatLocked).toBe(true)
    expect(out.energy).toBeGreaterThan(0.6)
  })
  it('keeps time from the tempo alone when the host gives no beat position', () => {
    const out = run(newMemory(), input({ frame: { ...playing, beats: null } }), 1)
    expect(out.base).toBe('Groove'); expect(out.beatLocked).toBe(false)
  })
  it('pulses hardest exactly on the beat', () => {
    const m = newMemory()
    const on = stepBot(m, input({ frame: { ...playing, beats: 8.0 } }), 1 / 30).pulse
    const off = stepBot(m, input({ frame: { ...playing, beats: 8.5 } }), 1 / 30).pulse
    expect(on).toBeGreaterThan(0.95); expect(off).toBeLessThan(0.1)
  })
  it('flinches once when clipping starts, not on every clipped frame', () => {
    const m = newMemory(); run(m, input({ frame: playing }), 0.5)
    const clipped = input({ frame: { ...playing, clip: true } })
    expect(stepBot(m, clipped, 1 / 30).oneShot).toBe('Flinch')
    expect(stepBot(m, clipped, 1 / 30).oneShot).toBeNull()
    expect(stepBot(m, clipped, 1 / 30).face).toBe('alert')
  })
  it('works at the console while an assistant changes the settings and cheers when it finishes', () => {
    const m = newMemory()
    expect(run(m, input({ state: { ...state, finish: 1 } }), 0.2).base).toBe('Work')
    expect(stepBot(m, input({ state: { ...state, finish: FINISH_DONE } }), 1 / 30).oneShot).toBe('Cheer')
  })
  it('thinks while it listens or answers, and goes to the console only while something is being changed', () => {
    expect(stepBot(newMemory(), input({ state: { ...state, listening: true } }), 1 / 30).base).toBe('Think')
    expect(stepBot(newMemory(), input({ state: { ...state, tutorBusy: true } }), 1 / 30).base).toBe('Think')
    const touched = stepBot(newMemory(), input({ touching: true }), 1 / 30)
    expect(touched.base).toBe('Work')
    expect(touched.line).toBe('Following your changes on the console.')
    expect(stepBot(newMemory(), input({}), 1 / 30).base).not.toBe('Work')
  })
  it('does not cheer for a result that was already there when the window opened', () => {
    expect(stepBot(newMemory(), input({ state: { ...state, finish: FINISH_DONE } }), 1 / 30).oneShot).toBeNull()
  })
  it('cheers when a lesson is completed', () => {
    const m = newMemory(); stepBot(m, input(), 1 / 30)
    expect(stepBot(m, input({ state: { ...state, lessonsDone: 4 } }), 1 / 30).oneShot).toBe('Cheer')
  })
  it('sleeps when the plugin is bypassed and ignores clicks and clipping', () => {
    const out = stepBot(newMemory(), input({ state: { ...state, bypass: true }, frame: { ...playing, clip: true }, clicked: true }), 1 / 30)
    expect(out.base).toBe('Sleep'); expect(out.face).toBe('sleep'); expect(out.oneShot).toBeNull()
  })
  it('wears the face of what is really happening', () => {
    expect(stepBot(newMemory(), input({ state: { ...state, listening: true } }), 1 / 30).face).toBe('listening')
    expect(stepBot(newMemory(), input({ state: { ...state, mastering: 2 } }), 1 / 30).face).toBe('processing')
    expect(stepBot(newMemory(), input({ state: { ...state, tutorBusy: true } }), 1 / 30).face).toBe('think')
    expect(stepBot(newMemory(), input({ touching: true }), 1 / 30).face).toBe('focused')
    expect(stepBot(newMemory(), input({ problem: true }), 1 / 30).face).toBe('error')
    expect(stepBot(newMemory(), input({ frameAge: 5 }), 1 / 30).face).toBe('confused')
    expect(stepBot(newMemory(), input(), 1 / 30).face).toBe('confident')        // standing by: the look he was designed with
    expect(stepBot(newMemory(), input({ pointer: { x: 0.4, y: 0.1 }, pointerAge: 0.1 }), 1 / 30).face).toBe('calm')        // watching the pointer: the round, attentive eyes
  })
  it('shows the sound on its chest, a warning when it clips and nothing when bypassed', () => {
    expect(stepBot(newMemory(), input({ frame: playing }), 1 / 30).chest).toBe('wave')
    expect(stepBot(newMemory(), input({ frame: { ...playing, clip: true } }), 1 / 30).chest).toBe('warn')
    expect(stepBot(newMemory(), input({ state: { ...state, bypass: true } }), 1 / 30).chest).toBe('off')
    expect(stepBot(newMemory(), input({ state: { ...state, listening: true } }), 1 / 30).chest).toBe('progress')
  })
  it('waves when clicked', () => { expect(stepBot(newMemory(), input({ clicked: true }), 1 / 30).oneShot).toBe('Wave') })
  it('turns towards a moving pointer and back to the front when it rests', () => {
    const m = newMemory()
    expect(run(m, input({ pointer: { x: 1, y: -0.5 }, pointerAge: 0 }), 1).look.x).toBeGreaterThan(0.9)
    expect(Math.abs(run(m, input({ pointer: { x: 1, y: -0.5 }, pointerAge: 10 }), 2).look.x)).toBeLessThan(0.05)
  })
  it('stops dancing if the engine goes quiet', () => {
    const out = run(newMemory(), input({ frame: playing, frameAge: 2 }), 1)
    expect(out.base).toBe('Idle'); expect(out.energy).toBeLessThan(0.05); expect(out.line).toMatch(/Waiting/)
  })
  it('finds something to do when left idle', () => {
    const m = newMemory(7); const seen = new Set<string>()
    for (let t = 0; t < 120; t += 1 / 30) { const o = stepBot(m, input(), 1 / 30); seen.add(o.base); if (o.oneShot) seen.add(o.oneShot) }
    expect(seen.has('IdleLook') || seen.has('IdleStretch')).toBe(true)
  })
  it('shows how hard the compressor is working', () => {
    expect(stepBot(newMemory(), input({ frame: { ...playing, gr: [9, 0, 3] } }), 1 / 30).squeeze).toBeCloseTo(1)
  })
})

describe('the robot shows what the conversation and the lessons are really doing', () => {
  it('stays at the console while a change of his is being heard, and says so', () => {
    const out = run(newMemory(), input({ frame: playing, offer: true }), 1)
    expect(out.base).toBe('Work'); expect(out.line).toContain('Keep it, or put it back')
    expect(run(newMemory(), input({ frame: playing }), 1).base).toBe('Groove')        // and not otherwise
  })
  it('says when the practice booth, not the track, is what is being heard', () => {
    expect(run(newMemory(), input({ booth: true }), 0.5).line).toContain('practice booth')
    expect(run(newMemory(), input(), 0.5).line).toBe('Standing by.')
  })
  it('thinks while the plugin listens to the track', () => {
    const out = run(newMemory(), input({ frame: playing, state: { ...state, listening: true } }), 1)
    expect(out.base).toBe('Think'); expect(out.line).toBe('Listening to this track.')
  })
})

describe('groove timing', () => {
  it('maps the beat position onto the two-beat clip', () => {
    expect(grooveTime(0, 2)).toBe(0); expect(grooveTime(1, 2)).toBe(1); expect(grooveTime(2, 2)).toBe(0)
    expect(grooveTime(5.5, 2)).toBeCloseTo(1.5); expect(grooveTime(-0.5, 2)).toBeCloseTo(1.5)
  })
})
