import { EqDisplay } from '../eq/EqDisplay'
import { Circuit } from '../hw/Circuit'
import { Knob } from '../hw/Knob'
import { Switch } from '../hw/Switch'

// The whole chain at a glance: the EQ, the signal path with what is switched in, and the controls reached for most.
export function OverviewPage() {
  return (
    <div className="page page-overview">
      <EqDisplay />
      <Circuit />
      <div className="controls">
        <div className="group">
          <Switch id="eqEnabled" label="EQ" />
          <Switch id="compEnabled" label="Comp" />
          <Switch id="satOn" label="Sat" />
          <Switch id="rvOn" label="Reverb" />
        </div>
        <div className="group knobs">
          <Knob id="compThreshold" label="Threshold" />
          <Knob id="compRatio" label="Ratio" />
          <Knob id="satDrive" label="Drive" />
          <Knob id="rvMix" label="Reverb" />
          <Knob id="outputGain" label="Output" />
        </div>
      </div>
    </div>
  )
}
