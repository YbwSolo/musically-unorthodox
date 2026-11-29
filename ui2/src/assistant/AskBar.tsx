import { useEffect, useRef, useState } from 'react'
import { engine } from '../bridge/engine'
import type { CommandAnswer } from '../bridge/protocol'
import { understand, type Catalogue } from './intents'

// Asking MU-01 to change something. Whatever is typed becomes a request to the plugin's command system, which
// checks it and answers with exactly what would change. Nothing changes until "Keep" (or "Hear it", which can
// be taken back). Everything kept this way can be undone.
export function AskBar() {
  const [text, setText] = useState('')
  const [reply, setReply] = useState('')
  const [plan, setPlan] = useState<CommandAnswer | null>(null)
  const [hearing, setHearing] = useState(false)
  const [history, setHistory] = useState(engine.history)
  const catalogue = useRef<Catalogue | null>(null)
  useEffect(() => engine.subscribe('history', () => setHistory({ ...engine.history })), [])

  const drop = async () => { if (plan?.token) await engine.discard(plan.token); setPlan(null); setHearing(false) }

  const ask = async () => {
    const said = text.trim()
    if (!said) return
    await drop()
    // the catalogue is read fresh each time: it carries where every setting is now, which "more" and "less" need
    const list = await engine.commandList()
    catalogue.current = list.commands ?? null
    if (!catalogue.current) { setReply(list.error ?? 'I cannot reach the plugin’s settings right now.'); return }
    const intent = understand(said, catalogue.current)
    if (intent.kind === 'unknown') { setReply(intent.say); return }
    if (intent.kind === 'undo' || intent.kind === 'redo') {
      const a = intent.kind === 'undo' ? await engine.undo() : await engine.redo()
      setReply(a.did ? `${intent.kind === 'undo' ? 'Put back' : 'Done again'}: ${a.did}.` : `There is nothing to ${intent.kind}.`)
      setText(''); return
    }
    const answer = await engine.plan(intent.commands)
    if (!answer.ok) { setReply(answer.error ?? 'The plugin refused that.'); return }
    if (!answer.summary?.length) { setReply('That is how it is set already.'); return }
    setPlan(answer); setReply(''); setText('')
  }

  return (
    <div className="ask">
      <form className="ask-line" onSubmit={(e) => { e.preventDefault(); void ask() }}>
        <input className="ask-input" value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask MU-01: more reverb, compressor ratio 4, undo" aria-label="Ask MU-01 to change a setting" spellCheck={false} />
        <button className="plate-button" type="submit" disabled={!text.trim()}>Ask</button>
        <button className="plate-button" type="button" disabled={!history.canUndo} onClick={async () => { await drop(); const a = await engine.undo(); setReply(a.did ? `Put back: ${a.did}.` : '') }}>Undo</button>
        <button className="plate-button" type="button" disabled={!history.canRedo} onClick={async () => { await drop(); const a = await engine.redo(); setReply(a.did ? `Done again: ${a.did}.` : '') }}>Redo</button>
      </form>
      {plan && (
        <div className="ask-plan" role="status">
          <ul>{plan.summary!.map((line) => <li key={line}>{line}</li>)}</ul>
          <div className="ask-keys">
            <button className="plate-button" aria-pressed={hearing} onClick={async () => { const on = !hearing; await engine.preview(plan.token!, on); setHearing(on) }}>{hearing ? 'Stop hearing it' : 'Hear it'}</button>
            <button className="plate-button ask-keep" onClick={async () => { await engine.apply(plan.token!); setReply(`Kept: ${plan.summary!.join('; ')}.`); setPlan(null); setHearing(false) }}>Keep</button>
            <button className="plate-button" onClick={() => void drop()}>Cancel</button>
          </div>
        </div>
      )}
      {!plan && reply && <div className="ask-reply" role="status">{reply}</div>}
    </div>
  )
}
