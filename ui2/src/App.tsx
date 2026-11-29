import { useEffect, useRef, useState } from 'react'
import { engine, useGovernor, useHello, useOptions, usePaused, useSize, useSlowState } from './bridge/engine'
import { EqDisplay } from './eq/EqDisplay'
import { Circuit } from './hw/Circuit'
import { AskBar } from './assistant/AskBar'
import { Knob } from './hw/Knob'
import { Meters } from './hw/Meters'
import { Switch } from './hw/Switch'
import { useTicker } from './hw/ticker'
import { getDiag, setDiag, useDiag } from './robot/diag'
import { RobotStage } from './robot/RobotStage'

export function App() {
  const hello = useHello()
  const options = useOptions()
  const state = useSlowState()
  const paused = usePaused()
  const size = useSize()
  const governor = useGovernor()
  const botOn = !!options.bot && governor < 3
  const gfx = engine.gfx()
  const report = useRef({ at: performance.now(), frames: 0 })
  const diag = useDiag()
  const [showDiag, setShowDiag] = useState(false)
  const tempo = useRef<HTMLSpanElement>(null)
  const inPlugin = engine.backend.kind === 'plugin'

  useEffect(() => { if (!botOn) setDiag({ webgl: 'off', line: governor >= 3 ? '3D was too slow on this computer, so the robot was switched off.' : 'The robot is switched off.', fps: 0, frameMs: 0, worstMs: 0, calls: 0, triangles: 0 }) }, [botOn, governor])
  // no context menu, no text selection by dragging: this is an instrument panel, not a web page
  useEffect(() => {
    const stop = (e: Event) => e.preventDefault()
    window.addEventListener('contextmenu', stop)
    return () => window.removeEventListener('contextmenu', stop)
  }, [])

  useTicker(() => {
    if (!tempo.current) return
    const f = engine.frame
    const fresh = performance.now() - engine.frameAt < 600
    tempo.current.textContent = !fresh ? 'No audio engine' : `${f.bpmKnown ? f.bpm.toFixed(1) + ' BPM' : 'Tempo unknown'}  ${f.play ? 'Playing' : 'Stopped'}`
    // every two seconds: what the page measured, for the diagnostics panel and for the plugin (robot on or off)
    const now = performance.now(), r = report.current
    if (now - r.at >= 2000) {
      setDiag({ engineHz: Math.round((engine.frames - r.frames) / ((now - r.at) / 1000)) })
      engine.reportStats({ ...getDiag(), dpr: window.devicePixelRatio, governor: engine.governor, lead: f.lead, fg: f.fg, lastFrameT: f.t, framesSeen: engine.frames })
      report.current = { at: now, frames: engine.frames }
    }
  }, 8)

  return (
    <div className="unit" data-ready={hello ? 'yes' : 'no'} data-paused={paused || undefined}>
      <div className="trim" />
      {['tl', 'tr', 'bl', 'br'].map((c) => <i key={c} className={`screw screw-${c}`} />)}

      <header className="top">
        <div className="brand">
          <img src="./img/mu_logo.png" alt="Musically Unorthodox" draggable={false} />
          <span className="model">2.0{hello?.preview ? ' preview' : ''}</span>
        </div>
        <div className="lcd status" aria-live="off">
          <span className="status-main">{state ? `${state.track || 'This track'}  ·  ${state.roleName}` : 'Connecting to the audio engine'}</span>
          <span className="status-sub">{state?.preset ? `Preset: ${state.preset}` : state ? `${state.instances} ${state.instances === 1 ? 'instance' : 'instances'} in this session` : ''}</span>
          <span className="status-tempo" ref={tempo} />
        </div>
        <div className="top-controls">
          <Segment label="Frames" value={options.fps} choices={[[60, '60'], [30, '30']]} onPick={(v) => engine.setOption('fps', v)} />
          <Segment label="Graphics" value={gfx} choices={[[3, 'High'], [2, 'Std'], [1, 'Low'], [0, 'Perf']]} onPick={(v) => engine.setOption('gfx', v)} />
          <Segment label="Robot" value={botOn ? 1 : 0} choices={[[1, 'On'], [0, 'Off']]} onPick={(v) => engine.setOption('bot', v)} />
          <button className="plate-button" onClick={() => engine.goClassic()} disabled={!inPlugin} title={inPlugin ? '' : 'Only inside the plugin'}>Classic interface</button>
        </div>
      </header>

      <main className="deck">
        <section className="bay" aria-label="The robot">
          <div className="bay-frame">
            {botOn ? <RobotStage gfx={gfx} /> : (
              <div className="bay-view"><div className="bay-note">
                <strong>Robot off</strong>
                <span>{governor >= 3 ? '3D was too slow on this computer, so it was switched off to keep everything else quick.' : 'Nothing is drawn in 3D while it is off.'}</span>
                {governor >= 3 && <button className="plate-button" onClick={() => engine.setOption('bot', 1)}>Try again</button>}
              </div></div>
            )}
            <i className="post post-tl" /><i className="post post-tr" /><i className="post post-bl" /><i className="post post-br" />
          </div>
          <div className="lcd bay-line" role="status">{diag.line}</div>
          <AskBar />
        </section>

        <section className="rack">
          <EqDisplay />
          <Circuit />
          <div className="controls">
            <div className="group">
              <Switch id="bypass" label="Power" inverted />
              <Switch id="eqEnabled" label="EQ" />
              <Switch id="compEnabled" label="Comp" />
              <Switch id="satOn" label="Sat" />
            </div>
            <div className="group knobs">
              <Knob id="compThreshold" label="Threshold" />
              <Knob id="compRatio" label="Ratio" />
              <Knob id="satDrive" label="Drive" />
              <Knob id="outputGain" label="Output" />
            </div>
            <Meters />
          </div>
        </section>
      </main>

      <footer className="strip">
        <button className="engraved" onClick={() => setShowDiag((v) => !v)} aria-expanded={showDiag}>
          {hello ? `MU ${hello.version}${hello.build ? ' build ' + hello.build : ''}` : 'MU'} · diagnostics
        </button>
        <span className="engraved-note">{engine.backend.kind === 'mock' ? 'Browser preview: the engine is simulated' : 'Experimental interface. The classic one is one click away.'}</span>
        <UpdatePlate update={state?.update} />
        <Segment label="Size" value={size} choices={[[0, 'S'], [1, 'M'], [2, 'L']]} onPick={(v) => engine.setSize(v)} inline />
      </footer>

      {/* always in the page so the build-machine check can read it; shown on request */}
      <aside className="diag" hidden={!showDiag} data-webgl={diag.webgl} data-fps={diag.fps} data-engine-hz={diag.engineHz} data-governor={governor}>
        <h2>Diagnostics</h2>
        <dl>
          <dt>3D</dt><dd>{diag.webgl}{diag.renderer ? `: ${diag.renderer}` : ''}; graphics: {['performance', 'low', 'standard', 'high'][gfx]}{governor === 1 ? ' (stepped down: it was too slow)' : governor === 2 ? ' (stepped down to performance mode: it was too slow)' : governor >= 3 ? ' (switched off: it was too slow)' : ''}</dd>
          <dt>Drawing</dt><dd>{diag.fps} frames a second (aiming for {diag.target}), {diag.frameMs} ms a frame, slowest {diag.worstMs} ms</dd>
          <dt>Scene</dt><dd>{diag.triangles} triangles in {diag.calls} draw calls; {diag.joints} joints, {diag.clips} clips</dd>
          <dt>Engine</dt><dd>{diag.engineHz} messages a second from the audio engine ({engine.backend.kind})</dd>
          <dt>Window</dt><dd>{paused ? 'hidden: drawing is stopped' : 'showing'}{engine.openedMs ? `; ready ${(engine.openedMs / 1000).toFixed(2)} s after it was opened` : ''}</dd>
          <dt>This window</dt><dd>{engine.frame.lead ? 'the one in use: full frame rate' : 'another MU window is in use: drawing slowly'}; host program in front: {engine.frame.fg ? 'yes' : 'no'}</dd>
          <dt>Updates</dt><dd>{state?.update.message || (state?.update.phase === 2 ? 'This is the newest test build.' : 'Not checked yet.')} <button className="link-button" onClick={() => engine.update('check')}>Check now</button></dd>
          {engine.lastError && (<><dt>Last refusal</dt><dd>{engine.lastError}</dd></>)}
        </dl>
      </aside>
    </div>
  )
}

// The preview updates itself: when a newer test build exists this appears, and one press fetches and installs it.
function UpdatePlate({ update }: { update: { phase: number; build: number; message: string; notes: string; percent: number } | undefined }) {
  if (!update || update.phase < 3) return null
  if (update.phase === 3) return <button className="plate-button update-plate" title={update.notes} onClick={() => engine.update('install')}><i className="update-lamp" />Update to build {update.build}</button>
  if (update.phase === 4 || update.phase === 5) return <span className="lcd lcd-small update-note">Updating{update.percent > 0 ? ` ${update.percent}%` : ''}</span>
  return <span className="lcd update-note" role="status">{update.message}</span>
}

function Segment({ label, value, choices, onPick, inline = false }: { label: string; value: number; choices: [number, string][]; onPick: (v: number) => void; inline?: boolean }) {
  return (
    <div className={inline ? 'segment segment-inline' : 'segment'} role="group" aria-label={label}>
      <span className="legend">{label}</span>
      <div className="segment-keys">
        {choices.map(([v, text]) => <button key={v} aria-pressed={value === v} onClick={() => onPick(v)}>{text}</button>)}
      </div>
    </div>
  )
}
