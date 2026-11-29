import type { Backend } from './backend'
import type { Call, EngineEvents, EqBand, EqState, Frame, Hello, ParamMeta, ParamValue, SlowState } from './protocol'

// A pretend engine for working on the page in an ordinary browser and for the automated browser check.
// It answers the same messages the plugin does and plays an imaginary beat. None of this is in the plugin's
// way: inside the plugin the real backend is found first and this code never runs.
//
// mode: "play" a beat at 96 BPM, "silent" a stopped session, "clip" a beat that clips now and then.
const N = 96
const hzAt = (i: number) => 20 * Math.pow(1000, i / (N - 1))

function peakDb(band: EqBand, hz: number, fs: number): number {
  // Bell only, from the usual biquad formulas. The plugin draws its curve with the engine's own maths; this is
  // only so the stand-in has something believable to show.
  const A = Math.pow(10, band.g / 40), w0 = (2 * Math.PI * band.f) / fs, alpha = Math.sin(w0) / (2 * band.q)
  const b0 = 1 + alpha * A, b1 = -2 * Math.cos(w0), b2 = 1 - alpha * A, a0 = 1 + alpha / A, a1 = b1, a2 = 1 - alpha / A
  const w = (2 * Math.PI * hz) / fs, c1 = Math.cos(w), c2 = Math.cos(2 * w), s1 = Math.sin(w), s2 = Math.sin(2 * w)
  const num = (b0 + b1 * c1 + b2 * c2) ** 2 + (b1 * s1 + b2 * s2) ** 2
  const den = (a0 + a1 * c1 + a2 * c2) ** 2 + (a1 * s1 + a2 * s2) ** 2
  return 10 * Math.log10(num / den)
}

export function createMockBackend(mode: string): Backend {
  const listeners = new Map<string, Set<(p: unknown) => void>>()
  const send = <K extends keyof EngineEvents>(event: K, payload: EngineEvents[K]) =>
    listeners.get(event)?.forEach((fn) => fn(JSON.parse(JSON.stringify(payload))))

  const meta = new Map<string, ParamMeta>()
  const values = new Map<string, number>()            // real units
  const float = (id: string, name: string, min: number, max: number, def: number, unit = '') => { meta.set(id, { name, unit, min, max, def, defN: (def - min) / (max - min), kind: 'float' }); values.set(id, def) }
  const bool = (id: string, name: string, def: number) => { meta.set(id, { name, unit: '', min: 0, max: 1, def, defN: def, kind: 'bool' }); values.set(id, def) }
  const defaults = [[80, 0], [200, -2.5], [450, 0], [900, 1.5], [2500, 0], [4200, 3], [8000, 0], [12000, 2]]
  defaults.forEach(([f, g], b) => {
    bool(`eqB${b}On`, `Band ${b + 1}`, g !== 0 ? 1 : 0)
    float(`eqB${b}Freq`, 'Frequency', 20, 20000, f, 'Hz'); float(`eqB${b}Gain`, 'Gain', -18, 18, g, 'dB'); float(`eqB${b}Q`, 'Width', 0.1, 18, 1.2)
    float(`eqB${b}Type`, 'Type', 0, 5, 2)
  })
  bool('eqEnabled', 'EQ', 1); bool('compEnabled', 'Compressor', 1); bool('bypass', 'Bypass', 0); bool('satOn', 'Saturation', 0)
  float('compThreshold', 'Threshold', -60, 0, -18, 'dB'); float('compRatio', 'Ratio', 1, 20, 3, ':1')
  float('satDrive', 'Drive', 0, 100, 20, '%'); float('outputGain', 'Output', -24, 24, 0, 'dB')

  const norm = (id: string) => { const m = meta.get(id)!; return (values.get(id)! - m.min) / (m.max - m.min) }
  const valueOf = (id: string): ParamValue => {
    const m = meta.get(id)!, v = values.get(id)!
    return [v, norm(id), m.kind === 'bool' ? (v > 0.5 ? 'On' : 'Off') : `${v.toFixed(Math.abs(v) >= 100 ? 0 : 1)}${m.unit ? ' ' + m.unit : ''}`]
  }
  const bands = (): EqBand[] => defaults.map((_, b) => ({ on: values.get(`eqB${b}On`)! > 0.5, type: 2, f: values.get(`eqB${b}Freq`)!, g: values.get(`eqB${b}Gain`)!, q: values.get(`eqB${b}Q`)!, dyn: false }))
  const eqState = (): EqState => {
    const bs = bands()
    return { on: values.get('eqEnabled')! > 0.5, fs: 48000, bands: bs, curve: Array.from({ length: N }, (_, i) => bs.reduce((s, b) => s + (b.on ? peakDb(b, hzAt(i), 48000) : 0), 0)) }
  }

  // A small stand-in for the plugin's command system, with the same rules: only listed commands and settings,
  // values inside the setting's range, nothing changed until a plan is kept. Enough to work on the page.
  const CMDS: Record<string, { title: string; args: Record<string, string> }> = {
    'comp.set': { title: 'Compressor', args: { on: 'compEnabled', threshold: 'compThreshold', ratio: 'compRatio' } },
    'sat.set': { title: 'Saturation', args: { on: 'satOn', drive: 'satDrive' } },
    'output.set': { title: 'Output', args: { gain: 'outputGain' } },
  }
  type Step = { id: string; from: number; to: number }
  const plans = new Map<number, { steps: Step[]; summary: string[] }>()
  const undone: { steps: Step[]; summary: string[] }[] = [], kept: { steps: Step[]; summary: string[] }[] = []
  let nextToken = 1, hearing = 0
  const put = (steps: Step[], forward: boolean) => { const v: Record<string, ParamValue> = {}; for (const s of steps) { values.set(s.id, forward ? s.to : s.from); v[s.id] = valueOf(s.id) } send('mu:params', { values: v }) }
  const commandAnswer = (c: Extract<Call, { op: 'command' }>): EngineEvents['mu:command'] => {
    const a: EngineEvents['mu:command'] = { action: c.action, ref: c.ref, canUndo: false, canRedo: false, previewing: 0 }
    if (c.action === 'list') {
      a.commands = Object.entries(CMDS).map(([name, d]) => ({ do: name, title: d.title, about: '', args: Object.fromEntries(Object.entries(d.args).map(([arg, id]) => { const m = meta.get(id)!; return [arg, m.kind === 'bool' ? { type: 'bool', now: valueOf(id)[2] } : { type: 'number', min: m.min, max: m.max, unit: m.unit, now: valueOf(id)[2] }] })) }))
    } else if (c.action === 'plan') {
      const steps: Step[] = []; let error = ''
      for (const req of c.commands ?? []) {
        const d = CMDS[req.do]
        if (!d) { error = `There is no command called "${req.do}".`; break }
        for (const [arg, given] of Object.entries(req)) {
          if (arg === 'do') continue
          const id = d.args[arg]
          if (!id) { error = `${d.title} has no setting called "${arg}".`; break }
          const m = meta.get(id)!
          const to = m.kind === 'bool' ? (given === true || given === 1 || given === 'on' ? 1 : 0) : Number(given)
          if (m.kind !== 'bool' && !(to >= m.min && to <= m.max)) { error = `${d.title}: ${arg} must be between ${m.min} and ${m.max}${m.unit ? ' ' + m.unit : ''}.`; break }
          if (to !== values.get(id)) steps.push({ id, from: values.get(id)!, to })
        }
        if (error) break
      }
      a.ok = !error; a.error = error || undefined
      if (!error) {
        const summary = steps.map((s) => { const before = valueOf(s.id)[2]; values.set(s.id, s.to); const after = valueOf(s.id)[2]; values.set(s.id, s.from); return `${meta.get(s.id)!.name}: ${before} to ${after}` })
        a.token = nextToken++; a.summary = summary; plans.set(a.token, { steps, summary })
      }
    } else if (c.action === 'preview' || c.action === 'apply' || c.action === 'discard') {
      const p = plans.get(c.token ?? 0)
      a.ok = !!p
      if (p && c.action === 'preview') { put(p.steps, !!c.on); hearing = c.on ? c.token! : 0 }
      if (p && c.action === 'apply') { put(p.steps, true); hearing = 0; kept.push(p); undone.length = 0; plans.delete(c.token!) }
      if (p && c.action === 'discard') { if (hearing === c.token) put(p.steps, false); hearing = 0; plans.delete(c.token!) }
    } else if (c.action === 'undo') { const p = kept.pop(); if (p) { put(p.steps, false); undone.push(p); a.did = p.summary.join('; ') } }
    else if (c.action === 'redo') { const p = undone.pop(); if (p) { put(p.steps, true); kept.push(p); a.did = p.summary.join('; ') } }
    a.canUndo = kept.length > 0; a.canRedo = undone.length > 0; a.previewing = hearing
    return a
  }

  const hello: Hello = { proto: 1, version: 'mock', build: 0, preview: true, platform: 'browser', eqBands: 8, curvePoints: N, curveHz: [20, 20000], size: 1, options: { fps: 60, quality: 1, bot: 1, gfx: 2 } }
  const state: SlowState = { role: 'vocal', roleName: 'Lead vocal', master: false, bypass: false, preset: 'Rap vocal - punchy', sound: '', finish: 0, mastering: 0, listening: false, tutorReady: true, tutorBusy: false, tutorAnswers: 0, lessonsDone: 12, update: { phase: mode === 'update' ? 3 : 0, build: 9, version: '2.0.9', message: '', notes: 'What is new in this build\n\nA simulated update.', percent: 0 }, track: 'Lead vocal 1', instances: 6 }

  // the browser check uses this to send what only the plugin would send (the window being hidden)
  ;(window as unknown as { __muMockSend?: typeof send }).__muMockSend = send

  let greeted = false
  const start = performance.now()
  const bpm = 96
  let eqDirty = true
  window.setInterval(() => {
    if (!greeted) return
    const secs = (performance.now() - start) / 1000
    const playing = mode !== 'silent'
    const beats = (secs * bpm) / 60
    const phase = beats % 1
    const kick = playing ? Math.exp(-phase * 6) : 0
    const level = playing ? -22 + 14 * kick + 2 * Math.sin(secs * 1.7) : -120
    const clipping = mode === 'clip' && playing && Math.floor(beats) % 4 === 0 && phase < 0.5
    const bypass = values.get('bypass')! > 0.5
    const f: Frame = {
      t: performance.now(), pk: [clipping ? 0.3 : level + 3, clipping ? 0.1 : level + 2.2], mo: level - 6, st: playing ? -17 : -120, tp: clipping ? 0.3 : level + 3.4, clip: clipping,
      gr: [playing ? 5 * kick : 0, playing ? Math.max(0, 2 * Math.sin(secs * 3)) : 0, 0], play: playing, bpm, bpmKnown: true, beats: playing ? beats : null, secs,
      note: playing ? 57 + 5 * Math.sin(secs * 0.9) : 0, sound: playing, lead: true, fg: true,
    }
    send('mu:frame', f)
    if (bypass !== state.bypass) { state.bypass = bypass; send('mu:state', state) }
    if (eqDirty) { eqDirty = false; send('mu:eq', eqState()) }
  }, 33)
  window.setInterval(() => {
    if (!greeted) return
    const secs = (performance.now() - start) / 1000
    const playing = mode !== 'silent'
    const curve = eqState().curve
    const shape = (i: number, wob: number) => (playing ? -34 - i * 0.28 + 9 * Math.sin(i * 0.21 + secs * wob) * Math.exp(-i / 70) + 4 * Math.sin(i * 0.9 + secs * 5) : -120)
    const pre = Array.from({ length: N }, (_, i) => shape(i, 2.2))
    send('mu:spec', { pre, post: pre.map((v, i) => v + (playing ? curve[i] : 0)) })
  }, 66)

  const call = (c: Call) => {
    switch (c.op) {
      case 'hello': greeted = true; eqDirty = true; send('mu:hello', hello); send('mu:state', state); break
      case 'subscribe': {
        const m: Record<string, ParamMeta> = {}, v: Record<string, ParamValue> = {}, unknown: string[] = []
        for (const id of c.ids) if (meta.has(id)) { m[id] = meta.get(id)!; v[id] = valueOf(id) } else unknown.push(id)
        send('mu:params', { meta: m, values: v, unknown })
        break
      }
      case 'set': {
        const m = meta.get(c.id)
        if (!m) { send('mu:error', { op: 'set', why: 'unknown or unsubscribed parameter' }); break }
        const real = 'n' in c ? m.min + Math.min(1, Math.max(0, c.n)) * (m.max - m.min) : Math.min(m.max, Math.max(m.min, c.v))
        values.set(c.id, m.kind === 'bool' ? (real > 0.5 ? 1 : 0) : real)
        send('mu:params', { values: { [c.id]: valueOf(c.id) } })
        if (c.id.startsWith('eq')) eqDirty = true
        break
      }
      case 'option': hello.options = { ...hello.options, [c.key]: c.value }; break
      case 'stats': (window as unknown as { __muStats?: unknown }).__muStats = c.data; break
      case 'command': send('mu:command', commandAnswer(c)); break
      case 'update': if (c.action === 'install') { state.update = { ...state.update, phase: 6, message: 'Version 2.0.9 is installed. Quit and reopen your music software to start using it.' }; send('mu:state', state) } break
      case 'interface': send('mu:error', { op: 'interface', why: 'the classic interface only exists inside the plugin' }); break
      default: break
    }
  }

  return {
    kind: 'mock',
    call: (c) => window.setTimeout(() => call(c), 0),
    on: (event, fn) => {
      let set = listeners.get(event)
      if (!set) listeners.set(event, (set = new Set()))
      set.add(fn as (p: unknown) => void)
      return () => { set!.delete(fn as (p: unknown) => void) }
    },
  }
}
