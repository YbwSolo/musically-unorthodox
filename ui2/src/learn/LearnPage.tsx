import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { CourseReader } from './CourseReader'
import { engine, useCourses, usePractice } from '../bridge/engine'
import type { BoothSettings } from '../bridge/protocol'
import { FreeKnob } from '../hw/Knob'
import { useTicker } from '../hw/ticker'
import { CompDemo, EqDemo, RoomDemo } from './demos'
import { LESSONS, RINGS, type Lesson } from './lessons'

const BASE: BoothSettings = { tool: 0, bypass: false, threshold: 0, ratio: 4, attack: 5, release: 120, makeup: 0, eqType: 2, eqFreq: 1000, eqGain: 0, eqQ: 1, eqSolo: false, rvType: 0, rvDecay: 1.2, rvMix: 0.3, rvPre: 0, rvSize: 1 }
const SPACES = ['Room', 'Plate', 'Hall', 'Chamber', 'Cathedral', 'Ambient', 'Vintage', 'Shimmer', 'Gated']
const hz = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 1 : 2)} kHz` : `${Math.round(v)} Hz`)
const ms = (v: number) => (v < 10 ? `${v.toFixed(1)} ms` : `${Math.round(v)} ms`)

// The classroom. A lesson is a picture you can put your hands on, a sound to hear it on, and MU-01 walking
// through it one step at a time. It all happens in the practice booth: nothing here can change the mix.
export function LearnPage() {
  const [lessonAt, setLessonAt] = useState(0)
  // the course library: which of the classic courses is open, or none while a practice lesson is
  const [library, setLibrary] = useState<number | null>(null)
  const courses = useCourses()
  useEffect(() => { engine.wantCourses() }, [])
  const [stepAt, setStepAt] = useState(0)
  const [s, setS] = useState<BoothSettings>(BASE)
  const [source, setSource] = useState('')
  const [ring, setRing] = useState(RINGS[2])
  const practice = usePractice()
  const lesson: Lesson = LESSONS[lessonAt]
  const step = lesson.steps[Math.min(stepAt, lesson.steps.length - 1)]
  const sendTimer = useRef(0)
  const latest = useRef(s)
  const capturing = useRef<HTMLSpanElement>(null)
  const playKey = useRef<HTMLButtonElement>(null)

  // the booth opens with the page and closes with it: its memory is given back and its sound stops
  useEffect(() => { engine.booth({ action: 'open' }); return () => { engine.booth({ action: 'close' }); engine.lessonContext('') } }, [])

  // a lesson starts from its own settings and its own example; the EQ lesson hides its ring somewhere new each time
  useEffect(() => {
    const hidden = RINGS[Math.floor(Math.random() * RINGS.length)]
    const next = { ...BASE, tool: lesson.tool, ...lesson.start }
    setRing(hidden); setStepAt(0); setS(next); latest.current = next; setSource(lesson.example)
    engine.booth({ action: 'example', name: lesson.example, ring: hidden })
    engine.boothSet(next)
  }, [lessonAt])

  useEffect(() => { engine.lessonContext(`The ${lesson.title} lesson in Learn, step ${stepAt + 1} of ${lesson.steps.length}: "${step.title}". MU-01 has just told the student: ${step.say}`) }, [lessonAt, stepAt])

  const change = (c: Partial<BoothSettings>) => {
    const next = { ...latest.current, ...c }
    latest.current = next; setS(next)
    // the knob moves at once; the booth is told a few times a second, and answers with a new picture
    if (!sendTimer.current) sendTimer.current = window.setTimeout(() => { sendTimer.current = 0; engine.boothSet(latest.current) }, lesson.tool === 3 ? 140 : 50)
  }
  const pick = (name: string) => { setSource(name); engine.booth({ action: 'example', name, ring }); engine.boothSet(latest.current) }
  const useMine = () => { setSource('yours'); engine.booth({ action: 'capture' }) }

  // while the booth is recording the track, show how far it has got; when it is full, fetch its picture
  const wasCapturing = useRef(false)
  useTicker(() => {
    const p = engine.practice
    const busy = !!p && source === 'yours' && !p.captured && p.capture < 1
    if (capturing.current) capturing.current.textContent = busy ? `Recording your track: ${Math.round((p?.capture ?? 0) * 100)}%. Keep it playing.` : ''
    if (wasCapturing.current && p?.captured) { wasCapturing.current = false; engine.boothSet(latest.current) }
    if (busy) wasCapturing.current = true
    if (playKey.current) playKey.current.setAttribute('aria-pressed', String(!!p?.playing))
  }, 10)

  const picture = practice?.picture
  const goal = step.goal
  const met = !!goal && !!picture && goal.check(s, picture, ring)
  const quiet = source === 'yours' && practice?.captured && (practice.peakDb ?? -120) < -50
  const outline = useMemo(() => LESSONS.map((l, i) => ({ title: l.title, course: l.course, first: i === 0 || LESSONS[i - 1].course !== l.course })), [])

  return (
    <div className="page page-learn">
      <nav className="rail" aria-label="Lessons">
        {outline.map((l, i) => (
          <Fragment key={l.title}>
            {l.first && <span className="rail-course">{l.course}</span>}
            <button className="rail-key" aria-pressed={library === null && i === lessonAt} onClick={() => { setLibrary(null); setLessonAt(i) }}><span>{l.title}</span></button>
          </Fragment>
        ))}
        {courses && courses.length > 0 && <span className="rail-course">Course library</span>}
        {courses?.map((c, i) => <button key={c.name} className="rail-key" aria-pressed={library === i} onClick={() => { setLibrary(i); engine.booth({ action: 'play', on: false }) }}><span>{c.name}</span></button>)}
        <p className="rail-note">The first two courses are practice lessons: you turn the controls on a sound that is not your mix. The course library is every lesson of the classic Learn tab, to read.</p>
      </nav>

      {library !== null && courses?.[library] && <CourseReader track={courses[library]} />}
      <div className="lesson" hidden={library !== null}>
        <div className="display lesson-display">
          {lesson.tool === 1 && <CompDemo s={s} picture={picture} onChange={change} />}
          {lesson.tool === 2 && <EqDemo s={s} picture={picture} onChange={change} />}
          {lesson.tool === 3 && <RoomDemo s={s} picture={picture} />}
          <div className="display-caption"><span className="display-title">{lesson.title}</span><span className="display-read" ref={capturing} /></div>
        </div>

        <div className="lesson-desk">
          <div className="lesson-transport">
            <button ref={playKey} className="plate-button play-key" aria-pressed="false" onClick={() => engine.booth({ action: 'play', on: !engine.practice?.playing })}>Play / Stop</button>
            <div className="segment-keys">
              <button aria-pressed={s.bypass} onClick={() => change({ bypass: true })}>Before</button>
              <button aria-pressed={!s.bypass} onClick={() => change({ bypass: false })}>After</button>
            </div>
            <div className="segment-keys">
              {lesson.examples.map(([name, label]) => <button key={name} aria-pressed={source === name} onClick={() => pick(name)}>{label}</button>)}
              <button aria-pressed={source === 'yours'} onClick={useMine}>Use my track</button>
            </div>
          </div>
          <div className="module-controls lesson-knobs">
            {lesson.tool === 1 && <>
              <FreeKnob label="Threshold" value={s.threshold} min={-54} max={0} def={0} format={(v) => `${v.toFixed(1)} dB`} onChange={(v) => change({ threshold: v })} />
              <FreeKnob label="Ratio" value={s.ratio} min={1} max={20} curve={2} def={4} format={(v) => `${v.toFixed(1)}:1`} onChange={(v) => change({ ratio: v })} />
              <FreeKnob label="Attack" value={s.attack} min={0.1} max={200} curve={3} def={5} format={ms} onChange={(v) => change({ attack: v })} />
              <FreeKnob label="Release" value={s.release} min={10} max={1500} curve={3} def={120} format={ms} onChange={(v) => change({ release: v })} />
              <FreeKnob label="Make-up" value={s.makeup} min={0} max={24} def={0} format={(v) => `${v.toFixed(1)} dB`} onChange={(v) => change({ makeup: v })} />
            </>}
            {lesson.tool === 2 && <>
              <FreeKnob label="Frequency" value={s.eqFreq} min={20} max={20000} curve={4} def={1000} format={hz} onChange={(v) => change({ eqFreq: v })} />
              <FreeKnob label="Gain" value={s.eqGain} min={-18} max={18} def={0} format={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)} dB`} onChange={(v) => change({ eqGain: v })} />
              <FreeKnob label="Width" value={s.eqQ} min={0.3} max={12} curve={2} def={1} format={(v) => `Q ${v.toFixed(2)}`} onChange={(v) => change({ eqQ: v })} />
              <button className="switch" aria-pressed={s.eqSolo} onClick={() => change({ eqSolo: !s.eqSolo })}><span className="switch-lamp" data-lit={s.eqSolo || undefined} /><span className="legend">Hear only the band</span></button>
            </>}
            {lesson.tool === 3 && <>
              <div className="choice choice-step"><span className="legend">Space</span>
                <div className="stepper">
                  <button aria-label="Previous space" onClick={() => change({ rvType: (s.rvType + SPACES.length - 1) % SPACES.length })}>‹</button>
                  <span className="lcd lcd-small stepper-read">{SPACES[s.rvType]}</span>
                  <button aria-label="Next space" onClick={() => change({ rvType: (s.rvType + 1) % SPACES.length })}>›</button>
                </div>
              </div>
              <FreeKnob label="Amount" value={s.rvMix} min={0} max={1} def={0.3} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => change({ rvMix: v })} />
              <FreeKnob label="Decay" value={s.rvDecay} min={0.2} max={6} curve={2} def={1.2} format={(v) => `${v.toFixed(2)} s`} onChange={(v) => change({ rvDecay: v })} />
              <FreeKnob label="Pre-delay" value={s.rvPre} min={0} max={200} curve={2} def={0} format={ms} onChange={(v) => change({ rvPre: v })} />
              <FreeKnob label="Size" value={s.rvSize} min={0.3} max={2} def={1} format={(v) => `${v.toFixed(2)}×`} onChange={(v) => change({ rvSize: v })} />
            </>}
          </div>
        </div>
      </div>

      <aside className="teacher" hidden={library !== null}>
        <span className="legend">MU-01 · step {stepAt + 1} of {lesson.steps.length}</span>
        <h2>{step.title}</h2>
        <p className="teacher-say">{step.say}</p>
        {goal && <p className="teacher-goal" data-met={met || undefined} role="status">{met && picture ? goal.done(s, picture) : 'Not there yet. Keep going: the picture updates as you turn.'}</p>}
        {quiet && <p className="teacher-goal" role="status">That recording is silent. Start your song playing, then press Use my track again.</p>}
        {lesson.tool === 1 && picture && <dl className="teacher-facts">
          <dt>Turned down, at most</dt><dd>{picture.maxReduction.toFixed(1)} dB</dd>
          <dt>Loudest hits above the rest</dt><dd>{picture.spreadBefore.toFixed(0)} dB before, {s.bypass ? picture.spreadBefore.toFixed(0) : picture.spreadAfter.toFixed(0)} dB after</dd>
          <dt>Loudness</dt><dd>{picture.loudBefore.toFixed(1)} dB before, {picture.loudAfter.toFixed(1)} dB after</dd>
        </dl>}
        <div className="ask-keys teacher-keys">
          <button className="plate-button" disabled={stepAt === 0} onClick={() => setStepAt(stepAt - 1)}>Back</button>
          <button className={met || !goal ? 'plate-button ask-keep' : 'plate-button'} disabled={stepAt >= lesson.steps.length - 1} onClick={() => { const next = lesson.steps[stepAt + 1]; if (next?.set) change(next.set); setStepAt(stepAt + 1) }}>{goal && !met ? 'Skip' : 'Next'}</button>
        </div>
        <p className="page-foot">Stuck, or curious? Ask MU-01 on the left: he knows which step you are on.</p>
      </aside>
    </div>
  )
}
