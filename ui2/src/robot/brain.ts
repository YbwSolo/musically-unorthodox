import type { Frame, SlowState } from '../bridge/protocol'

// What the robot is doing and why. This file has no drawing in it: it turns what the engine reports into a
// small description of behaviour (which movement, which face, where to look), and the scene acts it out.
// Keeping it apart is what lets it be tested without a graphics card.

export type BaseClip = 'Idle' | 'IdleLook' | 'Groove' | 'Think' | 'Sleep' | 'Work'
export type OneShot = 'Wave' | 'Flinch' | 'Cheer' | 'IdleStretch'
export type Face = 'confident' | 'calm' | 'groove' | 'alert' | 'think' | 'sleep' | 'happy' | 'excited' | 'focused' | 'listening' | 'confused' | 'surprised' | 'error' | 'processing' | 'wave'
export type Chest = 'wave' | 'progress' | 'ok' | 'warn' | 'off'

export interface BotInput {
  frame: Frame
  state: SlowState | null
  /** seconds since the engine last sent a frame; a silent bridge must not leave the robot dancing */
  frameAge: number
  /** pointer position across the plugin window, -1..1 with 0,0 at the robot's head; null when it has left */
  pointer: { x: number; y: number } | null
  pointerAge: number            // seconds since the pointer last moved
  clicked: boolean              // the robot was clicked since the last step
  /** a control is being moved right now: the robot watches what you are doing */
  touching?: boolean
  /** something went wrong that the person should know about (an update that failed) */
  problem?: boolean
  /** a change MU-01 made is being heard and has not been kept or put back yet */
  offer?: boolean
  /** a lesson's practice booth is playing: what is heard is the booth, not the track */
  booth?: boolean
}

export interface BotOutput {
  base: BaseClip
  oneShot: OneShot | null       // start this now (once)
  face: Face
  /** head turn towards what it is looking at: yaw and pitch, -1..1 */
  look: { x: number; y: number }
  energy: number                // 0..1, how loud things are, smoothed
  pulse: number                 // 0..1, peaks on each beat while the song plays
  beatLocked: boolean           // the groove is tied to the song's beat position (false: free-running at the tempo)
  squeeze: number               // 0..1, how hard the compressor and limiter are working
  chest: Chest                  // what the chest display shows
  line: string                  // what it is doing, in words, for the status strip
}

export interface BotMemory {
  energy: number
  lookX: number
  lookY: number
  alertFor: number
  happyFor: number
  flinchCooldown: number
  idleTimer: number
  nextIdleBreak: number
  idleBreak: 'IdleLook' | null
  idleBreakFor: number
  wasClipping: boolean
  lastFinish: number
  lastMastering: number
  lastLessons: number
  lastPreset: string | null
  seed: number
}

export function newMemory(seed = 1): BotMemory {
  return { energy: 0, lookX: 0, lookY: 0, alertFor: 0, happyFor: 0, flinchCooldown: 0, idleTimer: 0, nextIdleBreak: 9, idleBreak: null, idleBreakFor: 0,
           wasClipping: false, lastFinish: 0, lastMastering: 0, lastLessons: -1, lastPreset: null, seed }
}

// a small repeatable random number, so behaviour can be tested exactly
function random(m: BotMemory): number {
  m.seed = (m.seed * 1664525 + 1013904223) >>> 0
  return m.seed / 4294967296
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const approach = (from: number, to: number, dt: number, seconds: number) => from + (to - from) * (1 - Math.exp(-dt / seconds))

export const FINISH_DONE = 3
export const MASTER_DONE = 4

export function stepBot(m: BotMemory, input: BotInput, dt: number): BotOutput {
  const { frame, state } = input
  const live = input.frameAge < 0.6
  const playing = live && frame.play && frame.sound
  const bypassed = !!state?.bypass
  // thinking: listening to the track or answering a question. At the console: an assistant is changing the
  // settings, or the person is moving a control right now. Neither is ever shown for its own sake.
  const assisting = !!state && ((state.finish > 0 && state.finish < FINISH_DONE) || (state.mastering > 0 && state.mastering < MASTER_DONE))
  const thinking = !!state && (state.listening || state.tutorBusy)
  const atConsole = assisting || !!input.touching || !!input.offer

  // how loud: momentary loudness from -50 (nothing) to -8 (very loud), quick to rise and slower to fall
  const target = live && frame.sound ? clamp01((frame.mo + 50) / 42) : 0
  m.energy = approach(m.energy, target, dt, target > m.energy ? 0.06 : 0.35)

  let oneShot: OneShot | null = null
  m.alertFor = Math.max(0, m.alertFor - dt)
  m.happyFor = Math.max(0, m.happyFor - dt)
  m.flinchCooldown = Math.max(0, m.flinchCooldown - dt)

  // clipping: flinch once as it starts, then stay worried for a moment
  const clipping = live && frame.clip
  if (clipping && !m.wasClipping && m.flinchCooldown <= 0 && !bypassed) { oneShot = 'Flinch'; m.flinchCooldown = 1.2 }
  if (clipping) m.alertFor = 1.5
  m.wasClipping = clipping

  // good news: an assistant finished, a lesson was completed, a preset was loaded
  if (state) {
    const finished = (state.finish === FINISH_DONE && m.lastFinish !== FINISH_DONE && m.lastFinish !== 0) || (state.mastering === MASTER_DONE && m.lastMastering !== MASTER_DONE && m.lastMastering !== 0)
    const learned = m.lastLessons >= 0 && state.lessonsDone > m.lastLessons
    const loaded = m.lastPreset !== null && state.preset !== m.lastPreset && state.preset !== ''
    if ((finished || learned) && !oneShot) { oneShot = 'Cheer'; m.happyFor = 2.5 }
    else if (loaded) m.happyFor = 1.2
    m.lastFinish = state.finish; m.lastMastering = state.mastering; m.lastLessons = state.lessonsDone; m.lastPreset = state.preset
  }
  if (input.clicked && !oneShot && !bypassed) { oneShot = 'Wave'; m.happyFor = Math.max(m.happyFor, 2.0) }

  // the movement underneath everything
  let base: BaseClip = 'Idle'
  if (bypassed) base = 'Sleep'
  else if (thinking) base = 'Think'
  else if (atConsole) base = 'Work'
  else if (playing) base = 'Groove'

  // when nothing is happening it does not stand like a statue: now and then it looks around or stretches
  if (base === 'Idle') {
    m.idleTimer += dt
    if (m.idleBreak) {
      m.idleBreakFor -= dt
      if (m.idleBreakFor <= 0) { m.idleBreak = null; m.idleTimer = 0; m.nextIdleBreak = 8 + 8 * random(m) }
      else base = m.idleBreak
    } else if (m.idleTimer > m.nextIdleBreak && !oneShot) {
      if (random(m) < 0.5) { m.idleBreak = 'IdleLook'; m.idleBreakFor = 6; base = 'IdleLook' }
      else { oneShot = 'IdleStretch'; m.idleTimer = 0; m.nextIdleBreak = 10 + 8 * random(m) }
    }
  } else { m.idleTimer = 0; m.idleBreak = null }

  // where it looks: at the pointer while the pointer is moving, back to the front when it rests
  const following = !!input.pointer && input.pointerAge < 4 && base !== 'Sleep'
  const lx = following ? Math.max(-1, Math.min(1, input.pointer!.x)) : 0
  const ly = following ? Math.max(-1, Math.min(1, input.pointer!.y)) : 0
  m.lookX = approach(m.lookX, lx, dt, 0.18)
  m.lookY = approach(m.lookY, ly, dt, 0.18)

  // The face says what is really going on, most urgent first. Nothing here is random.
  const working = !!state && ((state.finish > 0 && state.finish < FINISH_DONE) || (state.mastering > 0 && state.mastering < MASTER_DONE))
  // standing by, he wears the look he was designed with: the confident angled eyes. While he is following the
  // pointer they open into the rounder, attentive ones.
  let face: Face = following ? 'calm' : 'confident'
  if (bypassed) face = 'sleep'
  else if (input.problem) face = 'error'
  else if (m.alertFor > 0) face = 'alert'
  else if (m.happyFor > 1.4) face = 'excited'
  else if (m.happyFor > 0) face = 'happy'
  else if (state?.listening) face = 'listening'
  else if (working) face = 'processing'
  else if (state?.tutorBusy) face = 'think'
  else if (input.touching) face = 'focused'
  else if (playing) face = 'groove'
  else if (!live) face = 'confused'
  const chest: Chest = bypassed ? 'off' : m.alertFor > 0 || input.problem ? 'warn' : m.happyFor > 0 ? 'ok' : working || state?.listening ? 'progress' : 'wave'

  const beatLocked = playing && frame.beats !== null
  const beatPhase = beatLocked ? ((frame.beats! % 1) + 1) % 1 : 0
  const pulse = playing ? (beatLocked ? Math.exp(-beatPhase * 5) : m.energy) : 0
  const squeeze = live ? clamp01((frame.gr[0] + frame.gr[2]) / 12) : 0

  let line = 'Standing by.'
  if (bypassed) line = 'Bypassed. Nothing is being processed.'
  else if (m.alertFor > 0) line = 'That clipped. Turn the output down a little.'
  else if (state?.listening) line = 'Listening to this track.'
  else if (state && state.finish > 0 && state.finish < FINISH_DONE) line = 'Working on this track.'
  else if (state && state.mastering > 0 && state.mastering < MASTER_DONE) line = 'Working on the master.'
  else if (state?.tutorBusy) line = 'Thinking about your question.'
  else if (input.offer) line = 'You are hearing my change. Keep it, or put it back.'
  else if (input.booth) line = 'In the practice booth. Nothing here touches your mix.'
  else if (input.touching) line = 'Following your changes on the console.'
  else if (playing) line = frame.bpmKnown ? `Playing at ${Math.round(frame.bpm)} BPM.` : 'Playing.'
  else if (live && frame.sound) line = 'Hearing sound, but the song is stopped.'
  else if (!live) line = 'Waiting for the audio engine.'

  return { base, oneShot, face, look: { x: m.lookX, y: m.lookY }, energy: m.energy, pulse, beatLocked, squeeze, chest, line }
}

/** Where in the two-beat groove the song is, as a time in seconds within a clip that lasts `clipSeconds`. */
export function grooveTime(beats: number, clipSeconds: number): number {
  const twoBeats = ((beats % 2) + 2) % 2
  return (twoBeats / 2) * clipSeconds
}
