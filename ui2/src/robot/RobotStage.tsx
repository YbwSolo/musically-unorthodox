import { useEffect, useRef, useState } from 'react'
import { engine, useOptions, usePaused } from '../bridge/engine'
import { newMemory, stepBot } from './brain'
import { getDiag, setDiag } from './diag'
import { RobotScene, type DeskData } from './scene'

// the console's twelve faders: the eight EQ bands' gains (from the engine's own EQ state), then these settings
const DESK_PARAMS = ['compThreshold', 'compRatio', 'satDrive', 'outputGain']
const deskData: DeskData = { faders: new Array(12).fill(0.5), spectrum: null }
function readDesk(): DeskData {
  const bands = engine.eq?.bands
  for (let i = 0; i < 8; i++) { const b = bands?.[i]; deskData.faders[i] = b && b.on && engine.eq?.on ? Math.max(0, Math.min(1, 0.5 + b.g / 36)) : 0.5 }
  for (let j = 0; j < 4; j++) deskData.faders[8 + j] = engine.values.get(DESK_PARAMS[j])?.[1] ?? 0.5
  deskData.spectrum = engine.spec?.post ?? null
  return deskData
}

// The window the robot lives behind. This component owns the drawing loop and everything about when not to
// draw: a hidden or closed plugin window draws nothing, a window in the background draws slowly, and if the
// computer cannot do 3D (or loses its graphics context) the rest of the plugin carries on without the robot.
// 3D that cannot keep up is worse than no 3D: it makes the whole plugin window sluggish. If the view misses half
// its frame rate for six seconds running, the page steps down (low graphics, then no robot) and says so.
const governorOn = new URLSearchParams(location.search).get('governor') !== 'off'

export function RobotStage({ gfx }: { gfx: number }) {
  const options = useOptions()
  const paused = usePaused()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const fps = useRef(options.fps)
  fps.current = options.fps
  const [attempt, setAttempt] = useState(0)          // goes up to rebuild the scene after the context comes back
  const [problem, setProblem] = useState<'' | 'unavailable' | 'lost'>('')

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let scene: RobotScene
    try { scene = new RobotScene(canvas, gfx) }
    catch { setProblem('unavailable'); setDiag({ webgl: 'unavailable', line: '3D is not available on this computer.' }); return }
    setProblem('')
    setDiag({ webgl: 'starting' })

    let disposed = false, ready = false, raf = 0
    const memory = newMemory((Date.now() & 0xffff) | 1)
    let pointer: { x: number; y: number } | null = null
    let pointerAt = 0, clicked = false

    // each graphics mode loads its own version of MU-01: 30,000 triangles with 2K textures, 15,000 with 1K,
    // or 7,000 with 512-pixel textures
    scene.load(`./models/mu01_${gfx >= 2 ? 'high' : gfx === 1 ? 'low' : 'min'}.glb`, './models/mu_desk.glb').then(() => {
      if (disposed) return
      ready = true
      const info = scene.info()
      setDiag({ webgl: 'ok', renderer: info.renderer, clips: info.clips.length, joints: info.joints })
    }).catch(() => { if (!disposed) setDiag({ webgl: 'ok', line: 'The robot model could not be loaded.' }) })

    const resize = () => { const r = canvas.getBoundingClientRect(); if (r.width > 0 && r.height > 0) scene.setSize(r.width, r.height) }
    const observer = new ResizeObserver(resize)
    observer.observe(canvas)
    resize()

    // the pointer anywhere in the plugin window, measured from the robot's head
    const onMove = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect()
      pointer = { x: (e.clientX - (r.left + r.width / 2)) / (window.innerWidth * 0.45), y: (e.clientY - (r.top + r.height * 0.3)) / (window.innerHeight * 0.5) }
      pointerAt = performance.now()
    }
    const onLeave = () => { pointer = null }
    const onClick = () => { clicked = true }
    engine.want(DESK_PARAMS)
    window.addEventListener('pointermove', onMove)
    document.documentElement.addEventListener('pointerleave', onLeave)
    canvas.addEventListener('click', onClick)

    const onLost = (e: Event) => { e.preventDefault(); if (!disposed) { setProblem('lost'); setDiag({ webgl: 'lost', line: 'The graphics card dropped the 3D view. It will come back by itself.' }) } }
    const onRestored = () => { if (!disposed) setAttempt((n) => n + 1) }
    canvas.addEventListener('webglcontextlost', onLost)
    canvas.addEventListener('webglcontextrestored', onRestored)
    ;(window as unknown as { __muLoseContext?: () => void }).__muLoseContext = () => scene.loseContext()

    let last = performance.now(), lastDraw = 0
    let drawn = 0, spent = 0, worst = 0, windowStart = performance.now(), slowWindows = 0
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    const loop = (now: number) => {
      raf = 0
      if (disposed || document.hidden || engine.paused) return       // restarted by the listeners below
      raf = requestAnimationFrame(loop)
      // 60 or 30 as chosen, but only in the window being used: of several open plugin windows one draws at
      // full rate and the rest at 10. (Whether the host program is in front is reported but not acted on yet:
      // a host that runs plugins in a helper process may never count as being in front.)
      let target = fps.current === 30 || reduced ? 30 : 60
      if (gfx === 1) target = Math.min(target, 30)        // low graphics: 30 at most
      if (gfx === 0) target = 6                           // performance mode: a still pose needs very few frames
      if (!engine.frame.lead) target = Math.min(target, 10)
      if (now - lastDraw < 1000 / target - 2) return
      lastDraw = now
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now

      const t0 = performance.now()
      const out = stepBot(memory, {
        frame: engine.frame, state: engine.state, frameAge: (now - engine.frameAt) / 1000,
        pointer, pointerAge: (now - pointerAt) / 1000, clicked,
        touching: now - engine.touched.at < 1200, problem: engine.state?.update.phase === 7,
        offer: !!engine.talk?.offer, booth: !!engine.practice?.playing,
      }, dt)
      clicked = false
      if (ready) scene.update(dt, out, engine.frame, readDesk())
      const ms = performance.now() - t0
      drawn++; spent += ms; worst = Math.max(worst, ms)
      if (out.line !== getDiag().line && getDiag().webgl === 'ok') setDiag({ line: out.line })

      if (now - windowStart >= 2000) {
        const seconds = (now - windowStart) / 1000
        const info = scene.info()
        const fpsNow = Math.round(drawn / seconds)
        setDiag({ fps: fpsNow, frameMs: +(spent / Math.max(1, drawn)).toFixed(2), worstMs: +worst.toFixed(1), target, calls: info.calls, triangles: info.triangles, width: canvas.width, height: canvas.height })
        // only the window being used is judged, and only once the model is up
        slowWindows = ready && (target >= 30 ? fpsNow < target * 0.5 : gfx === 0 && engine.frame.lead && fpsNow < 3) ? slowWindows + 1 : 0
        if (governorOn && slowWindows >= 3) { slowWindows = 0; engine.escalate() }
        drawn = 0; spent = 0; worst = 0; windowStart = now
      }
    }
    const wake = () => { if (!raf && !disposed && !document.hidden && !engine.paused) { last = performance.now(); raf = requestAnimationFrame(loop) } }
    document.addEventListener('visibilitychange', wake)
    const stopListening = engine.subscribe('paused', wake)
    wake()

    return () => {
      disposed = true
      if (raf) cancelAnimationFrame(raf)
      observer.disconnect()
      window.removeEventListener('pointermove', onMove)
      document.documentElement.removeEventListener('pointerleave', onLeave)
      canvas.removeEventListener('click', onClick)
      canvas.removeEventListener('webglcontextlost', onLost)
      canvas.removeEventListener('webglcontextrestored', onRestored)
      document.removeEventListener('visibilitychange', wake)
      stopListening()
      scene.dispose()
    }
  }, [gfx, attempt])

  return (
    <div className="bay-view" data-paused={paused || undefined}>
      {/* a new canvas for every attempt: a canvas that has lost its context cannot be given a fresh one */}
      <canvas key={`${attempt}-${gfx}`} ref={canvasRef} className="bay-canvas" aria-label="MU-01. Click to say hello." />
      {problem && (
        <div className="bay-note" role="status">
          <strong>{problem === 'lost' ? 'The 3D view stopped' : 'No 3D on this computer'}</strong>
          <span>{problem === 'lost' ? 'The graphics card dropped it. Everything else still works.' : 'Mixing, meters and the EQ all still work without the robot.'}</span>
          {problem === 'lost' && <button className="plate-button" onClick={() => setAttempt((n) => n + 1)}>Bring it back</button>}
        </div>
      )}
    </div>
  )
}
