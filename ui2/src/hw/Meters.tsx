import { useRef } from 'react'
import { engine } from '../bridge/engine'
import { useTicker } from './ticker'

// The meter rail on the right of every page: level left and right, gain reduction, loudness and true peak, read
// from the engine's frames. These update thirty times a second, so they are written straight onto the canvas
// and into the readouts without going through React.
const LEDS = 34
const dbToLed = (db: number) => Math.max(0, Math.min(LEDS, ((db + 60) / 60) * LEDS))

export function Meters() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const lufs = useRef<HTMLSpanElement>(null)
  const peak = useRef<HTMLSpanElement>(null)
  const held = useRef([0, 0, 0])

  useTicker((dt) => {
    const c = canvas.current
    if (!c) return
    const f = engine.frame
    const fresh = performance.now() - engine.frameAt < 600
    const levels = fresh ? [dbToLed(f.pk[0]), dbToLed(f.pk[1])] : [0, 0]
    const reduction = fresh ? Math.min(LEDS, (Math.max(f.gr[0], f.gr[2]) / 24) * LEDS) : 0
    const h = held.current
    for (let i = 0; i < 2; i++) h[i] = levels[i] > h[i] ? levels[i] : Math.max(levels[i], h[i] - dt * 40)
    h[2] = reduction > h[2] ? reduction : Math.max(reduction, h[2] - dt * 34)

    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const w = Math.round(c.clientWidth * dpr), hh = Math.round(c.clientHeight * dpr)
    if (c.width !== w || c.height !== hh) { c.width = w; c.height = hh }
    const g = c.getContext('2d')!
    g.clearRect(0, 0, w, hh)
    const colW = w / 3.6, gap = colW * 0.3, ledH = hh / LEDS
    for (let col = 0; col < 3; col++) {
      const x = col * (colW + gap)
      for (let i = 0; i < LEDS; i++) {
        // the two level columns fill from the bottom; the reduction column fills from the top, as on a compressor
        const lit = col < 2 ? h[col] > i + 0.5 : h[2] > LEDS - 1 - i + 0.5
        const hot = col < 2 && i >= LEDS - 3
        g.fillStyle = lit ? (hot ? '#ff3b30' : col === 2 ? '#f4f4ef' : '#fbf20d') : 'rgba(255,255,255,0.055)'
        if (lit) { g.shadowColor = g.fillStyle; g.shadowBlur = 5 * dpr } else g.shadowBlur = 0
        g.fillRect(x, hh - (i + 1) * ledH + ledH * 0.18, colW, ledH * 0.64)
      }
    }
    g.shadowBlur = 0
    if (lufs.current) lufs.current.textContent = fresh && f.st > -70 ? f.st.toFixed(1) : '--.-'
    if (peak.current) peak.current.textContent = fresh && f.tp > -70 ? (f.tp > 0 ? '+' : '') + f.tp.toFixed(1) : '--.-'
  }, 30)

  return (
    <aside className="meters" aria-label="Levels">
      <div className="meter-well"><canvas ref={canvas} className="meter-leds" aria-label="Left level, right level and gain reduction" /></div>
      <div className="meter-legends"><span>L</span><span>R</span><span>GR</span></div>
      <div className="meter-reads">
        <div><span className="legend">LUFS</span><span className="lcd lcd-small" ref={lufs}>--.-</span></div>
        <div><span className="legend">Peak</span><span className="lcd lcd-small" ref={peak}>--.-</span></div>
      </div>
    </aside>
  )
}
