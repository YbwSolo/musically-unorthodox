// What a tool's display shows, and the arithmetic behind it. Kept apart from the drawing so it can be tested.
export type Scope =
  | { kind: 'spectrum'; marks?: { id: string; on?: string }[]; dips?: { freq: string; cut: string }[]; power?: string }
  | { kind: 'level'; target?: string; unit?: string }
  | { kind: 'drive'; drive: string; mix?: string }
  | { kind: 'echo'; sync: string; note: string; time: string; feedback: string }
  | { kind: 'tail'; auto: string; decay: string; pre: string }


export function scopeIds(s: Scope): string[] {
  switch (s.kind) {
    case 'spectrum': return [...(s.marks ?? []).flatMap((m) => (m.on ? [m.id, m.on] : [m.id])), ...(s.dips ?? []).flatMap((d) => [d.freq, d.cut])]
    case 'level': return s.target ? [s.target] : []
    case 'drive': return s.mix ? [s.drive, s.mix] : [s.drive]
    case 'echo': return [s.sync, s.note, s.time, s.feedback]
    case 'tail': return [s.auto, s.decay, s.pre]
  }
}

/** seconds between repeats for a note value at a tempo: "1/8 dotted", "1/4 triplet", "1 bar" */
export function noteSeconds(note: string, bpm: number): number {
  const beat = 60 / Math.max(30, bpm)
  if (note.includes('bar')) return beat * 4 * (parseFloat(note) || 1)
  const m = /1\/(\d+)/.exec(note)
  if (!m) return beat
  return (4 / Number(m[1])) * beat * (note.includes('dotted') ? 1.5 : note.includes('triplet') ? 2 / 3 : 1)
}

