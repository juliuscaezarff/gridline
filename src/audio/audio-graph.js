import { sourceBank } from './audio-sources.js'

// Native Web Audio nodes handle every continuous voice. Only short one-shots
// create a source on demand. No worklet or per-sample main-thread processing.
export function audioGraph(ctx, muted) {
  const bank = sourceBank(ctx)
  const gain = (to, value = 0) => {
    const n = ctx.createGain()
    n.gain.value = value
    n.connect(to)
    return n
  }
  const filter = (to, type, hz, q = 0.7) => {
    const n = ctx.createBiquadFilter()
    n.type = type
    n.frequency.value = hz
    n.Q.value = q
    n.connect(to)
    return n
  }
  const pan = (to, position = 0) => {
    const n = ctx.createStereoPanner()
    n.pan.value = position
    n.connect(to)
    return n
  }
  const delay = (to, seconds) => {
    const n = ctx.createDelay(0.22)
    n.delayTime.value = seconds
    n.connect(to)
    return n
  }
  const tone = (to, hz, type = 'sine') => {
    const n = ctx.createOscillator()
    n.type = type
    n.frequency.value = hz
    n.connect(to)
    n.start()
    return n
  }
  const loop = (to, buffer, offset = 0, rate = 1) => {
    const n = ctx.createBufferSource()
    n.buffer = buffer
    n.loop = true
    n.playbackRate.value = rate
    n.connect(to)
    n.start(0, offset)
    return n
  }
  let offset = 0
  const noise = (to) => loop(to, bank.noise, (offset = (offset + 0.367) % 2.94))
  const band = (to, hz, q = 0.8, position = 0) => {
    const level = gain(position ? pan(to, position) : to)
    const node = filter(level, 'bandpass', hz, q)
    noise(node)
    return { level: level.gain, hz: node.frequency }
  }
  // Cache static control positions. This matters while holding a brake,
  // sitting on the grid or waiting behind the repair countdown.
  const targets = new WeakMap()
  const glide = (param, value, time = 0.04) => {
    if (targets.get(param) === value) return
    targets.set(param, value)
    param.setTargetAtTime(value, ctx.currentTime, time)
  }
  const volume = 0.58
  const master = gain(ctx.destination, muted ? 0 : volume)
  const compressor = ctx.createDynamicsCompressor()
  compressor.threshold.value = -14
  compressor.knee.value = 9
  compressor.ratio.value = 4.5
  compressor.attack.value = 0.003
  compressor.release.value = 0.132
  compressor.connect(master)
  const gate = gain(filter(compressor, 'highpass', 39))
  // Two paths reach the driver. Airborne sound loses its sharp edge
  // through the helmet. Vibration through the seat and headrest carries
  // the block, gearbox and suspension directly, without outdoor echoes.
  const shell = filter(gate, 'lowpass', 6830, -1.1)
  const padding = filter(shell, 'highshelf', 3170)
  padding.gain.value = -2.45
  const track = gain(padding, 1)
  const chassis = filter(gate, 'lowpass', 2190, -0.55)

  // Attenuated returns from two open grandstands. Each side is at a
  // different distance, and each further bounce loses high frequencies.
  const stands = gain(padding)
  for (const side of [-1, 1]) {
    const absorb = filter(pan(stands, side * 0.84), 'lowpass', 3580)
    const echo = delay(absorb, side < 0 ? 0.069 : 0.114)
    track.connect(echo)
    absorb.connect(gain(echo, 0.24))
  }
  // The garage wall sits much closer to the driver's right than the
  // seating across the straight. Give that reflection its own short path.
  const garages = gain(pan(padding, 0.69))
  track.connect(delay(filter(garages, 'lowpass', 4120), 0.018))
  function hit(buffer, level, rate = 1, position = 0, delay = 0) {
    const n = ctx.createBufferSource()
    n.buffer = buffer
    n.playbackRate.value = rate
    const path = buffer === bank.impact || buffer === bank.clunk || buffer === bank.jack ? chassis : track
    n.connect(gain(position ? pan(path, position) : path, level))
    n.start(ctx.currentTime + delay)
  }
  return {
    bank,
    gain,
    filter,
    pan,
    tone,
    loop,
    noise,
    band,
    glide,
    track,
    chassis,
    hit,
    delay,
    open: () => glide(gate.gain, 1, 0.036),
    close: () => glide(gate.gain, 0, 0.016),
    mute: (enabled) => glide(master.gain, enabled ? 0 : volume, 0.018),
    space: (reverb, inPits) => {
      glide(stands.gain, reverb, 0.098)
      glide(garages.gain, inPits ? 0.285 : 0, 0.104)
    },
  }
}
