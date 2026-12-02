import { useEffect, useRef } from 'react'
import { engine } from '../bridge/engine'
import { useTicker } from './ticker'
import { noteSeconds, scopeIds, type Scope } from './scopeSpec'

// The display window of a tool: the sound that is playing, with what the tool is set to do drawn over it.
//
// Everything in it is either measured (the spectrum and the loudness, as the engine sends them) or worked out from
// the tool's own settings (where a crossover sits, how long an echo takes to die away). Nothing moves for show.
// The one picture that is not exact, the drive curve, says so on the display.
const MIN_HZ = 20, MAX_HZ = 20000
const xOf = (hz: number, w: number) => (Math.log(Math.min(MAX_HZ, Math.max(MIN_HZ, hz)) / MIN_HZ) / Math.log(MAX_HZ / MIN_HZ)) * w
const YELLOW = '251,242,13'

export function ToolScope({ scope, on, name }: { scope: Scope; on: boolean; name: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const history = useRef<number[]>([])
  const smooth = useRef<number[]>([])
  useEffect(() => { engine.want(scopeIds(scope)); history.current = [] }, [scope])
  const val = (id: string) => engine.values.get(id)?.[0] ?? 0
  const norm = (id: string) => engine.values.get(id)?.[1] ?? 0
  const text = (id: string) => engine.values.get(id)?.[2] ?? ''

  useTicker((dt) => {
    const c = canvas.current
    if (!c) return
    const ratio = Math.min(2, window.devicePixelRatio || 1)
    const w = Math.round(c.clientWidth * ratio), h = Math.round(c.clientHeight * ratio)
    if (w < 8 || h < 8) return
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h }
    const g = c.getContext('2d')!
    const u = ratio * Math.max(1, c.clientHeight / 220)
    const live = performance.now() - engine.frameAt < 800 && engine.frame.sound
    const strength = on ? 1 : 0.35
    g.clearRect(0, 0, w, h)

    // the glass: a faint frequency grid
    g.lineWidth = ratio
    g.font = `${10 * u}px Inter, sans-serif`
    g.textBaseline = 'alphabetic'
    const freqAxis = scope.kind === 'spectrum' || scope.kind === 'drive'
    if (freqAxis)
      for (const hz of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) {
        const x = Math.round(xOf(hz, w)) + 0.5
        g.strokeStyle = hz === 100 || hz === 1000 || hz === 10000 ? 'rgba(255,255,255,0.09)' : 'rgba(255,255,255,0.04)'
        g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke()
        g.fillStyle = 'rgba(255,255,255,0.28)'
        g.fillText(hz >= 1000 ? `${hz / 1000}k` : String(hz), x + 3 * u, h - 4 * u)
      }
    for (let i = 1; i < 4; i++) { const y = Math.round((h * i) / 4) + 0.5; g.strokeStyle = 'rgba(255,255,255,0.04)'; g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke() }

    // the sound itself, eased so it reads as a shape and not as flicker
    const spec = engine.spec
    const specY = (db: number) => h - ((Math.max(-90, Math.min(-6, db)) + 90) / 84) * h
    const drawSpectrum = (alpha: number) => {
      if (!spec) return
      const n = spec.post.length
      if (smooth.current.length !== n) smooth.current = spec.post.slice()
      const k = Math.min(1, dt * 14)
      for (let i = 0; i < n; i++) smooth.current[i] += ((live ? spec.post[i] : -90) - smooth.current[i]) * k
      if (live) {
        g.beginPath(); g.moveTo(0, h)
        for (let i = 0; i < n; i++) g.lineTo((i / (n - 1)) * w, specY(spec.pre[i]))
        g.lineTo(w, h); g.closePath(); g.fillStyle = `rgba(255,255,255,${0.06 * alpha})`; g.fill()
      }
      const fill = g.createLinearGradient(0, 0, 0, h)
      fill.addColorStop(0, `rgba(${YELLOW},${0.42 * alpha * strength})`); fill.addColorStop(1, `rgba(${YELLOW},0)`)
      g.beginPath(); g.moveTo(0, h)
      for (let i = 0; i < n; i++) g.lineTo((i / (n - 1)) * w, specY(smooth.current[i]))
      g.lineTo(w, h); g.closePath(); g.fillStyle = fill; g.fill()
      g.beginPath()
      for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * w, y = specY(smooth.current[i]); if (i === 0) g.moveTo(x, y); else g.lineTo(x, y) }
      g.strokeStyle = `rgba(${YELLOW},${0.18 * alpha * strength})`; g.lineWidth = 5 * u; g.stroke()
      g.strokeStyle = `rgba(${YELLOW},${0.95 * alpha * strength})`; g.lineWidth = 1.6 * u; g.stroke()
    }
    const caption = (t: string) => { g.fillStyle = 'rgba(255,255,255,0.5)'; g.font = `${11 * u}px Inter, sans-serif`; g.fillText(t, 8 * u, 15 * u) }

    if (scope.kind === 'spectrum') {
      drawSpectrum(1)
      for (const d of scope.dips ?? []) {
        // where a dip sits and how deep it goes
        const x = xOf(val(d.freq), w), depth = (Math.abs(val(d.cut)) / 12) * h * 0.5
        const grad = g.createLinearGradient(0, 0, 0, depth)
        grad.addColorStop(0, `rgba(255,255,255,${0.5 * strength})`); grad.addColorStop(1, 'rgba(255,255,255,0)')
        g.beginPath(); g.moveTo(x - 26 * u, 0); g.quadraticCurveTo(x, depth * 2, x + 26 * u, 0); g.closePath(); g.fillStyle = grad; g.fill()
        g.fillStyle = `rgba(255,255,255,${0.75 * strength})`; g.fillText(text(d.freq), x + 5 * u, depth + 14 * u)
      }
      for (const m of scope.marks ?? []) {
        if (m.on && val(m.on) < 0.5) continue
        const x = Math.round(xOf(val(m.id), w)) + 0.5
        g.setLineDash([5 * u, 4 * u]); g.strokeStyle = `rgba(255,255,255,${0.7 * strength})`; g.lineWidth = 1.2 * u
        g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); g.setLineDash([])
        g.fillStyle = `rgba(255,255,255,${0.85 * strength})`; g.fillText(text(m.id), x + 5 * u, 28 * u)
      }
      caption(live ? `${name}: the sound after the chain` : 'Play the song to see it here')
    }

    if (scope.kind === 'level') {
      // the loudness of the last eight seconds, and the level being aimed for
      const points = 240
      if (live || history.current.length) { history.current.push(live ? engine.frame.mo : -70); if (history.current.length > points) history.current.shift() }
      const top = -4, bottom = -44
      const yOf = (lufs: number) => ((top - Math.max(bottom, Math.min(top, lufs))) / (top - bottom)) * h
      for (const db of [-12, -18, -24, -30, -36]) { g.fillStyle = 'rgba(255,255,255,0.26)'; g.fillText(String(db), 6 * u, yOf(db) - 3 * u) }
      const hist = history.current
      if (hist.length > 1) {
        const fill = g.createLinearGradient(0, 0, 0, h)
        fill.addColorStop(0, `rgba(${YELLOW},${0.5 * strength})`); fill.addColorStop(1, `rgba(${YELLOW},0.02)`)
        const x0 = w - ((hist.length - 1) / (points - 1)) * w
        g.beginPath(); g.moveTo(x0, h)
        hist.forEach((v, i) => g.lineTo(x0 + (i / (points - 1)) * w, yOf(v)))
        g.lineTo(w, h); g.closePath(); g.fillStyle = fill; g.fill()
        g.beginPath()
        hist.forEach((v, i) => { const x = x0 + (i / (points - 1)) * w; if (i === 0) g.moveTo(x, yOf(v)); else g.lineTo(x, yOf(v)) })
        g.strokeStyle = `rgba(${YELLOW},${0.95 * strength})`; g.lineWidth = 1.6 * u; g.stroke()
      }
      if (scope.target) {
        const y = Math.round(yOf(val(scope.target))) + 0.5
        g.setLineDash([6 * u, 4 * u]); g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 1.2 * u
        g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); g.setLineDash([])
        g.fillStyle = 'rgba(255,255,255,0.9)'; g.fillText(`Target ${text(scope.target)}`, w - 120 * u, y - 5 * u)
      }
      caption(live ? `Loudness now ${engine.frame.mo.toFixed(1)} LUFS, the last eight seconds` : 'Play the song to see its loudness here')
    }

    if (scope.kind === 'drive') {
      drawSpectrum(0.45)
      // a picture of how hard the drive is set: straight is clean, the more it bends the more it adds
      const size = Math.min(h - 26 * u, w * 0.4), left = w - size - 14 * u, topY = (h - size) / 2
      const k = 0.4 + norm(scope.drive) * 7
      g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(left, topY, size, size)
      g.strokeStyle = 'rgba(255,255,255,0.12)'; g.lineWidth = ratio
      g.strokeRect(left + 0.5, topY + 0.5, size, size)
      g.beginPath(); g.moveTo(left, topY + size); g.lineTo(left + size, topY); g.stroke()
      g.beginPath()
      for (let i = 0; i <= 60; i++) {
        const x = -1 + (i / 60) * 2, y = Math.tanh(k * x) / Math.tanh(k)
        const px = left + ((x + 1) / 2) * size, py = topY + size - ((y + 1) / 2) * size
        if (i === 0) g.moveTo(px, py); else g.lineTo(px, py)
      }
      g.strokeStyle = `rgba(${YELLOW},${0.25 * strength})`; g.lineWidth = 6 * u; g.stroke()
      g.strokeStyle = `rgba(${YELLOW},${strength})`; g.lineWidth = 2 * u; g.stroke()
      g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillText('Drive, as a picture of the setting', left, topY - 5 * u)
      caption(live ? `${name}: the sound after the chain` : 'Play the song to see it here')
    }

    if (scope.kind === 'echo') {
      drawSpectrum(0.3)
      const bpm = engine.frame.bpm || 120
      const step = val(scope.sync) > 0.5 ? noteSeconds(text(scope.note), bpm) : val(scope.time) / 1000
      const fb = Math.min(0.97, val(scope.feedback) / 100)
      const span = Math.max(2, step * 6)
      const base = h - 18 * u, tall = h - 40 * u
      g.fillStyle = 'rgba(255,255,255,0.3)'
      for (let s = 0; s <= span; s += span > 4 ? 1 : 0.5) g.fillText(`${s} s`, (s / span) * (w - 30 * u) + 8 * u, h - 4 * u)
      // the sound, then each repeat at the level the feedback leaves it
      let level = 1
      for (let i = 0; i < 24; i++) {
        const t = i * step
        if (t > span || level < 0.02 || step < 0.004) break
        const x = (t / span) * (w - 30 * u) + 8 * u
        g.fillStyle = i === 0 ? `rgba(255,255,255,${0.85 * strength})` : `rgba(${YELLOW},${(0.35 + 0.65 * level) * strength})`
        g.fillRect(x, base - tall * level, Math.max(3 * u, 7 * u), tall * level)
        level *= i === 0 ? 0.7 : fb
      }
      caption(`Repeats every ${step >= 1 ? step.toFixed(2) + ' s' : Math.round(step * 1000) + ' ms'}${val(scope.sync) > 0.5 ? ` (${text(scope.note)} at ${bpm.toFixed(0)} BPM)` : ''}`)
    }

    if (scope.kind === 'tail') {
      drawSpectrum(0.3)
      if (val(scope.auto) > 0.5) caption('Length follows the song (Auto). Switch Auto off to set the decay by hand.')
      else {
        // the time the space takes to fall by 60 dB, drawn as it falls
        const decay = Math.max(0.1, val(scope.decay)), pre = val(scope.pre) / 1000
        const span = Math.max(2, (decay + pre) * 1.15), base = h - 18 * u, tall = h - 40 * u
        const xAt = (t: number) => (t / span) * (w - 16 * u) + 8 * u
        g.fillStyle = 'rgba(255,255,255,0.3)'
        for (let s = 0; s <= span; s += span > 5 ? 2 : 1) g.fillText(`${s} s`, xAt(s), h - 4 * u)
        g.fillStyle = `rgba(255,255,255,${0.85 * strength})`; g.fillRect(xAt(0), base - tall, 4 * u, tall)
        const fill = g.createLinearGradient(0, base - tall, 0, base)
        fill.addColorStop(0, `rgba(${YELLOW},${0.6 * strength})`); fill.addColorStop(1, `rgba(${YELLOW},0.03)`)
        g.beginPath(); g.moveTo(xAt(pre), base)
        for (let i = 0; i <= 80; i++) { const t = (i / 80) * decay; g.lineTo(xAt(pre + t), base - tall * 0.8 * (1 - t / decay) ** 2.2) }
        g.lineTo(xAt(pre + decay), base); g.closePath(); g.fillStyle = fill; g.fill()
        caption(`Dies away in ${decay.toFixed(1)} s${pre > 0.001 ? `, starting ${Math.round(pre * 1000)} ms after the voice` : ''}`)
      }
    }

    if (!on) { g.fillStyle = 'rgba(255,255,255,0.55)'; g.font = `${11 * u}px Inter, sans-serif`; g.fillText('Switched off', w - 76 * u, 15 * u) }
  })

  return (
    <div className="scope" data-on={on || undefined}>
      <canvas ref={canvas} aria-label={`${name}: live display`} role="img" />
      <i className="scope-glass" aria-hidden="true" />
    </div>
  )
}
