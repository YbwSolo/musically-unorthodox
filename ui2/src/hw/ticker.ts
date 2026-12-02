import { useEffect, useRef } from 'react'
import { engine } from '../bridge/engine'

// Runs a drawing function at a steady rate, and not at all while the plugin window is hidden.
export function useTicker(fn: (dt: number, now: number) => void, fps = 30) {
  const ref = useRef(fn)
  ref.current = fn
  useEffect(() => {
    let raf = 0, last = performance.now(), lastRun = 0, stopped = false
    const loop = (now: number) => {
      raf = 0
      if (stopped || document.hidden || engine.paused) return
      raf = requestAnimationFrame(loop)
      // performance mode: everything on the panel refreshes at half its usual rate
      const rate = engine.gfx() === 0 ? Math.max(4, fps / 2) : fps
      if (now - lastRun < 1000 / rate - 2) return
      lastRun = now
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      ref.current(dt, now)
    }
    const wake = () => { if (!raf && !stopped && !document.hidden && !engine.paused) { last = performance.now(); raf = requestAnimationFrame(loop) } }
    document.addEventListener('visibilitychange', wake)
    const off = engine.subscribe('paused', wake)
    wake()
    return () => { stopped = true; if (raf) cancelAnimationFrame(raf); document.removeEventListener('visibilitychange', wake); off() }
  }, [fps])
}
