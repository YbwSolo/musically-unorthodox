import { useEffect } from 'react'
import { engine, useParam } from '../bridge/engine'

// Twelve notes held in one parameter, one bit each (bit 0 is C), which is how the engine keeps the Custom scale and
// every chord of Harmony's loop. The page flips one bit; the engine does the rest.
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const BLACK = new Set([1, 3, 6, 8, 10])
const flip = (id: string, bits: number, note: number) => { engine.begin(id); engine.setReal(id, bits ^ (1 << note)); engine.end(id) }

/** one octave of piano keys: lit keys are the notes that are in */
export function NoteKeys({ id, label, help }: { id: string; label: string; help: string }) {
  const { value } = useParam(id)
  useEffect(() => { engine.want([id]) }, [id])
  const bits = Math.round(value?.[0] ?? 0)
  return (
    <div className="note-keys" role="group" aria-label={label} data-help={`${label}\n${help}`}>
      {NAMES.map((n, i) => (
        <button key={n} className={BLACK.has(i) ? 'key-black' : 'key-white'} aria-pressed={(bits & (1 << i)) !== 0} aria-label={n} onClick={() => flip(id, bits, i)}><span>{n}</span></button>
      ))}
    </div>
  )
}

function ChordColumn({ id, slot, on }: { id: string; slot: number; on: boolean }) {
  const { value } = useParam(id)
  const bits = Math.round(value?.[0] ?? 0)
  return (
    <div className="chord-col" data-on={on || undefined} role="group" aria-label={`Chord ${slot + 1}`}>
      {NAMES.map((_, k) => { const i = 11 - k; return <button key={i} className={BLACK.has(i) ? 'cell-black' : 'cell-white'} aria-pressed={(bits & (1 << i)) !== 0} aria-label={`Chord ${slot + 1}: ${NAMES[i]}`} onClick={() => flip(id, bits, i)} /> })}
      <span>{slot + 1}</span>
    </div>
  )
}

/** Harmony's loop of chords: a column for each chord, a row for each note, B at the top */
export function ChordGrid({ count, slots }: { count: string; slots: string[] }) {
  const { value } = useParam(count)
  useEffect(() => { engine.want([count, ...slots]) }, [count, slots.join()])
  const playing = Math.round(value?.[0] ?? 4)
  return (
    <div className="chord-grid" data-help={'Chords\nEach column is one chord of the loop, each row a note, B at the top and C at the bottom. Light the notes of the chord: the harmony voices sing those notes around your melody. Chords in the loop sets how many columns are played before it starts again; the dimmed columns are not played.'}>
      <div className="chord-names" aria-hidden="true">{NAMES.slice().reverse().map((n) => <span key={n}>{n}</span>)}</div>
      {slots.map((id, i) => <ChordColumn key={id} id={id} slot={i} on={i < playing} />)}
    </div>
  )
}
