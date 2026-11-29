import { useRef } from 'react'
import { engine } from '../bridge/engine'
import { useTicker } from './ticker'

// The strip of electronics visible through the unit's acrylic window. It is a drawing, but its lamps are not
// decoration: each one is lit by something real (the beat, sound arriving, the compressor, clipping).
export function Circuit() {
  const beat = useRef<(SVGCircleElement | null)[]>([])
  const signal = useRef<SVGCircleElement>(null)
  const squeeze = useRef<SVGCircleElement>(null)
  const clip = useRef<SVGCircleElement>(null)
  const clipHold = useRef(0)

  useTicker((dt) => {
    const f = engine.frame
    const fresh = performance.now() - engine.frameAt < 600
    const step = fresh && f.play && f.beats !== null ? ((Math.floor(f.beats) % 4) + 4) % 4 : -1
    const phase = fresh && f.beats !== null ? ((f.beats % 1) + 1) % 1 : 1
    beat.current.forEach((c, i) => c?.setAttribute('opacity', i === step ? String(Math.max(0.25, 1 - phase * 1.6)) : '0.12'))
    signal.current?.setAttribute('opacity', fresh && f.sound ? '1' : '0.12')
    squeeze.current?.setAttribute('opacity', String(fresh ? Math.min(1, 0.12 + (f.gr[0] + f.gr[2]) / 8) : 0.12))
    clipHold.current = fresh && f.clip ? 0.6 : Math.max(0, clipHold.current - dt)
    clip.current?.setAttribute('opacity', clipHold.current > 0 ? '1' : '0.12')
  }, 30)

  const trace = { fill: 'none', stroke: '#b9a22a', strokeWidth: 1.6, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
  return (
    <div className="pcb" aria-hidden="true">
      <svg viewBox="0 0 760 64" preserveAspectRatio="xMidYMid slice">
        <rect width="760" height="64" fill="#0d0f0c" />
        {/* traces */}
        <path {...trace} d="M0 20 H90 L104 34 H210 L222 22 H330" />
        <path {...trace} d="M0 44 H60 L72 52 H250 L262 40 H330" />
        <path {...trace} d="M418 22 H520 L532 34 H640 L652 22 H760" />
        <path {...trace} d="M418 42 H480 L492 52 H700 L712 42 H760" opacity="0.7" />
        <path {...trace} d="M150 34 V56 M190 34 V8 M560 34 V10 M600 34 V58" opacity="0.6" />
        {/* the main chip */}
        <rect x="330" y="10" width="88" height="44" rx="3" fill="#050505" stroke="#2a2a2a" />
        {Array.from({ length: 9 }, (_, i) => <rect key={'t' + i} x={337 + i * 9} y="5" width="4" height="6" fill="#c9c9c9" />)}
        {Array.from({ length: 9 }, (_, i) => <rect key={'b' + i} x={337 + i * 9} y="53" width="4" height="6" fill="#c9c9c9" />)}
        <text x="374" y="36" textAnchor="middle" fontFamily="Anton, sans-serif" fontSize="15" fill="#fbf20d" letterSpacing="1.5">MU-2</text>
        {/* capacitors, resistors, a crystal */}
        {[128, 236, 468, 664].map((x) => <g key={x}><circle cx={x} cy="34" r="9" fill="#151515" stroke="#3a3a3a" /><path d={`M${x - 9} 34 A9 9 0 0 1 ${x + 9} 34`} fill="#2b2b2b" /></g>)}
        {[168, 290, 540, 620].map((x, i) => <rect key={x} x={x} y={i % 2 ? 46 : 14} width="18" height="7" rx="2" fill="#1c1c1c" stroke="#555" />)}
        <rect x="46" y="27" width="22" height="12" rx="6" fill="#a8a8a8" stroke="#666" />
        {/* a ribbon to the display */}
        {Array.from({ length: 6 }, (_, i) => <path key={i} d={`M${706 + i * 5} 0 C${706 + i * 5} 20 ${724 + i * 5} 26 ${724 + i * 5} 64`} fill="none" stroke={i % 2 ? '#fbf20d' : '#d8cf0c'} strokeWidth="4" />)}
        {/* lamps */}
        <g>
          {[0, 1, 2, 3].map((i) => <circle key={'beat' + i} ref={(c) => { beat.current[i] = c }} cx={196 + i * 14} cy="12" r="4" fill="#fbf20d" opacity="0.12" />)}
          <circle ref={signal} cx="444" cy="12" r="4" fill="#58e06b" opacity="0.12" />
          <circle ref={squeeze} cx="458" cy="12" r="4" fill="#f4f4ef" opacity="0.12" />
          <circle ref={clip} cx="472" cy="12" r="4" fill="#ff3b30" opacity="0.12" />
        </g>
        <g fontFamily="Inter, sans-serif" fontSize="6.5" fill="#8f8a5a">
          <text x="196" y="26">BEAT 1 2 3 4</text>
          <text x="438" y="26">SIG GR CLIP</text>
        </g>
      </svg>
    </div>
  )
}
