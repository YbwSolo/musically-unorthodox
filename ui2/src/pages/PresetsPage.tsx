import { useEffect, useMemo, useState } from 'react'
import { engine, usePresetNote, usePresets, useSlowState } from '../bridge/engine'

type Kind = 'chain' | 'sound' | 'tool' | 'mine'
interface Card { key: string; kind: Kind; index?: number; scope?: string; name: string; about: string; tag: string; shelf: string }
const SCOPE_NAMES: Record<string, string> = { chain: 'Whole chain' }

// Every preset there is, on shelves: whole chains by kind of track, complete sounds, each tool's own, and the
// ones you saved. Loading one is a single step of undo. Saving writes a file of your own that every song sees.
export function PresetsPage() {
  const list = usePresets()
  const state = useSlowState()
  const [shelf, setShelf] = useState('Vocals')
  const [find, setFind] = useState('')
  const [picked, setPicked] = useState('')
  const [said, setSaid] = useState('')
  const fileNote = usePresetNote()
  useEffect(() => { if (fileNote) setSaid(fileNote.text) }, [fileNote?.at])
  const [name, setName] = useState('')
  const [renaming, setRenaming] = useState(false)
  useEffect(() => { void engine.presetCall({ action: 'list' }) }, [])

  const cards = useMemo(() => {
    if (!list) return [] as Card[]
    const toolName = (id: string) => list.tools.find((t) => t.id === id)?.name ?? SCOPE_NAMES[id] ?? id
    return [
      ...list.chains.map((p): Card => ({ key: `chain:${p.i}`, kind: 'chain', index: p.i, name: p.name, about: p.about, tag: p.role ?? '', shelf: p.category ?? 'Chains' })),
      ...list.sounds.map((p): Card => ({ key: `sound:${p.i}`, kind: 'sound', index: p.i, name: p.name, about: p.about, tag: 'Sound', shelf: 'Sounds' })),
      ...list.tools.flatMap((t) => t.presets.map((p): Card => ({ key: `tool:${p.i}`, kind: 'tool', index: p.i, name: p.name, about: p.about, tag: t.name, shelf: t.name }))),
      ...list.mine.map((p): Card => ({ key: `mine:${p.scope}:${p.name}`, kind: 'mine', scope: p.scope, name: p.name, about: p.about, tag: toolName(p.scope), shelf: 'Yours' })),
    ]
  }, [list])
  const shelves = useMemo(() => {
    if (!list) return [] as string[]
    const chains = [...new Set(list.chains.map((p) => p.category ?? 'Chains'))]
    return [...chains, 'Sounds', ...list.tools.filter((t) => t.presets.length).map((t) => t.name), 'Yours']
  }, [list])
  const firstTool = list?.tools.find((t) => t.presets.length)?.name
  const shown = find.trim() ? cards.filter((c) => (c.name + ' ' + c.about + ' ' + c.tag).toLowerCase().includes(find.trim().toLowerCase())) : cards.filter((c) => c.shelf === shelf)
  const card = cards.find((c) => c.key === picked) ?? null
  const loaded = (c: Card) => (c.kind === 'chain' || (c.kind === 'mine' && c.scope === 'chain') ? list?.loaded === c.name : c.kind === 'sound' ? list?.sound === c.name : list?.tools.some((t) => t.loaded === c.name))

  const load = async (c: Card) => {
    const a = await engine.presetCall({ action: 'apply', kind: c.kind, index: c.index, scope: c.scope, name: c.name })
    setSaid(a ? a.text || `Loaded ${c.name}.` : 'The plugin did not answer.')
  }
  const save = async (replace: boolean) => {
    const a = await engine.presetCall({ action: 'save', scope: 'chain', name: name.trim(), replace })
    if (!a) { setSaid('The plugin did not answer.'); return }
    setSaid(a.text)
    if (a.ok) { setShelf('Yours'); setFind(''); setPicked(`mine:chain:${name.trim()}`); setName('') }
  }

  if (!list) return <div className="page page-presets"><p className="page-foot">Reading the presets from the plugin.</p></div>
  return (
    <div className="page page-presets">
      <nav className="rail" aria-label="Shelves">
        <input className="ask-input find" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a preset" aria-label="Find a preset" spellCheck={false} />
        {shelves.map((s) => (
          <button key={s} className="rail-key" aria-pressed={!find.trim() && s === shelf} onClick={() => { setShelf(s); setFind('') }}>
            {s === firstTool && <i className="rail-rule" />}<span>{s}</span><em>{cards.filter((c) => c.shelf === s).length}</em>
          </button>
        ))}
      </nav>

      <div className="shelf" role="list" aria-label={find.trim() ? 'Presets found' : shelf}>
        {shown.length === 0 && <p className="shelf-empty">{find.trim() ? `Nothing is called anything like “${find.trim()}”.` : shelf === 'Yours' ? 'Nothing saved yet. Set the plugin up how you like it, name it on the right and press Save.' : 'This shelf is empty.'}</p>}
        {shown.map((c) => (
          <button key={c.key} role="listitem" className="cart" aria-pressed={c.key === picked} data-loaded={loaded(c) || undefined} onClick={() => { setPicked(c.key); setRenaming(false) }} onDoubleClick={() => void load(c)}>
            <i className="cart-lamp" />
            <strong>{c.name}</strong>
            <span>{c.tag}</span>
          </button>
        ))}
      </div>

      <aside className="preset-side">
        <div className="lcd preset-now">
          <span className="legend">Loaded now</span>
          <strong>{list.loaded || 'No preset'}{state?.edited && list.loaded ? ' (changed since)' : ''}</strong>
          {list.sound && <span>Sound: {list.sound}</span>}
        </div>
        {card ? (
          <div className="preset-card">
            <h2>{card.name}</h2>
            <p className="preset-tag">{card.tag}{card.kind === 'chain' ? ' · sets every tool' : card.kind === 'sound' ? ' · sets the FX tools' : card.kind === 'tool' ? ' · sets that tool only' : ' · saved by you'}</p>
            <p>{card.about || 'No description.'}</p>
            <div className="ask-keys">
              <button className="plate-button ask-keep" onClick={() => void load(card)}>Load</button>
              {card.kind === 'mine' && <button className="plate-button" onClick={() => { setRenaming(!renaming); setName(card.name) }}>Rename</button>}
              {card.kind === 'mine' && <button className="plate-button" onClick={() => engine.presetFile('export', card.scope, card.name)}>Export</button>}
              {card.kind === 'mine' && <button className="plate-button" onClick={async () => { const a = await engine.presetCall({ action: 'delete', scope: card.scope, name: card.name }); setSaid(a?.text ?? ''); setPicked('') }}>Delete</button>}
            </div>
            {renaming && card.kind === 'mine' && (
              <form className="ask-line save-line" onSubmit={async (e) => { e.preventDefault(); const a = await engine.presetCall({ action: 'rename', scope: card.scope, name: card.name, to: name.trim() }); setSaid(a?.text ?? ''); setRenaming(false); setPicked(`mine:${card.scope}:${name.trim()}`); setName('') }}>
                <input className="ask-input" value={name} onChange={(e) => setName(e.target.value)} aria-label="New name" spellCheck={false} />
                <button className="plate-button" type="submit" disabled={!name.trim()}>Rename</button>
              </form>
            )}
          </div>
        ) : <p className="preset-hint">Pick a preset to read what it does. Double-click one to load it straight away. Loading is one step of Undo.</p>}
        {!renaming && (
          <form className="ask-line save-line" onSubmit={(e) => { e.preventDefault(); void save(list.mine.some((m) => m.scope === 'chain' && m.name === name.trim())) }}>
            <input className="ask-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name for how it is set now" aria-label="Name for a preset of your own" spellCheck={false} />
            <button className="plate-button" type="submit" disabled={!name.trim()}>{list.mine.some((m) => m.scope === 'chain' && m.name === name.trim()) ? 'Replace' : 'Save'}</button>
          </form>
        )}
        {said && <p className="preset-said" role="status">{said}</p>}
        <div className="ask-keys preset-files">
          <button className="plate-button" onClick={() => engine.presetFile('import')}>Import a preset file</button>
          <button className="plate-button" onClick={() => engine.presetFile('folder')}>Open my presets folder</button>
        </div>
      </aside>
    </div>
  )
}
