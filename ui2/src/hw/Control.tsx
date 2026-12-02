import { useEffect } from 'react'
import { engine, useParam } from '../bridge/engine'
import { Choice } from './Choice'
import { Knob, type KnobSize } from './Knob'
import { Switch } from './Switch'

// One engine parameter drawn as whatever it is: a knob for a quantity, keys or a stepped window for a choice, a
// lit switch for on and off. Pages that list many controls name the parameter and let it choose.
// A control inside a module does not need the module's name again: "Reverb level" under REVERB reads "Level".
const PREFIX = /^(rider|smooth|reverb|delay|doubler|harmony|tune|de-ess|de-esser|stereo|shift|phone|lo-fi|motion|chop|gate|comp|compressor|saturation|sat|vocal space|clipper|clip|master|echo|multiband)\s+(?=\S)/i
const short = (name: string) => { const t = name.replace(PREFIX, ''); return t.charAt(0).toUpperCase() + t.slice(1) }

export function Control({ id, label, size = 'md' }: { id: string; label?: string; size?: KnobSize }) {
  const { meta } = useParam(id)
  useEffect(() => { engine.want([id]) }, [id])
  if (!meta) return <div className={`control control-${size} control-wait`} />
  const text = label ?? short(meta.name)
  if (meta.kind === 'bool') return <Switch id={id} label={text} />
  if (meta.kind === 'choice') return <Choice id={id} label={text} />
  return <Knob id={id} label={text} size={size} />
}
