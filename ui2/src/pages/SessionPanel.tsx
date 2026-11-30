import { useEffect } from 'react'
import { engine, useNote, useSession } from '../bridge/engine'

// Every track in the song that has the plugin on it, side by side like the channels of a desk: what it is, how
// loud it is playing, and the level trim its own plugin is adding. Balance sets each against the others (the kick
// and the 808 under the vocal, the melody behind it); a track can also be nudged by hand. The numbers are the
// engine's measurements of each track, sent twice a second.
const TOP = -6, BOTTOM = -48
export function SessionPanel() {
  const session = useSession()
  const note = useNote()
  useEffect(() => { engine.sessionCall('list') }, [])
  const tracks = session?.tracks ?? []
  const said = note && note.name === 'session' && performance.now() - note.at < 20000 ? note.text : ''
  const alone = tracks.filter((t) => !t.master).length < 2
  return (
    <div className="display session">
      <div className="display-caption session-caption"><span className="display-title">Session</span><span className="display-read">{tracks.length} {tracks.length === 1 ? 'track has' : 'tracks have'} the plugin on</span></div>
      <div className="session-strips">
        {tracks.map((t) => {
          const fill = t.playing ? Math.min(1, Math.max(0, (t.lufs - BOTTOM) / (TOP - BOTTOM))) : 0
          return (
            <div key={t.slot} className="ses-ch" data-me={t.me || undefined}>
              <span className="legend">{t.role}</span>
              <span className="ses-name" title={t.name}>{t.name}</span>
              <div className="ses-meter" aria-label={`${t.name}: ${t.playing ? t.lufs.toFixed(1) + ' LUFS' : 'silent'}`} role="img"><i style={{ ['--n' as string]: fill }} /></div>
              <span className="lcd lcd-small">{t.playing ? `${t.lufs.toFixed(1)}` : '--'}</span>
              {!t.master && (
                <div className="ses-trim">
                  <button aria-label={`${t.name} down half a decibel`} onClick={() => engine.sessionCall('trim', t.slot, t.trim - 0.5)}>-</button>
                  <span>{t.trim > 0 ? '+' : ''}{t.trim.toFixed(1)} dB</span>
                  <button aria-label={`${t.name} up half a decibel`} onClick={() => engine.sessionCall('trim', t.slot, t.trim + 0.5)}>+</button>
                </div>
              )}
            </div>
          )
        })}
        {alone && <p className="session-empty">Put MU on every track you want levelled: the kick, the 808, the melody, the beat, each vocal. Each one appears here as a channel. Then play the song and press Balance levels, or tell MU-01 "balance the mix", "make the kick louder", "more rumble on the bass".</p>}
      </div>
      <div className="session-foot">
        <button className="plate-button ask-keep" disabled={alone} onClick={() => engine.sessionCall('balance')}>Balance levels</button>
        <button className="plate-button" onClick={() => engine.sessionCall('back')}>Put levels back</button>
        <span className="session-said" role="status">{said || 'Loudness of each track over the last three seconds (LUFS), and the trim its plugin adds.'}</span>
      </div>
    </div>
  )
}
