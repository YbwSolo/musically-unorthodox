// The messages that cross between the page and the audio engine. This file mirrors Source/ui2/Bridge.h:
// change one and the other must change with it (PROTOCOL goes up when an old page could no longer talk to a
// new engine).
export const PROTOCOL = 1

/** [value in real units, value from 0 to 1 as the host sees it, the value as text] */
export type ParamValue = [real: number, norm: number, text: string]

export interface ParamMeta {
  name: string
  unit: string
  min: number
  max: number
  def: number
  defN: number
  kind: 'float' | 'choice' | 'bool'
  choices?: string[]
  /** what the control does, in plain words (the same text as the classic interface's info bar) */
  help?: string
}

/** gfx: 3 high, 2 standard, 1 low, 0 performance (almost still). bot: the robot on or off. */
export interface Options { fps: number; quality: number; bot: number; gfx: number }

export interface Hello {
  proto: number
  version: string
  build: number
  preview: boolean
  platform: string
  eqBands: number
  curvePoints: number
  curveHz: [number, number]
  size: number
  options: Options
}

/** Sent about thirty times a second while the window is showing. Levels are in dB, reductions are positive dB. */
export interface Frame {
  t: number
  pk: [number, number]
  mo: number
  st: number
  tp: number
  clip: boolean
  gr: [comp: number, deEsser: number, limiter: number]
  play: boolean
  bpm: number
  bpmKnown: boolean
  beats: number | null
  secs: number
  note: number
  sound: boolean
  /** this window is the one in use (draw at full rate), and the host program is in front */
  lead: boolean
  fg: boolean
}

/** range: how far a dynamic band may move (dB, 0 for a fixed band); thr: the level it starts moving at */
export interface EqBand { on: boolean; type: number; f: number; g: number; q: number; dyn: boolean; range?: number; thr?: number }
/** reach: the curve with every dynamic band at the end of its travel (only sent when there is one) */
export interface EqState { on: boolean; fs: number; bands: EqBand[]; curve: number[]; reach?: number[] }
/** dyn: how far each dynamic EQ band is moving right now, in dB */
/** the courses of the classic Learn tab, as words. tab: which page of the plugin the lesson is about (0 mix, 1 EQ, 2 dynamics, 3 tone, 4 tune, 5 FX, 6 master, -1 none) */
export interface CourseLesson { id: string; chapter: string; title: string; level: number; tab: number; try: string; steps: { title: string; text: string }[] }
export interface CourseTrack { name: string; about: string; lessons: CourseLesson[] }
/** the mastering assistant. stage: 0 idle, 1 listening, 2 settling, 3 checking its own work, 4 done */
export interface Mastering {
  master: boolean; stage: number; reference: boolean; referenceName: string; seconds: number; need: number; check: number; canUndo: boolean; measured: boolean; compare: number
  detected: string[]; processing: string[]; left: string[]; notes: string[]; report: string[]
}
/** Smart Stutter. step is the length of one repeat in beats; fade, speed and spread run 0 to 1; pitch is the semitones the first repeat starts away from the word. */
export interface StutterSettings { on: boolean; repeats: number; step: number; gate: number; fade: number; speed: number; pitch: number; spread: number; reverse: boolean; level: number }
export interface StutterSlice { start: number; length: number }
/** wave: the loudest sample in each of its stretches of the captured phrase. found: where sounds begin (level jumps, not recognised words). placed: the phrase was captured with the song playing, so the run has a place in it. */
export interface Stutter {
  capturing: boolean; waiting: boolean; seconds: number; max: number; have: boolean; slice: boolean; placed: boolean
  wave: number[]; found: StutterSlice[]; chosen: StutterSlice; songAt: number; runSeconds: number; hits?: number; bpm: number; settings: StutterSettings
}
/** every track in the song that has the plugin on it */
export interface SessionTrack { slot: number; name: string; role: string; master: boolean; lufs: number; trim: number; playing: boolean; me: boolean }
export interface Session { tracks: SessionTrack[] }
export interface Spec { pre: number[]; post: number[]; dyn?: number[] }

export interface SlowState {
  role: string
  roleName: string
  master: boolean
  bypass: boolean
  preset: string
  sound: string
  finish: number
  mastering: number
  listening: boolean
  tutorReady: boolean
  tutorBusy: boolean
  tutorAnswers: number
  lessonsDone: number
  /** phase: 0 idle, 1 checking, 2 up to date, 3 available, 4 downloading, 5 installing, 6 installed, 7 failed */
  update: { phase: number; build: number; version: string; message: string; notes: string; percent: number }
  track: string
  instances: number
  /** which generation of the sound engine this instance runs, and the newest there is */
  engine?: number
  engineNewest?: number
  /** the language model MU-01 thinks with. setup: 0 unsupported, 1 not installed, 2 downloading, 3 ready, 4 failed */
  tutor?: { setup: number; model: string; progress: number; message: string; offer: string; offerMb: number; builtIn: boolean }
  /** a control has moved since the loaded preset was loaded */
  edited?: boolean
  canUndo?: boolean
  canRedo?: boolean
  /** which of the two sets of settings is in use: 0 is A, 1 is B */
  ab?: number
}

export type PageId = 'overview' | 'eq' | 'dynamics' | 'tone' | 'tune' | 'fx' | 'master' | 'presets' | 'learn' | 'setup'

/** The Dynamics page's scope. lv and gr are the points written since the last message (one every 10 ms). */
export interface Dyn { lv: number[]; gr: number[]; in: number; out: number; comp: number; gate: number; ds: number; ess: number }

export interface PresetEntry { i: number; name: string; about: string; category?: string; role?: string }
export interface PresetList {
  chains: PresetEntry[]
  sounds: PresetEntry[]
  tools: { id: string; name: string; about: string; loaded: string; presets: PresetEntry[] }[]
  mine: { scope: string; name: string; about: string }[]
  loaded: string; edited: boolean; sound: string
}
export interface PresetsAnswer { action: string; ref?: number; ok: boolean; text: string; list: PresetList }

/** One turn of the conversation with MU-01. state: 1 being heard (an open offer), 2 kept, 3 put back, 4 carried into a later offer. */
export interface Turn { you: boolean; text: string; lines?: string[]; token?: number; state?: number; model?: boolean }
export interface Talk { turns: Turn[]; busy: '' | 'thinking' | 'listening'; listened: number; offer: number; hearing: boolean; findings: number; model: string; version: number }

export interface BoothSettings {
  tool: number; bypass: boolean
  threshold: number; ratio: number; attack: number; release: number; makeup: number
  eqType: number; eqFreq: number; eqGain: number; eqQ: number; eqSolo: boolean
  rvType: number; rvDecay: number; rvMix: number; rvPre: number; rvSize: number
}
export interface BoothPicture {
  before: number[]; after: number[]; reduction: number[]; curve: number[]; spectrum: number[]; decay: number[]
  tailSeconds: number; rt60: number; maxReduction: number; avgReduction: number
  peakBefore: number; peakAfter: number; loudBefore: number; loudAfter: number; crestBefore: number; crestAfter: number; spreadBefore: number; spreadAfter: number
}
export interface Practice {
  ref?: number
  armed: boolean; playing: boolean; source: string; head: number; gr: number; capture: number; captured: boolean; seconds: number
  peakDb?: number; settings?: BoothSettings; picture?: BoothPicture
}

/** One thing asked of the plugin: a command from the catalogue with its settings by name, e.g.
    { do: 'comp.set', threshold: -24, ratio: 4 }. The plugin checks every name and every value. */
export type CommandRequest = { do: string } & Record<string, string | number | boolean>
export interface CommandAnswer {
  action: string; ref?: number
  ok?: boolean; token?: number; error?: string
  /** what the plan would change, in words, and item by item */
  summary?: string[]; changes?: { id: string; label: string; from: string; to: string }[]
  commands?: { do: string; title: string; about: string; args: Record<string, { type: string; min?: number; max?: number; unit?: string; choices?: string[]; about?: string; now?: string; required?: boolean }> }[]
  did?: string
  canUndo: boolean; canRedo: boolean; previewing: number
}

export type Call =
  | { op: 'hello'; proto: number }
  | { op: 'subscribe'; ids: string[] }
  | { op: 'active' }
  | { op: 'begin' | 'end'; id: string }
  | { op: 'set'; id: string; n: number }
  | { op: 'set'; id: string; v: number }
  | { op: 'option'; key: keyof Options; value: number }
  | { op: 'stats'; data: Record<string, unknown> }
  | { op: 'size'; value: number }
  | { op: 'update'; action: 'check' | 'install' }
  | { op: 'command'; action: 'list' | 'plan' | 'preview' | 'apply' | 'discard' | 'undo' | 'redo' | 'status'; ref?: number; token?: number; on?: boolean; commands?: CommandRequest[] }
  | { op: 'view'; page: PageId }
  | { op: 'action'; name: 'comp.auto' | 'key.find' | 'reverb.fit' | 'tone.fit' | 'eq.reset'; ref?: number }
  | { op: 'ab' }
  | { op: 'course'; done?: string }
  | { op: 'mastering'; action: 'status' | 'start' | 'finish' | 'cancel' | 'restyle' | 'undo' | 'beMaster' | 'refStart' | 'refFinish' | 'refFile' | 'refClear' | 'compare'; mode?: number }
  | ({ op: 'stutter'; action: 'status' | 'capture' | 'stop' | 'word' | 'slice' | 'set' | 'audition' | 'clear'; word?: number; start?: number; length?: number } & Partial<StutterSettings>)
  | { op: 'session'; action: 'list' | 'balance' | 'back' | 'trim'; slot?: number; db?: number }
  | { op: 'presets'; action: 'list' | 'apply' | 'save' | 'delete' | 'rename' | 'import' | 'export' | 'folder'; ref?: number; kind?: 'chain' | 'sound' | 'tool' | 'mine'; index?: number; scope?: string; name?: string; to?: string; replace?: boolean }
  | { op: 'assistant'; action: 'say' | 'keep' | 'putBack' | 'compare' | 'clear' | 'status' | 'context'; text?: string; on?: boolean }
  | ({ op: 'practice'; action: 'open' | 'close' | 'example' | 'capture' | 'play' | 'set' | 'picture'; ref?: number; name?: string; ring?: number; on?: boolean; picture?: boolean } & Partial<BoothSettings>)
  | { op: 'tutor'; action: 'install' | 'cancel' | 'remove' | 'refresh' }
  | { op: 'engine'; value: number }
  | { op: 'interface'; value: 'classic' }

export interface EngineEvents {
  'mu:hello': Hello
  'mu:params': { meta?: Record<string, ParamMeta>; values: Record<string, ParamValue>; unknown?: string[] }
  'mu:frame': Frame
  'mu:eq': EqState
  'mu:spec': Spec
  'mu:state': SlowState
  'mu:error': { op: string; why: string }
  'mu:command': CommandAnswer
  'mu:dyn': Dyn
  'mu:presets': PresetsAnswer
  'mu:session': Session
  'mu:mastering': Mastering
  'mu:stutter': Stutter
  'mu:course': { tracks: CourseTrack[]; done: string[] }
  'mu:note': { name: string; text: string; ref?: number }
  'mu:assistant': Talk
  'mu:practice': Practice
  'mu:pause': { on: boolean }
  'mu:opened': { ms: number }
  'mu:bye': Record<string, never>
}

export const SILENT_FRAME: Frame = {
  t: 0, pk: [-120, -120], mo: -120, st: -120, tp: -120, clip: false, gr: [0, 0, 0],
  play: false, bpm: 120, bpmKnown: false, beats: null, secs: 0, note: 0, sound: false, lead: true, fg: true,
}

export const eqId = (band: number, what: 'On' | 'Type' | 'Freq' | 'Gain' | 'Q') => `eqB${band}${what}`
