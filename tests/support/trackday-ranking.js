// Only the isolated ranking runner aliases these imports in Track Day main.
// Give its solo loop one timing snapshot per tick, with several ticks per draw.
import { controls as realControls } from '../../src/trackday/controls.js'
export { createAudio, createRenderer, DT, order } from './trackday-fixture.js'

export function controls(...args) {
  return { ...realControls(...args), device: () => window.device }
}

export function race() {
  return window.steps.shift()
}

export function play(state) {
  if (!window.steps.length) return
  window.draws.push(window.probe.poses.length)
  Object.assign(state, window.steps.shift())
}
