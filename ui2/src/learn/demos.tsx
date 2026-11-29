import { useEffect, useRef } from 'react'
import { engine } from '../bridge/engine'
import type { BoothPicture, BoothSettings } from '../bridge/protocol'
import { useTicker } from '../hw/ticker'

const FLOOR = -54
const db = (v: number) => (v > 0.00001 ? 20 * Math.log10(v) : -120)

function sized(c: HTMLCanvasElement) {
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const w = c.clientWidth, h = c.clientHeight
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr) }
  const g = c.getContext('2d')!
  g.setTransform(dpr, 0, 0, dpr, 0, 0)
  g.clearRect(0, 0, w, h)
  return { g, w, h }
}
const head = (g: CanvasRenderingContext2D, w: number, h: number) => {
  const p = engine.practice
  if (!p?.playing) return
  const x = p.head * w
  g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke()
}

// The whole loop through the booth's compressor: the sound before (pale), after (yellow line), what was turned
// down (hanging from the top), and the threshold to drag. Every shape is the compressor's own output.
export function CompDemo({ s, picture, onChange }: { s: BoothSettings; picture?: BoothPicture; onChange: (c: Partial<BoothSettings>) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const drag = useRef(false)
  const yOf = (d: number, h: number) => 8 + (1 - (Math.max(FLOOR, Math.min(0, d)) - FLOOR) / -FLOOR) * (h - 16)
  useTicker(() => {
    const c = canvas.current
    if (!c) return
    const { g, w, h } = sized(c)
    g.strokeStyle = 'rgba(255,255,255,0.07)'; g.fillStyle = 'rgba(255,255,255,0.4)'; g.font = `600 ${Math.max(9, w / 70)}px Inter, sans-serif`; g.lineWidth = 1
    for (const d of [-48, -36, -24, -12]) { const y = Math.round(yOf(d, h)) + 0.5; g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); g.fillText(`${d} dB`, 6, y - 3) }
    if (picture && picture.before.length) {
      const n = picture.before.length, X = (i: number) => (i / (n - 1)) * w
      g.beginPath(); g.moveTo(0, h)
      for (let i = 0; i < n; i++) g.lineTo(X(i), yOf(db(picture.before[i]), h))
      g.lineTo(w, h); g.closePath(); g.fillStyle = 'rgba(232,232,224,0.3)'; g.fill()
      if (!s.bypass) {
        g.beginPath(); g.moveTo(0, 8)
        for (let i = 0; i < picture.reduction.length; i++) g.lineTo(X(i), 8 + (Math.min(-FLOOR, picture.reduction[i]) / -FLOOR) * (h - 16))
        g.lineTo(w, 8); g.closePath(); g.fillStyle = 'rgba(251,242,13,0.3)'; g.fill()
        g.beginPath()
        for (let i = 0; i < n; i++) { const y = yOf(db(picture.after[i]), h); if (i === 0) g.moveTo(0, y); else g.lineTo(X(i), y) }
        g.strokeStyle = '#fbf20d'; g.lineWidth = 1.6; g.shadowColor = 'rgba(251,242,13,0.6)'; g.shadowBlur = 6; g.stroke(); g.shadowBlur = 0
      }
    }
    const ty = Math.round(yOf(s.threshold, h)) + 0.5
    g.setLineDash([7, 5]); g.strokeStyle = '#fbf20d'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(0, ty); g.lineTo(w, ty); g.stroke(); g.setLineDash([])
    g.fillStyle = '#fbf20d'; g.beginPath(); g.moveTo(w, ty); g.lineTo(w - 13, ty - 8); g.lineTo(w - 13, ty + 8); g.closePath(); g.fill()
    head(g, w, h)
  }, 30)
  const set = (e: React.PointerEvent) => { const r = canvas.current!.getBoundingClientRect(); onChange({ threshold: Math.max(FLOOR, Math.min(0, FLOOR + (1 - (e.clientY - r.top - 8) / (r.height - 16)) * -FLOOR)) }) }
  return <canvas ref={canvas} className="display-canvas scope-canvas" aria-label="The loop before and after the compressor. Drag to move the threshold."
    onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = true; set(e) }} onPointerMove={(e) => { if (drag.current) set(e) }}
    onPointerUp={() => { drag.current = false }} onPointerCancel={() => { drag.current = false }} />
}

const MIN_HZ = 20, MAX_HZ = 20000
const xOf = (hz: number, w: number) => (Math.log(hz / MIN_HZ) / Math.log(MAX_HZ / MIN_HZ)) * w
const hzOf = (x: number, w: number) => MIN_HZ * Math.pow(MAX_HZ / MIN_HZ, Math.min(1, Math.max(0, x / w)))

// The loop's measured spectrum after the band, the band's own curve, and the band as a point to drag
// (sideways: frequency; up and down: gain; wheel: width).
export function EqDemo({ s, picture, onChange }: { s: BoothSettings; picture?: BoothPicture; onChange: (c: Partial<BoothSettings>) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const drag = useRef(false)
  const live = useRef({ s, onChange })
  live.current = { s, onChange }
  const yOf = (d: number, h: number) => h / 2 - (d / 18) * (h / 2 - 12)
  useTicker(() => {
    const c = canvas.current
    if (!c) return
    const { g, w, h } = sized(c)
    g.strokeStyle = 'rgba(255,255,255,0.07)'; g.fillStyle = 'rgba(255,255,255,0.4)'; g.font = `600 ${Math.max(9, w / 70)}px Inter, sans-serif`; g.lineWidth = 1
    for (const hz of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) { const x = Math.round(xOf(hz, w)) + 0.5; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); g.fillText(hz >= 1000 ? `${hz / 1000}k` : `${hz}`, x + 4, h - 6) }
    g.strokeStyle = 'rgba(255,255,255,0.16)'; g.beginPath(); g.moveTo(0, yOf(0, h)); g.lineTo(w, yOf(0, h)); g.stroke()
    if (picture && picture.spectrum.length) {
      const n = picture.spectrum.length
      const top = Math.max(...picture.spectrum) + 6
      g.beginPath(); g.moveTo(0, h)
      for (let i = 0; i < n; i++) g.lineTo((i / (n - 1)) * w, h - Math.max(0, Math.min(1, (picture.spectrum[i] - (top - 48)) / 48)) * (h - 10))
      g.lineTo(w, h); g.closePath()
      const fill = g.createLinearGradient(0, 0, 0, h); fill.addColorStop(0, 'rgba(232,232,224,0.5)'); fill.addColorStop(1, 'rgba(232,232,224,0.06)')
      g.fillStyle = fill; g.fill()
      if (picture.curve.length) {
        g.beginPath()
        for (let i = 0; i < picture.curve.length; i++) { const y = yOf(Math.max(-18, Math.min(18, picture.curve[i])), h); if (i === 0) g.moveTo(0, y); else g.lineTo((i / (picture.curve.length - 1)) * w, y) }
        g.strokeStyle = s.bypass ? 'rgba(251,242,13,0.35)' : '#fbf20d'; g.lineWidth = 2; g.shadowColor = 'rgba(251,242,13,0.6)'; g.shadowBlur = s.bypass ? 0 : 7; g.stroke(); g.shadowBlur = 0
      }
    }
    const x = xOf(s.eqFreq, w), y = yOf(s.eqGain, h)
    g.fillStyle = '#fbf20d'; g.shadowColor = '#fbf20d'; g.shadowBlur = 12; g.beginPath(); g.arc(x, y, 7, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0
    g.fillStyle = '#0a0a0a'; g.beginPath(); g.arc(x, y, 2.5, 0, Math.PI * 2); g.fill()
  }, 30)
  useEffect(() => {
    const c = canvas.current
    if (!c) return
    const onWheel = (e: WheelEvent) => { e.preventDefault(); live.current.onChange({ eqQ: Math.min(12, Math.max(0.3, live.current.s.eqQ * Math.pow(2, -Math.sign(e.deltaY) * 0.25))) }) }
    c.addEventListener('wheel', onWheel, { passive: false })
    return () => c.removeEventListener('wheel', onWheel)
  }, [])
  const set = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect()
    onChange({ eqFreq: hzOf(e.clientX - r.left, r.width), eqGain: Math.max(-18, Math.min(18, ((r.height / 2 - (e.clientY - r.top)) / (r.height / 2 - 12)) * 18)) })
  }
  return <canvas ref={canvas} className="display-canvas" aria-label="The loop's spectrum and the EQ band. Drag the point: sideways for frequency, up and down for gain. The wheel changes the width."
    onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = true; set(e) }} onPointerMove={(e) => { if (drag.current) set(e) }}
    onPointerUp={() => { drag.current = false }} onPointerCancel={() => { drag.current = false }} />
}

// A space seen from above, with sound leaving the clap and bouncing off the walls (an illustration, sized and
// timed from the settings), beside the reverb's own tail as it was measured.
interface Ray { x: number; y: number; vx: number; vy: number; born: number }
export function RoomDemo({ s, picture }: { s: BoothSettings; picture?: BoothPicture }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const rays = useRef<Ray[]>([])
  const lastHead = useRef(0)
  useTicker((dt, now) => {
    const c = canvas.current
    if (!c) return
    const { g, w, h } = sized(c)
    const left = w * 0.46
    // ---- the room
    const big = [0.55, 0.6, 1, 0.75, 1.15, 0.8, 0.7, 0.95, 0.6][s.rvType] ?? 0.8
    const side = Math.min(left - 30, h - 44) * Math.min(1, 0.42 + 0.3 * big * s.rvSize)
    const rx = (left - side * 1.25) / 2, ry = (h - side) / 2 + 6, rw = side * 1.25, rh = side
    g.strokeStyle = 'rgba(255,255,255,0.5)'; g.lineWidth = 2; g.strokeRect(rx, ry, rw, rh)
    g.fillStyle = 'rgba(255,255,255,0.03)'; g.fillRect(rx, ry, rw, rh)
    const sx = rx + rw * 0.3, sy = ry + rh * 0.6
    const playing = !!engine.practice?.playing, at = engine.practice?.head ?? 0
    // a clap sits at the start and the middle of the loop: when the playhead passes one, sound leaves in every direction
    const crossed = (mark: number) => (lastHead.current <= mark && at > mark) || (at < lastHead.current && mark < 0.02)
    if (playing && !s.bypass && s.rvMix > 0.01 && (crossed(0.01) || crossed(0.5))) for (let k = 0; k < 26; k++) { const a = (k / 26) * Math.PI * 2 + 0.1; rays.current.push({ x: sx, y: sy, vx: Math.cos(a), vy: Math.sin(a), born: now + s.rvPre }) }
    lastHead.current = at
    const life = Math.max(0.25, s.rvDecay) * 1000, speed = 230
    rays.current = rays.current.filter((r) => now - r.born < life)
    for (const r of rays.current) {
      if (now < r.born) continue
      r.x += r.vx * speed * dt; r.y += r.vy * speed * dt
      if (r.x < rx || r.x > rx + rw) { r.vx = -r.vx; r.x = Math.max(rx, Math.min(rx + rw, r.x)) }
      if (r.y < ry || r.y > ry + rh) { r.vy = -r.vy; r.y = Math.max(ry, Math.min(ry + rh, r.y)) }
      const fade = Math.pow(1 - (now - r.born) / life, 1.6) * Math.min(1, 0.3 + s.rvMix * 1.6)
      g.fillStyle = `rgba(251,242,13,${fade})`; g.beginPath(); g.arc(r.x, r.y, 2.6, 0, Math.PI * 2); g.fill()
    }
    g.fillStyle = '#ffffff'; g.beginPath(); g.arc(sx, sy, 5, 0, Math.PI * 2); g.fill()
    g.fillStyle = 'rgba(255,255,255,0.55)'; g.font = `600 ${Math.max(9, w / 78)}px Inter, sans-serif`
    g.fillText('Illustration: sound leaving the clap and bouncing', 10, h - 8)

    // ---- the measured tail
    const x0 = left + 24, x1 = w - 12, y0 = 14, y1 = h - 26
    g.strokeStyle = 'rgba(255,255,255,0.07)'; g.lineWidth = 1
    for (const d of [-20, -40, -60]) { const y = y0 + (-d / 70) * (y1 - y0); g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke(); g.fillStyle = 'rgba(255,255,255,0.4)'; g.fillText(`${d} dB`, x0 + 4, y - 3) }
    if (picture && picture.decay.length && picture.tailSeconds > 0) {
      const top = Math.max(...picture.decay), n = picture.decay.length
      g.beginPath(); g.moveTo(x0, y1)
      for (let i = 0; i < n; i++) g.lineTo(x0 + (i / (n - 1)) * (x1 - x0), y0 + Math.min(1, Math.max(0, (top - picture.decay[i]) / 70)) * (y1 - y0))
      g.lineTo(x1, y1); g.closePath(); g.fillStyle = 'rgba(251,242,13,0.28)'; g.fill(); g.strokeStyle = '#fbf20d'; g.lineWidth = 1.6; g.stroke()
      if (picture.rt60 > 0 && picture.rt60 < picture.tailSeconds) {
        const x = x0 + (picture.rt60 / picture.tailSeconds) * (x1 - x0)
        g.setLineDash([5, 4]); g.strokeStyle = 'rgba(255,255,255,0.7)'; g.beginPath(); g.moveTo(x, y0); g.lineTo(x, y1); g.stroke(); g.setLineDash([])
        g.fillStyle = '#ffffff'; g.fillText(`${picture.rt60.toFixed(2)} s to die away`, Math.min(x + 6, x1 - 120), y0 + 12)
      }
      g.fillStyle = 'rgba(255,255,255,0.55)'; g.fillText(`Measured: one clap through this reverb, ${picture.tailSeconds.toFixed(1)} s`, x0, h - 8)
    } else { g.fillStyle = 'rgba(255,255,255,0.55)'; g.fillText('Measuring the reverb', x0, h - 8) }
  }, 60)
  return <canvas ref={canvas} className="display-canvas scope-canvas" aria-label="A room with sound bouncing in it, and the reverb's measured tail" />
}
