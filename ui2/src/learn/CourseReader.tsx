import { useEffect, useMemo, useState } from 'react'
import { engine } from '../bridge/engine'
import type { CourseTrack, PageId } from '../bridge/protocol'

// One course from the library: its lessons down the side, grouped by chapter, and the chosen lesson read a step at
// a time. The words are the classic Learn tab's own, sent by the engine. Which lessons have been finished is
// remembered on this computer.
const PAGE_OF: (PageId | null)[] = ['overview', 'eq', 'dynamics', 'tone', 'tune', 'fx', 'master']
const DONE_KEY = 'mu.learn.done'
const readDone = (): Set<string> => { try { return new Set(JSON.parse(window.localStorage.getItem(DONE_KEY) ?? '[]')) } catch { return new Set() } }
const LEVEL = ['', 'Once the basics are known', 'Advanced']

export function CourseReader({ track }: { track: CourseTrack }) {
  const [at, setAt] = useState(0)
  const [stepAt, setStepAt] = useState(0)
  const [done, setDone] = useState(readDone)
  useEffect(() => { setAt(0); setStepAt(0) }, [track.name])
  const lesson = track.lessons[Math.min(at, track.lessons.length - 1)]
  const chapters = useMemo(() => track.lessons.map((l, i) => ({ l, i, first: i === 0 || track.lessons[i - 1].chapter !== l.chapter })), [track])
  if (!lesson) return <p className="module-about">This course has no lessons yet.</p>
  const step = lesson.steps[Math.min(stepAt, lesson.steps.length - 1)]
  const last = stepAt >= lesson.steps.length - 1
  const finish = () => {
    const next = new Set(done); next.add(lesson.id); setDone(next)
    try { window.localStorage.setItem(DONE_KEY, JSON.stringify([...next])) } catch { /* remembered for this visit only */ }
    if (at < track.lessons.length - 1) { setAt(at + 1); setStepAt(0) }
  }
  const page = lesson.tab >= 0 ? PAGE_OF[lesson.tab] : null
  return (
    <div className="reader">
      <nav className="reader-list" aria-label={`${track.name}: lessons`}>
        <p className="reader-about">{track.about} {done.size > 0 && `${track.lessons.filter((l) => done.has(l.id)).length} of ${track.lessons.length} finished.`}</p>
        {chapters.map(({ l, i, first }) => (
          <div key={l.id}>
            {first && <span className="rail-course">{l.chapter}</span>}
            <button className="reader-key" aria-pressed={i === at} data-done={done.has(l.id) || undefined} onClick={() => { setAt(i); setStepAt(0) }}>{l.title}</button>
          </div>
        ))}
      </nav>
      <article className="reader-page">
        <header>
          <span className="legend">{lesson.chapter}{lesson.level > 0 ? ` · ${LEVEL[lesson.level]}` : ''}</span>
          <h2>{lesson.title}</h2>
        </header>
        <div className="reader-step">
          <h3>{step.title}</h3>
          {step.text.split('\n').filter((p) => p.trim()).map((p, i) => <p key={i}>{p}</p>)}
        </div>
        <footer className="reader-keys">
          <button className="plate-button" disabled={stepAt === 0} onClick={() => setStepAt(stepAt - 1)}>Back</button>
          <span className="lcd lcd-small">{stepAt + 1} of {lesson.steps.length}</span>
          {last
            ? <button className="plate-button ask-keep" onClick={finish}>{at < track.lessons.length - 1 ? 'Finished: next lesson' : 'Finished'}</button>
            : <button className="plate-button ask-keep" onClick={() => setStepAt(stepAt + 1)}>Next</button>}
          {page && lesson.try && <button className="plate-button" onClick={() => engine.view(page)}>{lesson.try}</button>}
        </footer>
      </article>
    </div>
  )
}
