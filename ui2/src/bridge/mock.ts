import type { Backend } from './backend'
import type { BoothPicture, BoothSettings, Call, EngineEvents, EqBand, EqState, Frame, Hello, PageId, ParamMeta, ParamValue, Practice, PresetList, SlowState, Stutter, Talk, Turn } from './protocol'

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
  const float = (id: string, name: string, min: number, max: number, def: number, unit = '') => { meta.set(id, { name, unit, min, max, def, defN: (def - min) / (max - min), kind: 'float', help: 'In the plugin, the engine explains this control here in plain words. This is the browser preview, where the engine is simulated.' }); values.set(id, def) }
  const bool = (id: string, name: string, def: number) => { meta.set(id, { name, unit: '', min: 0, max: 1, def, defN: def, kind: 'bool' }); values.set(id, def) }
  // ?session=1 puts four tracks in the pretend session and one dynamic band in the EQ, for looking at those designs
  const showcase = new URLSearchParams(window.location.search).has('session')
  const allTracks = [{ slot: 0, name: 'Lead vocal 1', role: 'Lead vocal', master: false, lufs: -17, trim: 0, playing: true, me: true }, { slot: 1, name: 'Beat 96BPM', role: 'Beat (2-track)', master: false, lufs: -13, trim: 0, playing: true, me: false },
                      { slot: 2, name: 'Kick', role: 'Kick', master: false, lufs: -19, trim: 0, playing: true, me: false }, { slot: 3, name: '808', role: 'Bass / 808', master: false, lufs: -15, trim: 0, playing: true, me: false }]
  const mockTracks = showcase ? allTracks : allTracks.slice(0, 1)
  let mockAb = 0
  const mockDone: string[] = []
  // a pretend captured phrase: three sounds, the middle one chosen
  const mockWave = (): number[] => Array.from({ length: 160 }, (_, i) => {
    const t = (i / 160) * 3
    const word = (at: number, len: number) => (t >= at && t < at + len ? Math.exp(-(t - at) * 4) * (0.55 + 0.4 * Math.abs(Math.sin(i * 1.7))) : 0)
    return Math.round(Math.max(word(0.5, 0.3), word(1.2, 0.42), word(2.0, 0.28)) * 1000) / 1000
  })
  const mockStutter: Stutter = {
    capturing: false, waiting: false, seconds: showcase ? 3 : 0, max: 8, have: showcase, slice: showcase, placed: showcase,
    wave: showcase ? mockWave() : [], found: showcase ? [{ start: 0.49, length: 0.3 }, { start: 1.19, length: 0.42 }, { start: 1.99, length: 0.28 }] : [],
    chosen: showcase ? { start: 1.19, length: 0.42 } : { start: 0, length: 0 }, songAt: 31.19, runSeconds: 0.625, bpm: 96,
    settings: { on: showcase, repeats: 4, step: 0.25, gate: 0.85, fade: 0.6, speed: 0, pitch: 0, spread: 0, reverse: false, level: 0 },
  }
  let mockCaptureTimer = 0
  const mockMaster = { master: showcase, stage: 0, reference: false, referenceName: '', seconds: 0, need: 20, check: 30, canUndo: false, measured: false, compare: 0,
                       detected: [] as string[], processing: [] as string[], left: [] as string[], notes: [] as string[], report: [] as string[] }
  const defaults = [[80, 0], [200, -2.5], [450, 0], [900, 1.5], [2500, 0], [4200, 3], [8000, 0], [12000, 2]]
  defaults.forEach(([f, g], b) => {
    bool(`eqB${b}On`, `Band ${b + 1}`, g !== 0 ? 1 : 0)
    float(`eqB${b}Freq`, 'Frequency', 20, 20000, f, 'Hz'); float(`eqB${b}Gain`, 'Gain', -18, 18, g, 'dB'); float(`eqB${b}Q`, 'Width', 0.1, 18, 1.2)
    meta.set(`eqB${b}Type`, { name: 'Type', unit: '', min: 0, max: 5, def: 2, defN: 0.4, kind: 'choice', choices: ['Low cut', 'Low shelf', 'Bell', 'High shelf', 'High cut', 'Notch'] }); values.set(`eqB${b}Type`, 2)
  })
  bool('eqEnabled', 'EQ', 1); bool('compEnabled', 'Compressor', 1); bool('bypass', 'Bypass', 0); bool('satOn', 'Saturation', 0)
  float('compThreshold', 'Threshold', -60, 0, -18, 'dB'); float('compRatio', 'Ratio', 1, 20, 3, ':1')
  float('satDrive', 'Drive', 0, 100, 20, '%'); float('outputGain', 'Output', -24, 24, 0, 'dB')
  float('compKnee', 'Knee', 0, 24, 6, 'dB'); float('compAttack', 'Attack', 0.1, 200, 10, 'ms'); float('compRelease', 'Release', 10, 1500, 120, 'ms')
  bool('rvOn', 'Reverb', 1); float('rvMix', 'Reverb level', 0, 100, 18, '%')
  const choice = (id: string, name: string, choices: string[], def = 0) => { meta.set(id, { name, unit: '', min: 0, max: choices.length - 1, def, defN: def / Math.max(1, choices.length - 1), kind: 'choice', choices }); values.set(id, def) }
  choice('compStyle', 'Style', ['Clean', 'Punch', 'Smooth', 'Glue', 'Vocal'], 4); choice('dsMode', 'Mode', ['Split', 'Wide']); choice('satType', 'Type', ['Tape', 'Warm', 'Tube'])
  choice('rvType', 'Space', ['Room', 'Plate', 'Hall', 'Chamber', 'Cathedral', 'Ambient', 'Vintage', 'Shimmer', 'Gated'], 1)
  choice('role', 'Track', ['Auto detect', 'Lead vocal', 'Backing / adlib', 'Kick', 'Bass / 808', 'Drums', 'Melody', 'Beat (2-track)', 'FX', 'Master'], 1)
  // The real plugin describes every parameter itself. Here, a page that asks for one this stand-in has not listed
  // gets something of the right kind, so every page can be worked on in a browser.
  const invent = (id: string) => {
    const name = id.replace(/^[a-z]{2,4}(?=[A-Z0-9])/, '').replace(/([a-z])([A-Z0-9])/g, '$1 $2') || id
    if (/(On\d?|Enabled|Auto|AutoMakeup|Dyn|Freeze|Solo|Centre|Balance|MonoBass|Sync|Guard|Leading|Choir|Slides|Soft|AutoTrim|AutoGain)$/.test(id)) bool(id, name, 0)
    else if (/(Type|Mode|Style|Shape|Note|Key|Scale|Voicing|Pattern|Length|Character|Slope|Voices)$/.test(id)) choice(id, name, ['First', 'Second', 'Third', 'Fourth'])
    else float(id, name, 0, 100, 50, '%')
  }

  const norm = (id: string) => { const m = meta.get(id)!; return (values.get(id)! - m.min) / (m.max - m.min) }
  const valueOf = (id: string): ParamValue => {
    const m = meta.get(id)!, v = values.get(id)!
    return [v, norm(id), m.kind === 'bool' ? (v > 0.5 ? 'On' : 'Off') : m.kind === 'choice' ? m.choices![Math.round(v)] : `${v.toFixed(Math.abs(v) >= 100 ? 0 : 1)}${m.unit ? ' ' + m.unit : ''}`]
  }
  const bands = (): EqBand[] => defaults.map((_, b) => ({ on: values.get(`eqB${b}On`)! > 0.5, type: 2, f: values.get(`eqB${b}Freq`)!, g: showcase && b === 1 ? 0 : values.get(`eqB${b}Gain`)!, q: values.get(`eqB${b}Q`)!, dyn: showcase && b === 1, range: showcase && b === 1 ? -5 : 0, thr: -30 }))
  const eqState = (): EqState => {
    const bs = bands()
    const at = (full: boolean) => Array.from({ length: N }, (_, i) => bs.reduce((s, b) => s + (b.on ? peakDb(full && b.dyn ? { ...b, g: b.g + (b.range ?? 0) } : b, hzAt(i), 48000) : 0), 0))
    return { on: values.get('eqEnabled')! > 0.5, fs: 48000, bands: bs, curve: at(false), ...(bs.some((b) => b.on && b.dyn) ? { reach: at(true) } : {}) }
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
  const state: SlowState = { role: 'vocal', roleName: 'Lead vocal', master: false, bypass: false, preset: 'Rap vocal - punchy', sound: '', finish: 0, mastering: 0, listening: false, tutorReady: false, tutorBusy: false, tutorAnswers: 0, lessonsDone: 12, update: { phase: mode === 'update' ? 3 : 0, build: 9, version: '2.0.9', message: '', notes: 'What is new in this build\n\nA simulated update.', percent: 0 }, track: 'Lead vocal 1', instances: 6, engine: 3, engineNewest: 3, edited: false, canUndo: false, canRedo: false,
    tutor: { setup: 1, model: '', progress: 0, message: '', offer: 'Llama 3.2 3B', offerMb: 2019, builtIn: false } }
  const sync = () => { state.canUndo = kept.length > 0; state.canRedo = undone.length > 0; send('mu:state', state) }

  // ---- presets: a few of each kind, enough to work on the page
  const chains = [
    { name: 'Clean rap vocal', category: 'Vocals', role: 'Lead vocal', about: 'Clear and forward: light levelling, a de-esser and a short room.', set: { compThreshold: -20, compRatio: 3, rvMix: 10 } },
    { name: 'Rap vocal - punchy', category: 'Vocals', role: 'Lead vocal', about: 'Firmer compression and more presence, for a vocal that has to sit on top of a busy beat.', set: { compThreshold: -26, compRatio: 5, rvMix: 8 } },
    { name: 'Melodic vocal', category: 'Vocals', role: 'Lead vocal', about: 'Smoother, with pitch correction and a longer plate.', set: { compThreshold: -22, compRatio: 3.5, rvMix: 24 } },
    { name: 'Tight 808', category: 'Drums and bass', role: 'Bass / 808', about: 'Keeps the 808 even from note to note and in the middle.', set: { compThreshold: -16, compRatio: 4, rvMix: 0 } },
    { name: 'Streaming master', category: 'Master', role: 'Master', about: 'Loudness and ceiling for streaming services.', set: { compThreshold: -10, compRatio: 1.5, rvMix: 0 } },
    { name: 'Clean slate', category: 'Utility', role: 'Auto detect', about: 'Everything off.', set: { compThreshold: -18, compRatio: 3, rvMix: 0 } },
    { name: 'Piano', category: 'Instruments', role: 'Melody', about: 'Gentle control for keys.', set: { compThreshold: -18, compRatio: 2, rvMix: 12 } },
    { name: 'Two-track beat', category: 'Beat', role: 'Beat (2-track)', about: 'Makes room for a vocal on a bounced beat.', set: { compThreshold: -12, compRatio: 2, rvMix: 0 } },
  ]
  const sounds = [{ name: 'Wide chorus', about: 'Doubles either side and a long plate.' }, { name: 'Telephone', about: 'The voice down a phone line.' }]
  const toolPresets = [{ name: 'Tight room', about: 'Short and close.' }, { name: 'Big hall', about: 'Long and far away.' }]
  const mine: { scope: string; name: string; about: string }[] = []
  const presetList = (): PresetList => ({
    chains: chains.map((c, i) => ({ i, name: c.name, about: c.about, category: c.category, role: c.role })),
    sounds: sounds.map((p, i) => ({ i, ...p })),
    tools: ['Tune', 'Doubler', 'Delay', 'Reverb', 'Harmony', 'Shift', 'Phone', 'Lo-fi', 'Motion', 'Chop'].map((name) => ({ id: name.toLowerCase(), name, about: '', loaded: '', presets: toolPresets.map((p, i) => ({ i, ...p })) })),
    mine, loaded: state.preset, edited: !!state.edited, sound: state.sound })

  // ---- MU-01's conversation: the same shape as the plugin's, with a handful of canned readings
  const turns: Turn[] = []
  let offer: { token: number; steps: Step[] } | null = null, hearingOffer = true, busy: Talk['busy'] = '', findings = 0, talkVersion = 1
  const talk = (): Talk => ({ turns, busy, listened: 0.5, offer: offer?.token ?? 0, hearing: hearingOffer, findings, model: '', version: talkVersion++ })
  const settle = (to: number) => { for (const t of turns) if (t.token === offer?.token && t.state === 1) t.state = to; offer = null; hearingOffer = true }
  const offerSteps = (lead: string, changes: [string, number][]) => {
    const base = offer ? offer.steps : []
    const steps: Step[] = [...base]
    for (const [id, to] of changes) { const m = meta.get(id)!; const was = steps.find((x) => x.id === id); const clamped = Math.min(m.max, Math.max(m.min, to)); if (was) was.to = clamped; else steps.push({ id, from: values.get(id)!, to: clamped }) }
    const lines = steps.map((x) => { const now = values.get(x.id)!; values.set(x.id, x.from); const a = valueOf(x.id)[2]; values.set(x.id, x.to); const b = valueOf(x.id)[2]; values.set(x.id, now); return `${meta.get(x.id)!.name}: ${a} to ${b}` })
    for (const t of turns) if (t.token === offer?.token && t.state === 1) t.state = 4
    put(steps, true)
    offer = { token: nextToken++, steps }; hearingOffer = true
    turns.push({ you: false, text: `${lead} You are hearing it now: keep it, or put it back.`, lines, token: offer.token, state: 1 })
  }
  const hear = (said: string) => {
    const t = said.toLowerCase()
    turns.push({ you: true, text: said })
    if (/analy[sz]e|what could/.test(t)) {
      busy = 'listening'; send('mu:assistant', talk())
      window.setTimeout(() => { busy = ''; findings = 2; turns.push({ you: false, text: 'Here is what I measured on "Lead vocal 1" (2 things). Say "make those changes" and I will put them in so you can hear them; add "keep it natural" for a lighter touch.', lines: ['Mud around 250 Hz. There is more here than a finished vocal usually has. Suggested: cut 2.5 dB at 250 Hz.', 'Dull above 8 kHz. Suggested: high shelf, +2.0 dB at 9 kHz.'] }); send('mu:assistant', talk()) }, 1500)
      return
    }
    if (/\bundo\b/.test(t)) { if (offer) { put(offer.steps, false); settle(3) } const p = kept.pop(); if (p) { put(p.steps, false); undone.push(p) } turns.push({ you: false, text: p ? `Undone: ${p.summary.join('; ')}.` : 'There is nothing to undo.' }); sync(); return }
    if (offer && /^(i like it|keep|sounds good|yes)/.test(t)) { kept.push({ steps: offer.steps, summary: ['a change MU-01 made'] }); undone.length = 0; settle(2); sync() }
    if (findings && /make those|do it|go ahead|apply/.test(t)) { findings = 0; offerSteps(/natural|gentl|subtl/.test(t) ? 'I put the findings in at a little over half strength, so the voice stays natural.' : 'I put the findings in.', [['eqB1Gain', values.get('eqB1Gain')! - (/natural/.test(t) ? 1.5 : 2.5)], ['eqB7Gain', values.get('eqB7Gain')! + 1.2]]); eqDirty = true; return }
    const changes: [string, number][] = []; const did: string[] = []
    if (/warm/.test(t)) { changes.push(['eqB1On', 1], ['eqB1Gain', values.get('eqB1Gain')! + (/slight|bit|little/.test(t) ? 0.8 : 1.6)]); did.push(/slight|bit|little/.test(t) ? 'slightly more warmth' : 'more warmth') }
    if (/bright/.test(t)) { changes.push(['eqB7On', 1], ['eqB7Gain', values.get('eqB7Gain')! + 1.8]); did.push('more brightness') }
    if (/reverb/.test(t)) { const less = /less|reduce|lower|too much/.test(t); changes.push(['rvMix', values.get('rvMix')! * (less ? 0.65 : 1.35)]); did.push(less ? 'less reverb' : 'more reverb') }
    if (/compress/.test(t)) { changes.push(['compThreshold', values.get('compThreshold')! - 3]); did.push('more compression') }
    if (changes.length) { offerSteps(`Here it is with ${did.join(', ')}.`, changes); eqDirty = true; return }
    turns.push({ you: false, text: 'I did not follow that. Try "analyse my vocal", "make it a bit warmer", "less reverb", "compressor ratio 4", or "undo".' })
  }

  // ---- the practice booth: a drawing that behaves like one (the real pictures are the plugin's own tools' output)
  let boothOpen = false, boothPlaying = false, boothSource = '', boothHead = 0, boothRing = 1250
  let booth: BoothSettings = { tool: 0, bypass: false, threshold: 0, ratio: 4, attack: 5, release: 120, makeup: 0, eqType: 2, eqFreq: 1000, eqGain: 0, eqQ: 1, eqSolo: false, rvType: 0, rvDecay: 1.2, rvMix: 0.3, rvPre: 0, rvSize: 1 }
  const boothPicture = (): BoothPicture => {
    const n = 480, before: number[] = [], after: number[] = [], reduction: number[] = []
    let g = 0
    for (let i = 0; i < n; i++) {
      const beat = (i / n) * 8, ph = beat % 1, loud = Math.floor(beat) === 7 ? 0.57 : Math.floor(beat) % 2 === 1 ? 0.25 : 0.33
      const v = loud * Math.exp(-ph * 9) + 0.02
      const dbIn = 20 * Math.log10(v), over = Math.max(0, dbIn - booth.threshold), want = booth.tool === 1 ? over * (1 - 1 / booth.ratio) : 0
      g += (want - g) * (want > g ? Math.min(1, 12.5 / Math.max(0.5, booth.attack)) : Math.min(1, 12.5 / booth.release))
      before.push(v); reduction.push(g); after.push(v * Math.pow(10, (booth.makeup - g) / 20))
    }
    const rms = (a: number[]) => 20 * Math.log10(Math.sqrt(a.reduce((x, y) => x + y * y, 0) / a.length))
    const spread = (a: number[]) => { const d = a.filter((v) => v > 0.003).map((v) => 20 * Math.log10(v)).sort((x, y) => x - y); return d[Math.floor((d.length - 1) * 0.98)] - d[d.length >> 1] }
    const curve = Array.from({ length: N }, (_, i) => peakDb({ on: true, type: 2, f: booth.eqFreq, g: booth.eqGain, q: booth.eqQ, dyn: false }, hzAt(i), 48000))
    const spectrum = Array.from({ length: N }, (_, i) => -40 + 15 * Math.exp(-Math.pow(Math.log2(hzAt(i) / boothRing) * 9, 2)) + (booth.bypass ? 0 : curve[i]) + Math.sin(i * 1.7) * 0.8)
    const tail = Math.min(4, booth.rvDecay * 1.3 + 0.3)
    return { before, after, reduction, curve, spectrum, decay: Array.from({ length: 400 }, (_, i) => -20 - 60 * ((i / 400) * tail) / booth.rvDecay), tailSeconds: tail, rt60: booth.rvDecay * 0.85,
      maxReduction: Math.max(...reduction), avgReduction: reduction.reduce((x, y) => x + y, 0) / n, peakBefore: 20 * Math.log10(Math.max(...before)), peakAfter: 20 * Math.log10(Math.max(...after)),
      loudBefore: rms(before), loudAfter: rms(after), crestBefore: 12, crestAfter: 10, spreadBefore: spread(before), spreadAfter: spread(after) }
  }
  const practice = (withPicture: boolean): Practice => ({ armed: boothOpen, playing: boothPlaying, source: boothSource, head: boothHead, gr: 0, capture: 1, captured: boothSource === 'yours', seconds: 4.8,
    ...(withPicture ? { peakDb: -6, settings: booth, picture: boothPicture() } : {}) })
  let page: PageId = 'overview'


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
    if (page === 'dynamics') {
      const T = values.get('compThreshold')!, R = values.get('compRatio')!, on = values.get('compEnabled')! > 0.5
      const lv: number[] = [], gr: number[] = []
      for (let k = 0; k < 3; k++) { const ph = ((secs - (2 - k) * 0.011) * bpm / 60) % 1; const l = playing ? -30 + 22 * Math.exp(-ph * 7) : -100; lv.push(l); gr.push(on ? Math.max(0, l - T) * (1 - 1 / R) : 0) }
      send('mu:dyn', { lv, gr, in: lv[2], out: lv[2] - gr[2], comp: gr[2], gate: 0, ds: playing ? Math.max(0, 3 * Math.sin(secs * 3)) : 0, ess: -30 })
    }
    if (page === 'learn' && boothOpen) { if (boothPlaying) boothHead = (boothHead + 0.033 / 4.8) % 1; send('mu:practice', practice(false)) }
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
    send('mu:spec', { pre, post: pre.map((v, i) => v + (playing ? curve[i] : 0)), dyn: [0, showcase && playing ? -2.5 - 2 * Math.sin(performance.now() / 300) : 0, 0, 0, 0, 0, 0, 0] })
  }, 66)

  const call = (c: Call) => {
    switch (c.op) {
      case 'hello': greeted = true; eqDirty = true; send('mu:hello', hello); send('mu:state', state); break
      case 'subscribe': {
        const m: Record<string, ParamMeta> = {}, v: Record<string, ParamValue> = {}, unknown: string[] = []
        for (const id of c.ids) { if (!meta.has(id) && /^[a-zA-Z][a-zA-Z0-9_]*$/.test(id) && id !== 'noSuchThing') invent(id); if (meta.has(id)) { m[id] = meta.get(id)!; v[id] = valueOf(id) } else unknown.push(id) }
        send('mu:params', { meta: m, values: v, unknown })
        break
      }
      case 'set': {
        const m = meta.get(c.id)
        if (!m) { send('mu:error', { op: 'set', why: 'unknown or unsubscribed parameter' }); break }
        const real = 'n' in c ? m.min + Math.min(1, Math.max(0, c.n)) * (m.max - m.min) : Math.min(m.max, Math.max(m.min, c.v))
        values.set(c.id, m.kind === 'bool' ? (real > 0.5 ? 1 : 0) : m.kind === 'choice' ? Math.round(real) : real)
        if (state.preset && !state.edited) { state.edited = true; send('mu:state', state) }
        send('mu:params', { values: { [c.id]: valueOf(c.id) } })
        if (c.id.startsWith('eq')) eqDirty = true
        break
      }
      case 'option': hello.options = { ...hello.options, [c.key]: c.value }; break
      case 'stats': (window as unknown as { __muStats?: unknown }).__muStats = c.data; break
      case 'command': send('mu:command', commandAnswer(c)); sync(); break
      case 'view': page = c.page; if (page !== 'learn') boothPlaying = false; if (page === 'overview') send('mu:session', { tracks: mockTracks.map((t) => ({ ...t, playing: mode !== 'silent', lufs: t.lufs + t.trim })) }); break
      case 'action': {
        if (c.name === 'comp.auto') { const steps: Step[] = [{ id: 'compRatio', from: values.get('compRatio')!, to: 3 }, { id: 'compThreshold', from: values.get('compThreshold')!, to: -24 }]; put(steps, true); kept.push({ steps, summary: ['Compressor set for this track'] }); undone.length = 0; sync() }
        send('mu:note', { name: c.name, text: c.name === 'comp.auto' ? 'Set for lead vocal: Vocal, 3.0:1, threshold -24.0 dB.' : 'Done.' })
        break
      }
      case 'course': if (c.done) mockDone.push(c.done); send('mu:course', { done: mockDone, tracks: [{ name: 'Mixing', about: 'How EQ, compression and loudness work, with this plugin.', lessons: [
        { id: 'mix.eq1', chapter: 'EQ', title: 'What an EQ does', level: 0, tab: 1, try: 'Open the EQ', steps: [{ title: 'Louder and quieter, by pitch', text: 'In the plugin the real lesson text appears here. This is the browser preview, where the engine is simulated.' }, { title: 'Cut before you boost', text: 'Second step of the preview lesson.' }] },
        { id: 'mix.comp1', chapter: 'Compression', title: 'What a compressor does', level: 0, tab: 2, try: 'Open Dynamics', steps: [{ title: 'Turning the loud parts down', text: 'Preview text.' }] }] },
        { name: 'Music theory', about: 'Notes, keys, chords and rhythm.', lessons: [{ id: 'th.1', chapter: 'Notes', title: 'The twelve notes', level: 0, tab: -1, try: '', steps: [{ title: 'An octave', text: 'Preview text.' }] }] }] }); break
      case 'ab': mockAb = 1 - mockAb; state.ab = mockAb; sync(); break
      case 'mastering': {
        if (c.action === 'beMaster') mockMaster.master = true
        else if (c.action === 'start') { mockMaster.stage = 1; mockMaster.seconds = 21 }
        else if (c.action === 'finish') { mockMaster.stage = 4; mockMaster.measured = true; mockMaster.canUndo = true
          mockMaster.detected = ['Loudness -17.8 LUFS, true peak -4.1 dBTP.', 'Low end a little heavy against finished songs of this kind.']
          mockMaster.processing = ['Low shelf -1.2 dB at 90 Hz.', 'Limiter: 3.1 dB of gain into a -1.0 dBTP ceiling.']
          mockMaster.left = ['Stereo width: already where it should be.']; mockMaster.report = ['Master: -14.1 LUFS, -1.0 dBTP.'] }
        else if (c.action === 'cancel') mockMaster.stage = 0
        else if (c.action === 'undo') { mockMaster.stage = 0; mockMaster.canUndo = false }
        else if (c.action === 'compare') mockMaster.compare = c.mode ?? 0
        send('mu:mastering', { ...mockMaster })
        break
      }
      case 'stutter': {
        const m = mockStutter
        const say = (text: string) => send('mu:note', { name: 'stutter', text })
        const pick = (i: number) => { m.chosen = { ...m.found[i] }; m.slice = true; m.settings.on = true; say(`Sound ${i + 1} of ${m.found.length} is chosen. ${m.settings.repeats} repeats, ending where the sound begins at ${(30 + m.chosen.start).toFixed(2)} s into the song. (Browser preview: nothing is heard here.)`) }
        if (c.action === 'capture') {
          m.capturing = true; m.waiting = true; m.seconds = 0; m.have = false
          say('Listening. Play the song through the phrase, then stop it (or press Stop listening).')
          window.clearInterval(mockCaptureTimer)
          mockCaptureTimer = window.setInterval(() => {
            m.seconds = Math.min(3, m.seconds + 0.2)
            if (m.seconds >= 3) { window.clearInterval(mockCaptureTimer); m.capturing = false; m.waiting = false; m.have = true; m.placed = true; m.wave = mockWave(); m.found = [{ start: 0.49, length: 0.3 }, { start: 1.19, length: 0.42 }, { start: 1.99, length: 0.28 }]; pick(0) }
            send('mu:stutter', JSON.parse(JSON.stringify(m)))
          }, 200)
        }
        else if (c.action === 'stop') { window.clearInterval(mockCaptureTimer); m.capturing = false; m.waiting = false }
        else if (c.action === 'word' && m.found.length) pick(Math.min(m.found.length - 1, c.word! < 0 ? m.found.length - 1 : c.word!))
        else if (c.action === 'slice' && m.have) { m.chosen = { start: c.start ?? 0, length: c.length ?? 0.2 }; m.slice = true; m.settings.on = true }
        else if (c.action === 'set') { const { op: _o, action: _a, word: _w, start: _s, length: _l, ...rest } = c; Object.assign(m.settings, rest) }
        else if (c.action === 'audition') say('Playing the run once. (Browser preview: nothing is heard here.)')
        else if (c.action === 'clear') { m.have = false; m.slice = false; m.wave = []; m.found = []; m.seconds = 0; m.settings.on = false; say('The stutter is removed.') }
        send('mu:stutter', JSON.parse(JSON.stringify(m)))
        break
      }
      case 'session': {
        if (c.action === 'balance') { mockTracks.forEach((t, i) => { t.trim = [0, -2.5, 1.5, -1][i] }); send('mu:note', { name: 'session', text: 'Levels set across 4 tracks, each on its own plugin\'s Level trim: Beat -2.5 dB; Kick +1.5 dB; 808 -1.0 dB.' }) }
        else if (c.action === 'back') { mockTracks.forEach((t) => { t.trim = 0 }); send('mu:note', { name: 'session', text: 'Levels put back on 3 tracks.' }) }
        else if (c.action === 'trim') { const t = mockTracks.find((x) => x.slot === c.slot); if (t) t.trim = c.db ?? 0 }
        send('mu:session', { tracks: mockTracks.map((t) => ({ ...t, playing: mode !== 'silent', lufs: t.lufs + t.trim })) })
        break
      }
      case 'presets': {
        let text = '', ok = true
        if (c.action === 'apply') {
          const before = new Map(values)
          if (c.kind === 'chain' && chains[c.index ?? -1]) { const ch = chains[c.index!]; for (const [id, v] of Object.entries(ch.set)) values.set(id, v); state.preset = ch.name; state.edited = false; text = `Loaded ${ch.name}. Thresholds were fitted to this track.` }
          else if (c.kind === 'sound' && sounds[c.index ?? -1]) { state.sound = sounds[c.index!].name; text = `Sound: ${state.sound}.` }
          else if (c.kind === 'tool' && toolPresets[c.index ?? -1]) { values.set('rvMix', c.index === 0 ? 10 : 30); text = `Reverb: ${toolPresets[c.index!].name}.` }
          else if (c.kind === 'mine') { state.preset = c.name ?? ''; state.edited = false; text = `Loaded ${c.name}.` }
          const steps: Step[] = [...values.keys()].filter((id) => before.get(id) !== values.get(id)).map((id) => ({ id, from: before.get(id)!, to: values.get(id)! }))
          for (const x of steps) values.set(x.id, x.from)
          put(steps, true); kept.push({ steps, summary: [`Preset: ${state.preset}`] }); undone.length = 0
        } else if (c.action === 'save') {
          const at = mine.findIndex((m) => m.scope === (c.scope ?? 'chain') && m.name === c.name)
          if (at >= 0 && !c.replace) { ok = false; text = `There is already a preset called ${c.name}.` }
          else { if (at < 0) mine.push({ scope: c.scope ?? 'chain', name: c.name ?? '', about: '' }); state.preset = c.name ?? ''; state.edited = false; text = `Saved as ${c.name}.` }
        } else if (c.action === 'delete') { const at = mine.findIndex((m) => m.name === c.name); if (at >= 0) mine.splice(at, 1); text = `Deleted ${c.name}.` }
        else if (c.action === 'rename') { const m = mine.find((x) => x.name === c.name); if (m) m.name = c.to ?? m.name; text = `Renamed to ${c.to}.` }
        send('mu:presets', { action: c.action, ref: c.ref, ok, text, list: presetList() }); sync()
        break
      }
      case 'assistant': {
        if (c.action === 'say' && c.text) hear(c.text)
        else if (c.action === 'keep' && offer) { if (!hearingOffer) put(offer.steps, true); kept.push({ steps: offer.steps, summary: ['a change MU-01 made'] }); undone.length = 0; settle(2); sync() }
        else if (c.action === 'putBack' && offer) { if (hearingOffer) put(offer.steps, false); settle(3); eqDirty = true }
        else if (c.action === 'compare' && offer) { hearingOffer = !!c.on; put(offer.steps, hearingOffer); eqDirty = true }
        else if (c.action === 'clear') { if (offer) { put(offer.steps, false); settle(3) } turns.length = 0; findings = 0 }
        if (c.action !== 'context') send('mu:assistant', talk())
        break
      }
      case 'practice': {
        if (c.action === 'open') boothOpen = true
        else if (c.action === 'close') { boothOpen = false; boothPlaying = false }
        else if (c.action === 'example') { boothSource = c.name ?? ''; if (c.ring) boothRing = c.ring }
        else if (c.action === 'capture') boothSource = 'yours'
        else if (c.action === 'play') boothPlaying = !!c.on
        else if (c.action === 'set') { const { op: _o, action: _a, ref: _r, picture: _p, name: _n, ring: _g, on: _on, ...rest } = c; booth = { ...booth, ...(rest as Partial<BoothSettings>) } }
        send('mu:practice', { ...practice(c.action !== 'play' && c.action !== 'close' && !(c.action === 'set' && c.picture === false)), ref: c.ref })
        break
      }
      case 'engine': state.engine = Math.min(3, Math.max(1, c.value)); send('mu:state', state); break
      case 'tutor': if (c.action === 'install') { state.tutor = { ...state.tutor!, setup: 3, model: 'Llama 3.2 3B', builtIn: true }; send('mu:state', state) } else if (c.action === 'remove') { state.tutor = { ...state.tutor!, setup: 1, model: '' }; send('mu:state', state) } break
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
