import { Quaternion, type Object3D } from 'three'

// A turn added on top of an animated bone, every frame, without ever compounding.
//
// The animation mixer writes a bone only when its pose changed since the frame before. On a frame it skips, the
// bone still holds what was put there last time: the pose with the turn already on it. Turning that again
// doubles the turn. This remembers the pose the animation last gave and always starts from that.
export class Overlay {
  private posed = new Quaternion()
  private written = new Quaternion()
  apply(bone: Object3D, turn: Quaternion) {
    if (!bone.quaternion.equals(this.written)) this.posed.copy(bone.quaternion)     // a fresh pose from the animation
    bone.quaternion.copy(this.posed).multiply(turn)
    this.written.copy(bone.quaternion)
  }
}
