import { engine, useGovernor, useHello, useOptions, useSize, useSlowState } from '../bridge/engine'
import { Module } from '../hw/Module'

export function Segment({ label, value, choices, onPick, inline = false }: { label: string; value: number; choices: [number, string][]; onPick: (v: number) => void; inline?: boolean }) {
  return (
    <div className={inline ? 'segment segment-inline' : 'segment'} role="group" aria-label={label}>
      <span className="legend">{label}</span>
      <div className="segment-keys">
        {choices.map(([v, text]) => <button key={v} aria-pressed={value === v} onClick={() => onPick(v)}>{text}</button>)}
      </div>
    </div>
  )
}

const TUTOR = ['MU-01’s language model cannot run on this computer.', 'Not installed', 'Downloading', 'Installed', 'The download failed']

// Everything about the unit itself: how it draws, which sound engine this song runs, the language model MU-01
// thinks with, updates, and the way back to the classic interface.
export function SetupPage() {
  const hello = useHello()
  const options = useOptions()
  const state = useSlowState()
  const size = useSize()
  const governor = useGovernor()
  const inPlugin = engine.backend.kind === 'plugin'
  const tutor = state?.tutor
  const eng = state?.engine ?? 0, newest = state?.engineNewest ?? 0
  return (
    <div className="page page-mods">
      <div className="mods mods-setup">
        <Module title="Display">
          <p className="module-about">MU-01 is drawn in 3D. If the window feels slow, lower the graphics or switch him off; nothing about the sound changes.</p>
          <div className="setup-row">
            <Segment label="Robot" value={options.bot && governor < 3 ? 1 : 0} choices={[[1, 'On'], [0, 'Off']]} onPick={(v) => engine.setOption('bot', v)} />
            <Segment label="Graphics" value={engine.gfx()} choices={[[3, 'High'], [2, 'Std'], [1, 'Low'], [0, 'Perf']]} onPick={(v) => engine.setOption('gfx', v)} />
            <Segment label="Frames" value={options.fps} choices={[[60, '60'], [30, '30']]} onPick={(v) => engine.setOption('fps', v)} />
            <Segment label="Window" value={size} choices={[[0, 'Small'], [1, 'Medium'], [2, 'Large']]} onPick={(v) => engine.setSize(v)} />
          </div>
        </Module>

        <Module title="Sound engine">
          <p className="module-about">
            {eng === 0 ? 'Waiting for the plugin.' : eng >= newest
              ? `This track runs engine ${eng}, the newest. A song saved with an older build keeps the engine it was made with, so it sounds as it did.`
              : `This track was saved with engine ${eng} and still runs it, so it sounds exactly as it did. ${eng < 2 ? 'Engine 2 gave the EQ truer shapes near the top of the range and cleaner saturation. ' : ''}${eng < 3 ? 'Engine 3 fixed the gate lifting sound that sits just under its threshold. ' : ''}Engine 4 gave the tube saturation a smooth curve, so it no longer colours quiet sounds as much as loud ones, and taught the de-esser to tell an ess from a bright sung note. Switching changes the sound slightly, and can be switched back.`}
          </p>
          <div className="setup-row">
            <Segment label="This track" value={eng} choices={Array.from({ length: Math.max(1, newest) }, (_, i) => [i + 1, i + 1 === newest ? `Engine ${i + 1} (newest)` : `Engine ${i + 1}`] as [number, string])} onPick={(v) => engine.setEngine(v)} />
          </div>
        </Module>

        <Module title="MU-01’s language model">
          <p className="module-about">
            Without it MU-01 understands the usual ways of asking for a change and can analyse your track. With it he can follow freer wording and answer questions. It runs on this computer: nothing you type or play leaves it, and it costs nothing.
          </p>
          <div className="lcd setup-lcd" role="status">
            {!tutor ? 'Waiting for the plugin.' : tutor.setup === 3 ? `Ready: ${tutor.model}` : tutor.setup === 2 ? `Downloading ${tutor.progress}%  ${tutor.message}` : state?.tutorReady ? `Ready: ${tutor.model}` : `${TUTOR[tutor.setup] ?? ''}${tutor.message ? ': ' + tutor.message : ''}`}
          </div>
          <div className="setup-row">
            {tutor && tutor.setup !== 3 && tutor.setup !== 2 && tutor.setup !== 0 && <button className="plate-button" onClick={() => engine.tutor('install')}>Download and install{tutor.offer ? ` ${tutor.offer}` : ''}{tutor.offerMb ? ` (${(tutor.offerMb / 1000).toFixed(1)} GB)` : ''}</button>}
            {tutor && tutor.setup === 2 && <button className="plate-button" onClick={() => engine.tutor('cancel')}>Cancel the download</button>}
            {tutor && tutor.setup === 3 && tutor.builtIn && <button className="plate-button" onClick={() => engine.tutor('remove')}>Remove it</button>}
            <button className="plate-button" onClick={() => engine.tutor('refresh')}>Look again</button>
          </div>
        </Module>

        <Module title="This build">
          <p className="module-about">{hello ? `Musically Unorthodox ${hello.version}${hello.build ? `, build ${hello.build}` : ''}${hello.preview ? ' (test build)' : ''}.` : ''} {state?.update.message || (state?.update.phase === 2 ? 'This is the newest test build.' : '')}</p>
          <div className="setup-row">
            <button className="plate-button" onClick={() => engine.update('check')}>Check for a newer build</button>
            <button className="plate-button" onClick={() => engine.goClassic()} disabled={!inPlugin} title={inPlugin ? '' : 'Only inside the plugin'}>Classic interface</button>
          </div>
          <p className="module-about">Every feature that has not been moved into this interface yet is still in the classic one, with the same settings: nothing is lost by switching back and forth.</p>
        </Module>
      </div>
    </div>
  )
}
