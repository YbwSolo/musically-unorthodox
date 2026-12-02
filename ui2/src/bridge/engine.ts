import { useSyncExternalStore } from 'react'
import { connect, type Backend } from './backend'
import { PROTOCOL, SILENT_FRAME, type BoothSettings, type Call, type CommandAnswer, type CommandRequest, type Dyn, type EqState, type Frame, type Hello, type Options, type CourseTrack, type Mastering, type Stutter, type StutterSettings, type PageId, type ParamMeta, type Session, type ParamValue, type Practice, type PresetList, type PresetsAnswer, type SlowState, type Spec, type Talk } from './protocol'

// What the page knows about the engine, kept in one place.
//
// Fast things (the frame, the spectrum) are plain fields that the drawing loops read whenever they draw: thirty
// messages a second must not cause thirty React renders. Slow things (parameters, the EQ, the state) notify the
// components that use them.
type Listener = () => void

class Engine {
  backend: Backend
  hello: Hello | null = null
  frame: Frame = SILENT_FRAME
  frameAt = 0                 // performance.now() when the last frame arrived
  frames = 0
  spec: Spec | null = null
  specVersion = 0
  eq: EqState | null = null
  state: SlowState | null = null
  paused = false
  closing = false              // the plugin window is going: say nothing more
  openedMs = 0                 // how long the plugin window took to become usable, as the plugin measured it
  lastError = ''
  options: Options = { fps: 60, quality: 1, bot: 1, gfx: 2 }
  size = 1                    // window size: 0 compact, 1 standard, 2 large
  /** The page protecting the computer from itself: 0 as chosen, 1 held to low graphics, 2 held to performance mode,
      3 robot switched off. Set when 3D cannot keep up; never saved; cleared when the person chooses again. */
  governor = 0
  /** the graphics mode in force: what was chosen, unless the safeguard has stepped it down */
  gfx() { return this.governor === 0 ? this.options.gfx : this.governor === 1 ? Math.min(this.options.gfx, 1) : 0 }
  unknown: string[] = []
  meta = new Map<string, ParamMeta>()
  values = new Map<string, ParamValue>()
  /** the parameter the person touched last, and when: the robot looks at what you are doing */
  touched = { id: '', at: 0 }

  private listeners = new Map<string, Set<Listener>>()
  private held = new Set<string>()
  private wanted = new Set<string>()
  private subscribeTimer = 0

  constructor() {
    this.backend = connect()
    const b = this.backend
    b.on('mu:hello', (h) => {
      this.hello = h
      this.options = { ...h.options, gfx: h.options.gfx ?? 2 }
      this.size = h.size
      this.notify('hello'); this.notify('options')
      if (this.wanted.size) b.call({ op: 'subscribe', ids: [...this.wanted] })
    })
    b.on('mu:params', (p) => {
      // a control the engine does not have is a mistake in the page: remembered, so the checks can say which
      if (p.unknown) for (const id of p.unknown) if (!this.unknown.includes(id)) this.unknown.push(id)
      if (p.meta) for (const [id, m] of Object.entries(p.meta)) this.meta.set(id, m)
      for (const [id, v] of Object.entries(p.values)) {
        // while a control is held the hand decides its position (an echo arriving late would tug it back), but the
        // engine's figure and wording are still shown
        const cur = this.values.get(id)
        this.values.set(id, this.held.has(id) && cur ? [v[0], cur[1], v[2]] : v)
        this.notify('p:' + id)
      }
    })
    b.on('mu:frame', (f) => { this.frame = f; this.frameAt = performance.now(); this.frames++ })
    b.on('mu:spec', (s) => { this.spec = s; this.specVersion++ })
    b.on('mu:eq', (e) => { this.eq = e; this.notify('eq') })
    b.on('mu:state', (s) => { this.state = s; this.notify('state') })
    b.on('mu:error', (e) => { this.lastError = `${e.op}: ${e.why}`; this.notify('error') })
    b.on('mu:command', (a) => {
      this.history = { canUndo: a.canUndo, canRedo: a.canRedo, previewing: a.previewing }
      this.notify('history')
      if (a.ref !== undefined) { const done = this.waiting.get(a.ref); this.waiting.delete(a.ref); done?.(a) }
    })
    b.on('mu:dyn', (d) => {
      // the scope's own history: the newest points pushed on, the oldest dropped off
      for (let i = 0; i < d.lv.length; i++) { this.scope.lv[this.scope.at] = d.lv[i]; this.scope.gr[this.scope.at] = d.gr[i]; this.scope.at = (this.scope.at + 1) % SCOPE }
      this.dyn = d; this.dynAt = performance.now()
    })
    b.on('mu:session', (s) => { this.session = s; this.notify('session') })
    b.on('mu:mastering', (m) => { this.mastering = m; this.notify('mastering') })
    b.on('mu:stutter', (m) => { this.stutter = m; this.notify('stutter') })
    b.on('mu:course', (c) => { this.courses = c.tracks; this.lessonsDone = new Set(c.done ?? []); this.notify('courses'); this.notify('lessonsDone') })
    b.on('mu:presets', (a) => {
      this.presets = a.list; this.notify('presets')
      // an answer that comes later, after the system's file window has been used
      if (a.ref === undefined && a.text) { this.presetNote = { text: a.text, at: performance.now() }; this.notify('presetNote') }
      if (a.ref !== undefined) { const done = this.waitingPresets.get(a.ref); this.waitingPresets.delete(a.ref); done?.(a) }
    })
    b.on('mu:note', (n) => { this.note = { ...n, at: performance.now() }; this.notify('note') })
    b.on('mu:assistant', (t) => { this.talk = t; this.notify('talk') })
    b.on('mu:practice', (p) => {
      // the light, frequent message carries no picture: keep the last one
      this.practice = { ...p, settings: p.settings ?? this.practice?.settings, picture: p.picture ?? (p.armed ? this.practice?.picture : undefined), peakDb: p.peakDb ?? this.practice?.peakDb }
      if (p.picture || !p.armed) this.notify('practice')
      this.notify('practiceLive')
    })
    b.on('mu:pause', (p) => { this.paused = p.on; this.notify('paused') })
    b.on('mu:opened', (o) => { this.openedMs = o.ms; this.notify('hello') })
    b.on('mu:bye', () => { this.closing = true; this.paused = true; this.notify('paused') })
    // the pointer coming into this window makes it the one that draws at full rate
    let lastActive = 0
    window.addEventListener('pointermove', () => {
      const now = performance.now()
      if (this.frame.lead || now - lastActive < 700) return
      lastActive = now
      this.send({ op: 'active' })
    })
    b.call({ op: 'hello', proto: PROTOCOL })
  }

  private send(c: Call) { if (!this.closing) this.backend.call(c) }

  subscribe(key: string, fn: Listener) {
    let set = this.listeners.get(key)
    if (!set) this.listeners.set(key, (set = new Set()))
    set.add(fn)
    return () => { set!.delete(fn) }
  }
  private notify(key: string) { this.listeners.get(key)?.forEach((fn) => fn()) }

  /** Ask the engine for these parameters. Requests made in the same moment go out as one message. */
  want(ids: string[]) {
    let added = false
    for (const id of ids) if (!this.wanted.has(id)) { this.wanted.add(id); added = true }
    if (!added || this.subscribeTimer) return
    this.subscribeTimer = window.setTimeout(() => {
      this.subscribeTimer = 0
      if (this.hello) this.send({ op: 'subscribe', ids: [...this.wanted] })
    }, 0)
  }

  begin(id: string) {
    if (this.held.has(id)) return
    this.held.add(id)
    this.touched = { id, at: performance.now() }
    this.send({ op: 'begin', id })
  }
  end(id: string) {
    if (!this.held.delete(id)) return
    this.send({ op: 'end', id })
  }
  /** Set from a position between 0 and 1. The shown value follows the hand at once; the engine's own figure replaces it when the control is let go. */
  setNorm(id: string, n: number) {
    n = Math.min(1, Math.max(0, n))
    const cur = this.values.get(id)
    if (cur) { this.values.set(id, [cur[0], n, cur[2]]); this.notify('p:' + id) }
    this.touched = { id, at: performance.now() }
    this.send({ op: 'set', id, n })
  }
  /** Set in real units (Hz, dB). */
  setReal(id: string, v: number) {
    const cur = this.values.get(id)
    if (cur) { this.values.set(id, [v, cur[1], cur[2]]); this.notify('p:' + id) }
    this.touched = { id, at: performance.now() }
    this.send({ op: 'set', id, v })
  }
  /** One complete change: press, set, release. */
  tap(id: string, v: number) { this.begin(id); this.setReal(id, v); this.end(id) }

  escalate() {
    if (this.governor >= 3) return
    const now = this.gfx()
    this.governor = now > 1 ? 1 : now === 1 ? 2 : 3
    this.notify('options')
  }
  setOption(key: keyof Options, value: number) {
    if (key !== 'fps') this.governor = 0
    this.options = { ...this.options, [key]: value }
    this.notify('options')
    this.send({ op: 'option', key, value })
  }
  setSize(value: number) { this.size = value; this.notify('options'); this.send({ op: 'size', value }) }
  update(action: 'check' | 'install') { this.send({ op: 'update', action }) }

  // ---- commands: the checked, previewable, undoable way to change settings without a hand on a control
  history = { canUndo: false, canRedo: false, previewing: 0 }
  private waiting = new Map<number, (a: CommandAnswer) => void>()
  private nextRef = 1
  private ask(call: Omit<Extract<Call, { op: 'command' }>, 'op' | 'ref'>): Promise<CommandAnswer> {
    return new Promise((resolve) => {
      const ref = this.nextRef++
      this.waiting.set(ref, resolve)
      this.send({ op: 'command', ref, ...call })
      window.setTimeout(() => { if (this.waiting.delete(ref)) resolve({ action: call.action, ok: false, error: 'The plugin did not answer.', canUndo: false, canRedo: false, previewing: 0 }) }, 4000)
    })
  }
  /** every command there is, with each setting's range and choices */
  commandList() { return this.ask({ action: 'list' }) }
  /** check a request and get back what it would change; nothing is changed yet */
  plan(commands: CommandRequest[]) { return this.ask({ action: 'plan', commands }) }
  preview(token: number, on: boolean) { return this.ask({ action: 'preview', token, on }) }
  apply(token: number) { this.touched = { id: 'command', at: performance.now() }; return this.ask({ action: 'apply', token }) }
  discard(token: number) { return this.ask({ action: 'discard', token }) }
  undo() { this.touched = { id: 'command', at: performance.now() }; return this.ask({ action: 'undo' }) }
  redo() { this.touched = { id: 'command', at: performance.now() }; return this.ask({ action: 'redo' }) }
  // ---- which page is showing: the engine sends only what that page draws
  page: PageId = 'overview'
  view(page: PageId) { if (page === this.page) return; this.page = page; this.notify('page'); this.send({ op: 'view', page }) }

  // ---- the Dynamics page
  dyn: Dyn | null = null
  dynAt = 0
  scope = { lv: new Float32Array(SCOPE).fill(-100), gr: new Float32Array(SCOPE), at: 0 }
  note: { name: string; text: string; at: number } | null = null
  action(name: Extract<Call, { op: 'action' }>['name']) { this.touched = { id: 'command', at: performance.now() }; this.send({ op: 'action', name }) }

  switchAB() { this.send({ op: 'ab' }) }

  // ---- the course library: asked for once, when the Learn page first needs it
  courses: CourseTrack[] | null = null
  /** the lessons that have been finished: one record, shared with the classic Learn tab */
  lessonsDone: Set<string> = new Set()
  wantCourses() { if (!this.courses) this.send({ op: 'course' }) }
  finishLesson(id: string) { this.send({ op: 'course', done: id }) }

  // ---- the mastering assistant
  mastering: Mastering | null = null
  masteringCall(action: Extract<Call, { op: 'mastering' }>['action'], mode?: number) { this.send({ op: 'mastering', action, ...(mode !== undefined ? { mode } : {}) }) }

  // ---- Smart Stutter
  stutter: Stutter | null = null
  stutterCall(action: Extract<Call, { op: 'stutter' }>['action'], more: Partial<StutterSettings> & { word?: number; start?: number; length?: number } = {}) { this.send({ op: 'stutter', action, ...more }) }

  // ---- the session: every track with the plugin on it
  session: Session | null = null
  sessionCall(action: 'list' | 'balance' | 'back' | 'trim', slot?: number, db?: number) { this.send({ op: 'session', action, ...(slot !== undefined ? { slot, db } : {}) }) }

  // ---- presets
  presetNote: { text: string; at: number } | null = null
  /** import, export and the presets folder open the system's own windows: the answer comes when the person is done there */
  presetFile(action: 'import' | 'export' | 'folder', scope = 'chain', name = '') { this.send({ op: 'presets', action, scope, name }) }
  presets: PresetList | null = null
  private waitingPresets = new Map<number, (a: PresetsAnswer) => void>()
  presetCall(call: Omit<Extract<Call, { op: 'presets' }>, 'op' | 'ref'>): Promise<PresetsAnswer | null> {
    return new Promise((resolve) => {
      const ref = this.nextRef++
      this.waitingPresets.set(ref, resolve)
      if (call.action === 'apply') this.touched = { id: 'command', at: performance.now() }
      this.send({ op: 'presets', ref, ...call })
      window.setTimeout(() => { if (this.waitingPresets.delete(ref)) resolve(null) }, 5000)
    })
  }

  // ---- MU-01's conversation
  talk: Talk | null = null
  say(text: string) { this.touched = { id: 'command', at: performance.now() }; this.send({ op: 'assistant', action: 'say', text }) }
  assistant(action: 'keep' | 'putBack' | 'clear' | 'status', on?: boolean) { this.send({ op: 'assistant', action, on }) }
  compare(on: boolean) { this.send({ op: 'assistant', action: 'compare', on }) }
  lessonContext(text: string) { this.send({ op: 'assistant', action: 'context', text }) }

  // ---- the practice booth (Learn)
  practice: Practice | null = null
  booth(call: Omit<Extract<Call, { op: 'practice' }>, 'op'>) { this.send({ op: 'practice', ...call } as Call) }
  boothSet(settings: Partial<BoothSettings>, picture = true) { this.send({ op: 'practice', action: 'set', picture, ...settings } as Call) }

  tutor(action: 'install' | 'cancel' | 'remove' | 'refresh') { this.send({ op: 'tutor', action }) }
  setEngine(value: number) { this.send({ op: 'engine', value }) }
  goClassic() { this.send({ op: 'interface', value: 'classic' }) }
  reportStats(data: Record<string, unknown>) { this.send({ op: 'stats', data }) }
}

/** how many points the compressor scope keeps: five seconds at a point every 10 ms */
export const SCOPE = 500

export const engine = new Engine()
// reachable from outside the page's own code, for the plugin's web check and for looking at things by hand
;(window as unknown as { __muEngine?: Engine }).__muEngine = engine

function useKey<T>(key: string, read: () => T): T {
  return useSyncExternalStore((fn) => engine.subscribe(key, fn), read)
}
export const useHello = () => useKey('hello', () => engine.hello)
export const useSlowState = () => useKey('state', () => engine.state)
export const useEq = () => useKey('eq', () => engine.eq)
export const useOptions = () => useKey('options', () => engine.options)
export const useSize = () => useKey('options', () => engine.size)
export const useGovernor = () => useKey('options', () => engine.governor)
export const usePaused = () => useKey('paused', () => engine.paused)
export const usePage = () => useKey('page', () => engine.page)
export const usePresets = () => useKey('presets', () => engine.presets)
export const usePresetNote = () => useKey('presetNote', () => engine.presetNote)
export const useSession = () => useKey('session', () => engine.session)
export const useMastering = () => useKey('mastering', () => engine.mastering)
export const useStutter = () => useKey('stutter', () => engine.stutter)
export const useCourses = () => useKey('courses', () => engine.courses)
export const useLessonsDone = () => useKey('lessonsDone', () => engine.lessonsDone)
export const useTalk = () => useKey('talk', () => engine.talk)
export const useNote = () => useKey('note', () => engine.note)
export const usePractice = () => useKey('practice', () => engine.practice)
export const useHistory = () => useKey('history', () => engine.history)
export function useParam(id: string): { value: ParamValue | undefined; meta: ParamMeta | undefined } {
  const value = useKey('p:' + id, () => engine.values.get(id))
  return { value, meta: engine.meta.get(id) }
}
