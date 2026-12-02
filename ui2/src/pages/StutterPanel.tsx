import { useEffect, useRef, useState } from 'react'
import { engine, useNote, useStutter } from '../bridge/engine'
import type { StutterSettings, StutterSlice } from '../bridge/protocol'
import { Dial } from '../hw/Knob'
import { NOTES, noteIndex, runSteps } from './stutterRun'

// Smart Stutter. A phrase is captured as it plays in the song; the places where its sounds begin are marked;
// one of them is chosen and a run of repeats is built that leads into it. The repeats are added by the plugin
// just before the word each time the song passes: nothing in the DAW is cut or moved.
//
// Everything here is the engine's own state. The markers are where the level jumps, not recognised words, so
// the chosen stretch can always be dragged.

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

// one knob for a setting that is not a plugin parameter: it is sent when the knob is let go, and drawn at once
function SetDial({ label, help, value, min, max, from = 0, text, snap, resetTo, onChange }: {
  label: string; help: string; value: number; min: number; max: number; from?: number; text: (v: number) => string
  snap?: (v: number) => number; resetTo: number; onChange: (v: number, done: boolean) => void
}) {
  const of = (n: number) => { const v = min + n * (max - min); return snap ? snap(v) : v }
  // where the knob itself stands: a setting that moves in whole steps still turns smoothly, and small nudges add up
  const pos = useRef(clamp((value - min) / (max - min), 0, 1))
  if (Math.abs(of(pos.current) - value) > 1e-6) pos.current = clamp((value - min) / (max - min), 0, 1)
  return (
    <Dial n={pos.current} text={text(value)} label={label} size="sm" from={from} help={help}
      onStart={() => {}}
      onMove={(n) => { pos.current = n; onChange(of(n), false) }}
      onEnd={() => onChange(of(pos.current), true)}
      onReset={() => onChange(resetTo, true)} />
  )
}

function Wave({ wave, seconds, found, chosen, onPick, onDrag }: {
  wave: number[]; seconds: number; found: StutterSlice[]; chosen: StutterSlice | null
  onPick: (i: number) => void; onDrag: (s: StutterSlice, done: boolean) => void
}) {
  const el = useRef<SVGSVGElement>(null)
  const grab = useRef<{ edge: 'start' | 'end'; slice: StutterSlice } | null>(null)
  const W = 1000, H = 200, top = Math.max(0.05, ...wave)
  const x = (t: number) => (t / seconds) * W
  const timeAt = (clientX: number) => { const r = el.current!.getBoundingClientRect(); return clamp(((clientX - r.left) / r.width) * seconds, 0, seconds) }
  const move = (clientX: number, done: boolean) => {
    const g = grab.current
    if (!g) return
    const t = timeAt(clientX), end = g.slice.start + g.slice.length
    const next = g.edge === 'start' ? { start: clamp(t, 0, end - 0.03), length: clamp(end - t, 0.03, 1.5) } : { start: g.slice.start, length: clamp(t - g.slice.start, 0.03, 1.5) }
    if (g.edge === 'start') next.start = end - next.length
    g.slice = next
    onDrag(next, done)
    if (done) grab.current = null
  }
  const bar = W / wave.length
  return (
    <svg ref={el} className="stut-wave" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="The captured phrase"
      onPointerMove={(e) => move(e.clientX, false)} onPointerUp={(e) => move(e.clientX, true)} onPointerCancel={(e) => move(e.clientX, true)}>
      {found.map((f, i) => (
        <rect key={i} className="stut-found" x={x(f.start)} y={0} width={Math.max(4, x(f.length))} height={H} onClick={() => onPick(i)}>
          <title>{`Sound ${i + 1}: press to repeat this one`}</title>
        </rect>
      ))}
      {chosen && <rect className="stut-chosen" x={x(chosen.start)} y={0} width={x(chosen.length)} height={H} />}
      {wave.map((v, i) => { const h = (v / top) * (H - 16); return <rect key={i} className="stut-bar" x={i * bar + bar * 0.15} y={(H - h) / 2} width={bar * 0.7} height={Math.max(1.5, h)} /> })}
      {found.map((f, i) => <line key={i} className="stut-mark" x1={x(f.start)} x2={x(f.start)} y1={0} y2={H} />)}
      {chosen && (['start', 'end'] as const).map((edge) => {
        const at = x(edge === 'start' ? chosen.start : chosen.start + chosen.length)
        return (
          <g key={edge} className="stut-handle" onPointerDown={(e) => { (e.currentTarget.ownerSVGElement as SVGSVGElement).setPointerCapture(e.pointerId); grab.current = { edge, slice: chosen } }}>
            <rect x={at - 14} y={0} width={28} height={H} />
            <line x1={at} x2={at} y1={0} y2={H} />
            <title>{edge === 'start' ? 'Drag: where the repeated sound begins' : 'Drag: where the repeated sound ends'}</title>
          </g>
        )
      })}
    </svg>
  )
}

// the run as it will be heard: each repeat a block as long as it sounds and as tall as it is loud, the word at the end
function Run({ s }: { s: StutterSettings }) {
  const { steps, total } = runSteps(s)
  return (
    <div className="stut-run" aria-hidden="true">
      <div className="stut-run-steps">
        {steps.map((r, i) => (
          <i key={i} data-side={r.pan < -0.3 ? 'l' : r.pan > 0.3 ? 'r' : undefined}
            style={{ left: `${(r.at / total) * 100}%`, width: `${(r.sounding / total) * 100}%`, height: `${clamp(r.level, 0.08, 1) * 100}%` }} />
        ))}
      </div>
      <span className="stut-run-word">the word</span>
    </div>
  )
}

export function StutterPanel() {
  const m = useStutter()
  const note = useNote()
  const [draft, setDraft] = useState<Partial<StutterSettings>>({})
  const [dragged, setDragged] = useState<StutterSlice | null>(null)
  useEffect(() => { engine.stutterCall('status') }, [])
  useEffect(() => { setDraft({}); setDragged(null) }, [m])
  const said = note && note.name === 'stutter' && performance.now() - note.at < 60000 ? note.text : ''
  if (!m) return <p className="module-about">Waiting for the engine.</p>

  const s = { ...m.settings, ...draft }
  const set = (part: Partial<StutterSettings>, done = true) => { setDraft((d) => ({ ...d, ...part })); if (done) engine.stutterCall('set', part) }
  const listening = m.capturing || m.waiting
  const chosen = dragged ?? (m.slice && m.have ? m.chosen : null)
  const beatMs = (s.step * 60000) / clamp(m.bpm, 40, 300)

  return (
    <div className="stutter">
      <div className="stut-screen" data-on={m.have || listening || undefined}>
        {listening
          ? <div className="stut-listen"><b>{m.seconds > 0 ? `${m.seconds.toFixed(1)} s heard` : 'Waiting for sound'}</b><span>Play the song through the phrase, then stop it. Up to {m.max.toFixed(0)} seconds are kept.</span>
              <div className="mastering-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((m.seconds / m.max) * 100)}><i style={{ ['--n' as string]: m.seconds / m.max }} /></div></div>
          : m.have
            ? <Wave wave={m.wave} seconds={Math.max(0.1, m.seconds)} found={m.found} chosen={chosen}
                onPick={(i) => engine.stutterCall('word', { word: i })}
                onDrag={(sl, done) => { setDragged(sl); if (done) engine.stutterCall('slice', { start: sl.start, length: sl.length }) }} />
            : <div className="stut-listen"><b>{m.slice ? 'The stutter from this song is loaded' : 'No phrase yet'}</b>
                <span>{m.slice ? 'Its sound was saved with the song. To move it to another word, listen to a phrase again.' : 'Press Listen to a phrase, then play the part of the song with the word you want repeated.'}</span></div>}
      </div>

      <div className="stut-keys">
        {listening
          ? <button className="plate-button ask-keep" onClick={() => engine.stutterCall('stop')}>Stop listening</button>
          : <button className="plate-button ask-keep" onClick={() => engine.stutterCall('capture')}>{m.have || m.slice ? 'Listen to a new phrase' : 'Listen to a phrase'}</button>}
        <button className="plate-button" disabled={!m.slice || listening} aria-pressed={s.on} onClick={() => set({ on: !s.on })} title="Whether the repeats are added when the song passes the word">{s.on ? 'In the song: on' : 'In the song: off'}</button>
        <button className="plate-button" disabled={!m.slice || listening} onClick={() => engine.stutterCall('audition')} title="Plays the run of repeats once, now, without the song">Hear it</button>
        <button className="plate-button" disabled={(!m.slice && !m.have) || listening} onClick={() => engine.stutterCall('clear')}>Remove</button>
        {m.slice && <span className="lcd lcd-small stut-where">{m.placed ? `${m.runSeconds.toFixed(2)} s before ${m.songAt.toFixed(2)} s` : 'Not placed in the song'}</span>}
      </div>

      <div className="stut-row">
        <Run s={s} />
        <div className="segment">
          <span className="legend">Each repeat</span>
          <div className="segment-keys" role="group" aria-label="The length of each repeat">
            {NOTES.map((n, i) => <button key={n.label} aria-pressed={noteIndex(s.step) === i} onClick={() => set({ step: n.beats })}>{n.label}</button>)}
          </div>
        </div>
      </div>

      <div className="module-controls stut-dials">
        <SetDial label="Steps" help="How long the run lasts before the word, in steps of the note length chosen. One repeat in each step, unless it speeds up." value={s.repeats} min={1} max={16} resetTo={4} snap={Math.round} text={(v) => `${Math.round(v)}`} onChange={(v, d) => set({ repeats: v }, d)} />
        <SetDial label="Fade in" help="At 0 every repeat is as loud as the last. Turned up, the first repeats are quiet and they grow towards the word." value={s.fade} min={0} max={1} resetTo={0.6} text={(v) => `${Math.round(v * 100)} %`} onChange={(v, d) => set({ fade: v }, d)} />
        <SetDial label="Speed up" help="Turned up, the later steps are played as two repeats, then four, in the same time: a roll into the word. The run stays the same length, on the grid." value={s.speed} min={0} max={1} resetTo={0} snap={(v) => Math.round(v * 2) / 2} text={(v) => (v < 0.25 ? 'Even' : v < 0.75 ? 'x2 at the end' : 'x2 then x4')} onChange={(v, d) => set({ speed: v }, d)} />
        <SetDial label="Pitch glide" help="Where the first repeat starts, in semitones away from the word. The repeats glide home, so the word itself is never changed." value={s.pitch} min={-12} max={12} from={0.5} resetTo={0} snap={Math.round} text={(v) => (Math.round(v) === 0 ? 'None' : `${v > 0 ? '+' : ''}${Math.round(v)} st`)} onChange={(v, d) => set({ pitch: v }, d)} />
        <SetDial label="Left / right" help="Turned up, the repeats alternate between the left and the right, starting on the left." value={s.spread} min={0} max={1} resetTo={0} text={(v) => `${Math.round(v * 100)} %`} onChange={(v, d) => set({ spread: v }, d)} />
        <SetDial label="Length" help="How much of each step sounds. Low is short and choppy; full runs each repeat into the next." value={s.gate} min={0.2} max={1} resetTo={0.85} text={(v) => `${Math.round(v * 100)} %`} onChange={(v, d) => set({ gate: v }, d)} />
        <SetDial label="Level" help="The level of the whole run of repeats against the track." value={s.level} min={-24} max={6} from={0.8} resetTo={0} snap={(v) => Math.round(v * 2) / 2} text={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`} onChange={(v, d) => set({ level: v }, d)} />
        <button className="switch" aria-pressed={s.reverse} data-help={'Backwards\nThe repeats are played backwards. The word itself is not.'} onClick={() => set({ reverse: !s.reverse })}>
          <span className="switch-lamp" data-lit={s.reverse || undefined} /><span className="legend">Backwards</span>
        </button>
      </div>

      {said && <p className="module-note" role="status">{said}</p>}
      <p className="module-about stut-about">
        One step lasts {beatMs.toFixed(0)} ms at {m.bpm.toFixed(0)} BPM. The marks on the phrase are where the level jumps, not recognised words: drag the yellow edges if one is in the wrong place.
        The repeats are added by this plugin when the song plays through the word; the recording in your DAW is not changed.
      </p>
    </div>
  )
}
