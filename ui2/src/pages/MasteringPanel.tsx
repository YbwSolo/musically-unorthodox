import { useEffect } from 'react'
import { engine, useMastering, useNote } from '../bridge/engine'
import { Control } from '../hw/Control'
import { ToolScope } from '../hw/Scope'

// The mastering assistant. It listens to the mix, decides (loudness, tone, width, how hard to limit), applies it,
// then measures its own result and reports what it found, what it did and what it left alone. Everything shown
// here is the engine's own text and numbers; the page adds none of its own.
const STAGES = ['', 'Listening to the mix', 'Settling', 'Checking the master', 'Mastered']
const COMPARE = ['Master', 'Master at the mix’s loudness', 'Mix']

export function MasteringPanel() {
  const m = useMastering()
  const note = useNote()
  useEffect(() => { engine.masteringCall('status') }, [])
  const said = note && note.name === 'mastering' && performance.now() - note.at < 30000 ? note.text : ''
  if (!m) return <p className="module-about">Waiting for the engine.</p>

  if (!m.master)
    return (
      <div className="mastering">
        <p className="module-about">Mastering is done by one plugin, placed last on the Stereo Out, where it hears the whole song. This one is on a track.</p>
        <div className="mastering-keys">
          <button className="plate-button ask-keep" onClick={() => engine.masteringCall('beMaster')}>This plugin is on the Stereo Out: make it the master</button>
        </div>
        {said && <p className="module-note" role="status">{said}</p>}
      </div>
    )

  const listening = m.stage === 1, working = m.stage === 2 || m.stage === 3
  const heard = listening ? Math.min(1, m.seconds / m.need) : working ? Math.min(1, m.seconds / m.check) : 0
  const ready = listening && m.seconds >= m.need
  const section = (title: string, lines: string[]) => lines.length > 0 && (
    <div className="report-part"><span className="group-label">{title}</span><ul>{lines.map((l, i) => <li key={i}>{l}</li>)}</ul></div>
  )
  return (
    <div className="mastering">
      <ToolScope scope={{ kind: 'level', target: 'targetLufs' }} on name="Master" />
      <div className="mastering-keys">
        {m.stage === 0 || m.stage === 4
          ? <button className="plate-button ask-keep" onClick={() => engine.masteringCall(m.reference ? 'refFinish' : 'start')}>{m.reference ? 'Finish the reference' : m.stage === 4 ? 'Analyse and master again' : 'Analyse and master'}</button>
          : listening && !m.reference
            ? <button className="plate-button ask-keep" disabled={!ready} onClick={() => engine.masteringCall('finish')}>{ready ? 'Master it now' : `Keep it playing: ${Math.max(0, Math.ceil(m.need - m.seconds))} s more`}</button>
            : listening && m.reference
              ? <button className="plate-button ask-keep" onClick={() => engine.masteringCall('refFinish')}>That is the reference: use it</button>
              : <span className="lcd lcd-small mastering-stage">{STAGES[m.stage]}</span>}
        {(listening || working) && <button className="plate-button" onClick={() => engine.masteringCall('cancel')}>Stop</button>}
        {m.measured && !listening && !working && <button className="plate-button" onClick={() => engine.masteringCall('restyle')} title="Decide again from the same measurements, with the style and intensity as they are set now">Decide again with this style</button>}
        {m.canUndo && !listening && !working && <button className="plate-button" onClick={() => engine.masteringCall('undo')}>Undo the master</button>}
        {(m.stage === 0 || m.stage === 4) && !m.reference && <button className="plate-button" onClick={() => engine.masteringCall('refStart')} title="Play a finished song you like through this plugin; the master leans towards its tone and loudness">{m.referenceName ? `Reference: ${m.referenceName}` : 'Use a reference song'}</button>}
        {(m.stage === 0 || m.stage === 4) && !m.reference && <button className="plate-button" onClick={() => engine.masteringCall('refFile')}>Reference from a file</button>}
        {m.referenceName && !listening && <button className="plate-button" onClick={() => engine.masteringCall('refClear')}>Clear reference</button>}
      </div>
      {(listening || working) && <div className="mastering-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(heard * 100)} aria-label={STAGES[m.stage]}><i style={{ ['--n' as string]: heard }} /><span>{STAGES[m.stage]}: {m.seconds.toFixed(0)} s{listening ? ` of at least ${m.need.toFixed(0)}` : ` of ${m.check.toFixed(0)}`}</span></div>}
      <div className="mastering-row">
        <div className="module-controls"><Control id="mstStyle" size="sm" /><Control id="mstIntensity" size="sm" /><Control id="targetLufs" size="sm" /><Control id="targetTruePeak" size="sm" /></div>
        {m.stage === 4 && (
          <div className="segment mastering-compare">
            <span className="legend">Hear</span>
            <div className="segment-keys" role="group" aria-label="What is heard">
              {COMPARE.map((c, i) => <button key={c} aria-pressed={m.compare === i} onClick={() => engine.masteringCall('compare', i)}>{c}</button>)}
            </div>
          </div>
        )}
      </div>
      {said && <p className="module-note" role="status">{said}</p>}
      {m.stage === 0 && !m.measured && !said && <p className="module-about">Press Analyse and master, then play the song from the start, all the way through if you can. It needs at least {m.need.toFixed(0)} seconds that include the loudest part. Or tell MU-01 "master this song".</p>}
      <div className="report">
        {section('What it heard', m.detected)}
        {section('What it did', m.processing)}
        {section('What it left alone', m.left)}
        {section('Notes', m.notes)}
        {section('Measured on the master', m.report)}
      </div>
    </div>
  )
}
