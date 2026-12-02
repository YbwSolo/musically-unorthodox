import { useEffect, useRef, useState } from 'react'
import { engine, useTalk } from '../bridge/engine'

const STARTERS = ['Mix this vocal for me', 'Analyse my vocal', 'Make it brighter', 'More presence', 'Warmer', 'Less reverb', 'Give me a drill vocal', 'Make it sound like a telephone', 'Create a stutter on the first word']
// what is one press away under the conversation: the usual next thing to say
const AFTER_OFFER = ['More', 'Too much', 'Brighter', 'Warmer', 'More presence', 'Less reverb']
const ANY_TIME = ['Mix this vocal for me', 'Analyse my vocal', 'Brighter', 'Warmer', 'More presence', 'Louder', 'Undo']

// Talking to MU-01. One line is always there under his window; it opens into the whole conversation.
// What is typed goes to the plugin, where it is read (by the plugin itself, or by the language model on this
// computer when that is installed) and turned into steps the command system checks. A change he makes is put
// in so it can be heard and stays an offer until it is kept. Nothing typed here can reach a control any other way.
export function Talk({ open, onOpen }: { open: boolean; onOpen: (open: boolean) => void }) {
  const talk = useTalk()
  const [text, setText] = useState('')
  const log = useRef<HTMLDivElement>(null)
  useEffect(() => { engine.assistant('status') }, [])
  useEffect(() => { if (log.current) log.current.scrollTop = log.current.scrollHeight }, [talk?.version, talk?.busy, open])

  const send = (said: string) => {
    const t = said.trim()
    if (!t || talk?.busy === 'thinking') return
    engine.say(t)
    setText('')
    onOpen(true)
  }
  const turns = talk?.turns ?? []
  const last = [...turns].reverse().find((t) => !t.you)

  return (
    <div className="talk" data-open={open || undefined}>
      {open && (
        <div className="talk-log" ref={log} role="log" aria-label="Conversation with MU-01">
          {turns.length === 0 && (
            <div className="talk-empty">
              <p>Ask MU-01 about this track, or tell him what to change. He puts changes in so you can hear them; nothing stays unless you keep it.</p>
              <div className="talk-starters">{STARTERS.map((s) => <button key={s} className="chip" onClick={() => send(s)}>{s}</button>)}</div>
            </div>
          )}
          {turns.map((t, i) => (
            <div key={i} className={t.you ? 'turn turn-you' : 'turn turn-mu'}>
              <p>{t.text}</p>
              {t.lines && t.lines.length > 0 && <ul>{t.lines.map((l, k) => <li key={k}>{l}</li>)}</ul>}
              {talk && t.state === 1 && t.token === talk.offer && (
                <div className="ask-keys">
                  <button className="plate-button ask-keep" onClick={() => engine.assistant('keep')}>Keep</button>
                  <button className="plate-button" onClick={() => engine.assistant('putBack')}>Put back</button>
                  <button className="plate-button" aria-pressed={!talk.hearing} onClick={() => engine.compare(!talk.hearing)}>{talk.hearing ? 'Hear it without' : 'Hear it with'}</button>
                </div>
              )}
              {t.state === 2 && <span className="turn-mark">Kept</span>}
              {t.state === 3 && <span className="turn-mark">Put back</span>}
              {t.state === 4 && <span className="turn-mark">Carried into the change below</span>}
            </div>
          ))}
          {talk?.busy === 'listening' && <div className="turn turn-mu turn-busy"><p>Listening</p><i className="listen-bar" style={{ ['--n' as string]: talk.listened }} /></div>}
          {talk?.busy === 'thinking' && <div className="turn turn-mu turn-busy"><p>Thinking it over</p></div>}
        </div>
      )}
      {open && turns.length > 0 && !talk?.busy && (
        <div className="ask-chips" aria-label="Quick asks">
          {(talk?.offer ? AFTER_OFFER : ANY_TIME).map((s, i) => <button key={s} className={i === 0 ? 'chip chip-strong' : 'chip'} onClick={() => send(s)}>{s}</button>)}
        </div>
      )}
      {!open && last && <button className="lcd talk-last" onClick={() => onOpen(true)} title="Open the conversation">{last.text}</button>}
      <form className="ask-line" onSubmit={(e) => { e.preventDefault(); send(text) }}>
        <input className="ask-input" value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask MU-01, or tell him what to change" aria-label="Talk to MU-01" spellCheck={false} />
        <button className="plate-button" type="submit" disabled={!text.trim() || talk?.busy === 'thinking'}>Send</button>
        <button className="plate-button talk-toggle" type="button" aria-expanded={open} aria-label={open ? 'Close the conversation' : 'Open the conversation'} onClick={() => onOpen(!open)}>{open ? '▾' : '▴'}</button>
      </form>
      {open && (
        <div className="talk-foot">
          <span>{talk?.model ? `Reading with ${talk.model}, on this computer` : 'Plain reading. His language model is on the Setup page.'}</span>
          {turns.length > 0 && <button className="link-button" onClick={() => engine.assistant('clear')}>Start again</button>}
        </div>
      )}
    </div>
  )
}
