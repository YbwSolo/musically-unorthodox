import { HelpCard } from './hw/Help'
import { useEffect, useRef, useState } from 'react'
import { engine, useGovernor, useHello, useOptions, usePage, usePaused, useSlowState } from './bridge/engine'
import type { PageId } from './bridge/protocol'
import { Talk } from './assistant/Talk'
import { Meters } from './hw/Meters'
import { useTicker } from './hw/ticker'
import { LearnPage } from './learn/LearnPage'
import { DynamicsPage } from './pages/DynamicsPage'
import { EqPage } from './pages/EqPage'
import { ModulesPage } from './pages/ModulesPage'
import { OverviewPage } from './pages/OverviewPage'
import { PresetsPage } from './pages/PresetsPage'
import { Segment, SetupPage } from './pages/SetupPage'
import { FX, MASTER, TONE, TUNE } from './pages/spec'
import { getDiag, setDiag, useDiag } from './robot/diag'
import { RobotStage } from './robot/RobotStage'

// the pages, in the order of the keys: the chain from left to right, then the three that are not part of it
const PAGES: [PageId, string][] = [['overview', 'Overview'], ['eq', 'EQ'], ['dynamics', 'Dynamics'], ['tone', 'Tone'], ['tune', 'Tune'], ['fx', 'FX'], ['master', 'Master'], ['presets', 'Presets'], ['learn', 'Learn'], ['setup', 'Setup']]
const FIRST_OTHER = 7

export function App() {
  const hello = useHello()
  const options = useOptions()
  const state = useSlowState()
  const paused = usePaused()
  const governor = useGovernor()
  const page = usePage()
  const botOn = !!options.bot && governor < 3
  const gfx = engine.gfx()
  const report = useRef({ at: performance.now(), frames: 0 })
  const diag = useDiag()
  const [showDiag, setShowDiag] = useState(false)
  const [talkOpen, setTalkOpen] = useState(false)
  const tempo = useRef<HTMLSpanElement>(null)

  useEffect(() => { if (!botOn) setDiag({ webgl: 'off', line: governor >= 3 ? '3D was too slow on this computer, so the robot was switched off.' : 'The robot is switched off.', fps: 0, frameMs: 0, worstMs: 0, calls: 0, triangles: 0 }) }, [botOn, governor])
  // no context menu, no text selection by dragging: this is an instrument panel, not a web page
  useEffect(() => {
    const stop = (e: Event) => e.preventDefault()
    window.addEventListener('contextmenu', stop)
    return () => window.removeEventListener('contextmenu', stop)
  }, [])
  useEffect(() => { engine.want(['bypass']) }, [])

  useTicker(() => {
    if (!tempo.current) return
    const f = engine.frame
    const fresh = performance.now() - engine.frameAt < 600
    tempo.current.textContent = !fresh ? 'No audio engine' : `${f.bpmKnown ? f.bpm.toFixed(1) + ' BPM' : 'Tempo unknown'}  ${f.play ? 'Playing' : 'Stopped'}`
    // every two seconds: what the page measured, for the diagnostics panel and for the plugin (robot on or off)
    const now = performance.now(), r = report.current
    if (now - r.at >= 2000) {
      setDiag({ engineHz: Math.round((engine.frames - r.frames) / ((now - r.at) / 1000)) })
      engine.reportStats({ ...getDiag(), dpr: window.devicePixelRatio, governor: engine.governor, lead: f.lead, fg: f.fg, lastFrameT: f.t, framesSeen: engine.frames, page: engine.page })
      report.current = { at: now, frames: engine.frames }
    }
  }, 8)

  const bypassed = !!state?.bypass
  return (
    <div className="unit" data-ready={hello ? 'yes' : 'no'} data-paused={paused || undefined} data-page={page}>
      <div className="trim" />
      {['tl', 'tr', 'bl', 'br'].map((c) => <i key={c} className={`screw screw-${c}`} />)}

      <header className="top">
        <div className="brand">
          <img src="./img/mu_logo.png" alt="Musically Unorthodox" draggable={false} />
          <span className="model">2.0{hello?.preview ? ' preview' : ''}</span>
        </div>
        <div className="lcd status" aria-live="off">
          <span className="status-main">{state ? `${state.track || 'This track'}  ·  ${state.roleName}` : 'Connecting to the audio engine'}</span>
          <span className="status-sub">{state?.preset ? `Preset: ${state.preset}${state.edited ? ' (changed since)' : ''}` : state ? `${state.instances} ${state.instances === 1 ? 'instance' : 'instances'} in this session` : ''}</span>
          <span className="status-tempo" ref={tempo} />
        </div>
        <div className="top-controls">
          <button className="plate-button ab-key" data-help={'A/B compare\nTwo full sets of settings. Press to flip between them and hear which is better. The first press copies what you have to the other side, so change something and flip back to compare. Trust the one that sounds better, not the one that looks better.'} onClick={() => engine.switchAB()} aria-label={`Settings ${state?.ab === 1 ? 'B' : 'A'} in use: switch to ${state?.ab === 1 ? 'A' : 'B'}`}><b data-on={state?.ab !== 1 || undefined}>A</b><b data-on={state?.ab === 1 || undefined}>B</b></button>
          <button className="plate-button" disabled={!state?.canUndo} onClick={() => void engine.undo()}>Undo</button>
          <button className="plate-button" disabled={!state?.canRedo} onClick={() => void engine.redo()}>Redo</button>
          <button className="power power-main" aria-pressed={!bypassed} aria-label={bypassed ? 'Bypassed: switch the processing on' : 'Processing on: bypass it'} onClick={() => engine.tap('bypass', bypassed ? 0 : 1)}>
            <i className="power-lamp" /><span className="legend">{bypassed ? 'Bypassed' : 'On'}</span>
          </button>
        </div>
      </header>

      <nav className="nav" aria-label="Pages">
        {PAGES.map(([id, name], i) => (
          <button key={id} className={i === FIRST_OTHER ? 'nav-key nav-gap' : 'nav-key'} aria-current={page === id ? 'page' : undefined} onClick={() => engine.view(id)}>
            <i className="nav-lamp" /><span>{name}</span>
          </button>
        ))}
      </nav>

      <main className="deck">
        <section className="bay" aria-label="MU-01" data-talk={talkOpen ? 'open' : undefined}>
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
          <HelpCard />
          <div className="lcd bay-line" role="status">{diag.line}</div>
          <Talk open={talkOpen} onOpen={setTalkOpen} />
        </section>

        <section className="stage" key={page}>
          {page === 'overview' && <OverviewPage />}
          {page === 'eq' && <EqPage />}
          {page === 'dynamics' && <DynamicsPage />}
          {page === 'tone' && <ModulesPage page="tone" tools={TONE} />}
          {page === 'tune' && <ModulesPage page="tune" tools={TUNE} />}
          {page === 'fx' && <ModulesPage page="fx" tools={FX} />}
          {page === 'master' && <ModulesPage page="master" tools={MASTER} />}
          {page === 'presets' && <PresetsPage />}
          {page === 'learn' && <LearnPage />}
          {page === 'setup' && <SetupPage />}
        </section>

        <Meters />
      </main>

      <footer className="strip">
        <button className="engraved" onClick={() => setShowDiag((v) => !v)} aria-expanded={showDiag}>
          {hello ? `MU ${hello.version}${hello.build ? ' build ' + hello.build : ''}` : 'MU'} · diagnostics
        </button>
        <span className="engraved-note">{engine.backend.kind === 'mock' ? 'Browser preview: the engine is simulated' : hello?.preview ? 'Test build. The classic interface is on the Setup page.' : 'The classic interface is on the Setup page.'}</span>
        <UpdatePlate update={state?.update} />
        <Segment label="Robot" value={botOn ? 1 : 0} choices={[[1, 'On'], [0, 'Off']]} onPick={(v) => engine.setOption('bot', v)} inline />
      </footer>

      {/* always in the page so the build-machine check can read it; shown on request */}
      <aside className="diag" hidden={!showDiag} data-webgl={diag.webgl} data-fps={diag.fps} data-engine-hz={diag.engineHz} data-governor={governor}>
        <h2>Diagnostics</h2>
        <dl>
          <dt>3D</dt><dd>{diag.webgl}{diag.renderer ? `: ${diag.renderer}` : ''}; graphics: {['performance', 'low', 'standard', 'high'][gfx]}{governor === 1 ? ' (stepped down: it was too slow)' : governor === 2 ? ' (stepped down to performance mode: it was too slow)' : governor >= 3 ? ' (switched off: it was too slow)' : ''}</dd>
          <dt>Drawing</dt><dd>{diag.fps} frames a second (aiming for {diag.target}), {diag.frameMs} ms a frame, slowest {diag.worstMs} ms</dd>
          <dt>Scene</dt><dd>{diag.triangles} triangles in {diag.calls} draw calls; {diag.joints} joints, {diag.clips} clips</dd>
          <dt>Engine</dt><dd>{diag.engineHz} messages a second from the audio engine ({engine.backend.kind}); sound engine {state?.engine ?? '?'} of {state?.engineNewest ?? '?'}</dd>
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
