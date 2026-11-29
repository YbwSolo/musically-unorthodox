import { useRef } from 'react'
import { useTicker } from './ticker'

// A row of lamps showing how much a stage is turning down right now. It reads its number when it draws, so
// thirty updates a second cost no React work.
export function Strip({ read, max = 18, label }: { read: () => number; max?: number; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const text = useRef<HTMLSpanElement>(null)
  const held = useRef(0)
  useTicker((dt) => {
    const c = canvas.current
    if (!c) return
    const v = Math.max(0, read())
    held.current = v > held.current ? v : Math.max(v, held.current - dt * 24)
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr)
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h }
    const g = c.getContext('2d')!
    g.clearRect(0, 0, w, h)
    const lamps = 24, cell = w / lamps, lit = (held.current / max) * lamps
    for (let i = 0; i < lamps; i++) {
      const on = lit > i + 0.3
      g.fillStyle = on ? (i >= lamps - 4 ? '#ff5a3c' : '#fbf20d') : 'rgba(255,255,255,0.06)'
      g.shadowColor = on ? g.fillStyle : 'transparent'; g.shadowBlur = on ? 5 * dpr : 0
      g.fillRect(i * cell + cell * 0.16, h * 0.2, cell * 0.68, h * 0.6)
    }
    g.shadowBlur = 0
    if (text.current) text.current.textContent = held.current >= 0.05 ? `-${held.current.toFixed(1)} dB` : '0.0 dB'
  }, 30)
  return (
    <div className="strip-meter" aria-label={label}>
      <span className="legend">{label}</span>
      <div className="strip-well"><canvas ref={canvas} className="strip-leds" /></div>
      <span className="lcd lcd-small strip-read" ref={text}>0.0 dB</span>
    </div>
  )
}
