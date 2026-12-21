import { defaultCircuit, getCircuit } from '../circuits/registry.js'
import { sourceBank } from '../audio/audio-sources.js'
import { TYRE, flat } from '../sim/damage.js'

// Original timbres. Harmonics are multiples of the combustion pulse rate.
// The low midrange carries the SUV, the small turbo has a three-beat growl.
const profiles = {
  i20: { pulses: 4, exhaust: [1, 0.53, 0.34, 0.18, 0.27, 0.12, 0.08], intake: 880 },
  vitara: { pulses: 4, exhaust: [1, 0.82, 0.18, 0.09, 0.04, 0.03], intake: 590 },
  xcent: { pulses: 4, exhaust: [0.69, 0.34, 0.73, 0.24, 0.12, 0.08, 0.11], intake: 1120 },
  venue: { pulses: 3, exhaust: [0.91, 0.39, 0.25, 0.48, 0.19, 0.13, 0.08], intake: 760 },
}
const unit = (value) => Math.max(0, Math.min(1, value))

// Match GP idle and shift light to the original road engines. Above the
// light, keep the same initial slope and ease the last 900 rpm into 400.
function roadRPM(rpm) {
  const slope = (6200 - 850) / (12700 - 4200)
  if (rpm <= 12700) return 850 + Math.max(0, rpm - 4200) * slope
  const t = unit((rpm - 12700) / 900)
  return 6200 + t * (900 * slope * (1 - t) + 400 * t)
}

function soundBank(ctx) {
  const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
  const samples = noise.getChannelData(0)
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
  const waves = {}
  for (const [id, { pulses, exhaust }] of Object.entries(profiles)) {
    const partials = new Float32Array(pulses * exhaust.length + 1)
    // One waveform spans two crank rotations. Slightly unequal firings
    // leave crank-order energy below and beside the main exhaust note.
    partials[2] = 0.21
    partials[pulses + 1] = 0.17
    partials[pulses * 2 - 1] = -0.12
    exhaust.forEach((value, i) => {
      partials[(i + 1) * pulses] = value
    })
    waves[id] = ctx.createPeriodicWave(new Float32Array(partials.length), partials)
  }
  // Leave the normal mix linear, easing short peaks when several nearby
  // engines are in phase at the start of a race.
  const output = ctx.createWaveShaper()
  output.curve = Float32Array.from({ length: 1025 }, (_, i) => {
    const x = (i - 512) / 512
    const excess = Math.abs(x) - 0.58
    return excess <= 0 ? x : Math.sign(x) * (0.58 + 0.36 * Math.tanh(excess / 0.36))
  })
  output.connect(ctx.destination)
  return { noise, waves, output, ...sourceBank(ctx, { impactsOnly: true }) }
}

// Only the driver's seat plays contact sounds. A two-car collision is a
// single blow even when both seats report it in several consecutive frames.
function chassis(ctx, bank) {
  const output = ctx.createGain()
  output.connect(bank.output)
  const rolling = ctx.createBufferSource()
  rolling.buffer = bank.flat
  rolling.loop = true
  const slap = ctx.createGain()
  slap.gain.value = 0
  const side = ctx.createStereoPanner()
  rolling.connect(slap).connect(side).connect(output)
  rolling.start()
  let hits,
    lastHit = -1
  const tails = new Set()
  function hit(buffer, level, pitch, pan, delay = 0) {
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.playbackRate.value = pitch
    const volume = ctx.createGain()
    volume.gain.value = level
    const stereo = ctx.createStereoPanner()
    stereo.pan.value = pan
    source.connect(volume).connect(stereo).connect(output)
    tails.add(source)
    source.onended = () => tails.delete(source)
    source.start(ctx.currentTime + delay)
  }
  function update(car) {
    const now = ctx.currentTime
    const { impact, hitSide, damage } = car
    if (car.hits > hits && impact > 0.05 && !car.repair && ctx.state === 'running' && now - lastHit > 0.074) {
      lastHit = now
      const weight = Math.sqrt(impact)
      hit(bank.impact, 1.36 * weight, 0.98 - 0.19 * weight, hitSide * 0.27)
      hit(bank.snap, 0.78 * weight, 1.23 - 0.44 * weight, hitSide * 0.71)
      if (impact > 0.33) hit(bank.debris, 0.54 * weight, 0.82, hitSide * 0.71, 0.045)
    }
    hits = car.hits
    let count = 0,
      balance = 0
    for (let i = 0; i < 4; i++) {
      if (damage?.[TYRE + i] >= flat) {
        count++
        balance += i % 2 ? 1 : -1
      }
    }
    side.pan.setTargetAtTime(Math.tanh(balance) * 0.72, now, 0.027)
    rolling.playbackRate.setTargetAtTime(Math.max(0.08, car.v / (2.05 * bank.contactsPerSecond)), now, 0.023)
    slap.gain.setTargetAtTime(count && !car.repair ? 0.57 * unit(car.v / 4) : 0, now, 0.021)
  }
  function stop() {
    const now = ctx.currentTime
    output.gain.setTargetAtTime(0, now, 0.008)
    for (const source of tails) source.stop(now + 0.06)
    rolling.onended = () => output.disconnect()
    rolling.stop(now + 0.06)
  }
  return { update, stop }
}

function engine(ctx, bank, carId, local) {
  const profile = profiles[carId]
  const contact = local ? chassis(ctx, bank) : null
  const sources = []
  const pan = ctx.createStereoPanner()
  pan.connect(bank.output)
  function volume(output) {
    const node = ctx.createGain()
    node.gain.value = 0
    node.connect(output)
    return node
  }
  function filter(output, type, hz) {
    const node = ctx.createBiquadFilter()
    node.type = type
    node.frequency.value = hz
    node.connect(output)
    return node
  }
  function start(source, destination) {
    source.connect(destination)
    source.start()
    sources.push(source)
    return source
  }
  function air(destination, type, hz) {
    const level = volume(destination)
    const source = ctx.createBufferSource()
    source.buffer = bank.noise
    source.loop = true
    start(source, filter(level, type, hz))
    return level.gain
  }

  const bus = volume(pan)
  const cut = volume(bus)
  cut.gain.value = 1
  const pipe = filter(cut, 'lowpass', 480)
  const crank = ctx.createOscillator()
  crank.setPeriodicWave(bank.waves[carId])
  start(crank, pipe)
  let wind, intake, whine, transmission
  if (local) {
    wind = air(bus, 'lowpass', 1050)
    intake = air(cut, 'bandpass', profile.intake)
    whine = volume(cut)
    transmission = start(ctx.createOscillator(), whine)
    // Small irregular cycle-to-cycle variation keeps a held RPM alive.
    const flutter = air(crank.detune, 'lowpass', 38)
    flutter.value = 210
  }

  let gear
  function update(car, level, side, doppler) {
    const now = ctx.currentTime
    const glide = (param, value, time = 0.027) => param.setTargetAtTime(value, now, time)
    const rpm = roadRPM(car.rpm)
    const rev = unit(rpm / 6800)
    const load = car.wrecked || car.repair ? 0 : unit(car.throttle)
    const speed = unit(Math.abs(car.v) / 96)
    const pitch = (rpm * doppler) / 120
    if (gear === undefined) crank.frequency.setValueAtTime(pitch, now)
    else glide(crank.frequency, pitch, 0.019)
    glide(pipe.frequency, profile.intake * (0.36 + 0.42 * rev + 1.24 * load))
    const power = 0.14 + 0.14 * rev + 0.22 * load
    glide(bus.gain, level * power * (car.repair ? 0.25 : car.wrecked ? 0.5 : 1))
    glide(pan.pan, side)
    if (gear !== undefined && gear !== car.gear) {
      cut.gain.cancelScheduledValues(now)
      glide(cut.gain, car.gear > gear ? 0.18 : 0.58, 0.007)
      cut.gain.setTargetAtTime(1, now + 0.058, 0.024)
    }
    gear = car.gear
    if (local) {
      contact.update(car)
      glide(wind, (0.44 * speed ** 1.7) / power, 0.12)
      glide(intake, 0.09 + 0.65 * load * rev)
      const turbo = carId === 'venue'
      glide(transmission.frequency, turbo ? 650 + 2250 * rev * load : 140 + 970 * speed, turbo ? 0.15 : 0.045)
      glide(whine.gain, turbo ? 0.047 * load * rev : (0.021 * speed) / Math.sqrt(Math.max(1, gear)), 0.07)
    }
  }

  function stop() {
    contact?.stop()
    const now = ctx.currentTime
    bus.gain.cancelScheduledValues(now)
    bus.gain.setTargetAtTime(0, now, 0.008)
    crank.onended = () => pan.disconnect()
    for (const source of sources) source.stop(now + 0.06)
  }
  return { carId, local, update, stop }
}

export function createAudio() {
  let ctx,
    bank,
    lastTick,
    active = false,
    disposed = false
  const voices = new Map()
  function start() {
    if (disposed) return
    const Context = globalThis.AudioContext ?? globalThis.webkitAudioContext
    if (!Context) return
    try {
      ctx ??= new Context()
      if (ctx.state !== 'running') ctx.resume().catch(() => {})
      bank ??= soundBank(ctx)
      active = true
    } catch {
      // Autoplay or unavailable audio hardware must never block driving.
      active = false
    }
  }
  function update(state, you, dt) {
    if (!active) return
    const { LENGTH, wrap } = getCircuit(state.circuitId ?? defaultCircuit.id).track
    if (state.tick < lastTick) silence()
    lastTick = state.tick
    const driver = state.cars.find((car) => car.id === you)
    const heard = new Set()
    if (driver && !driver.dnf)
      for (const car of state.cars) {
        if (car.dnf) continue
        const local = car.id === you
        const ahead = wrap(car.s - driver.s + LENGTH / 2) - LENGTH / 2
        const side = car.d - driver.d
        const distance = Math.hypot(ahead, side)
        if (distance >= 60) continue
        heard.add(car.id)
        let voice = voices.get(car.id)
        if (voice?.carId !== car.carId || voice.local !== local) {
          voice?.stop()
          voice = engine(ctx, bank, car.carId, local)
          voices.set(car.id, voice)
        }
        const closing = ((driver.v - car.v) * ahead) / Math.max(distance, 1)
        const level = local ? 1 : (0.27 * (1 - distance / 60)) / (1 + distance / 9)
        voice.update(car, level, (0.88 * side) / Math.max(distance, 2), 343 / (343 - closing))
      }
    for (const [id, voice] of voices) {
      if (heard.has(id)) continue
      voice.stop()
      voices.delete(id)
    }
  }
  function silence() {
    for (const voice of voices.values()) voice.stop()
    voices.clear()
  }
  function stop() {
    active = false
    silence()
  }
  function dispose() {
    if (disposed) return
    disposed = true
    stop()
    bank?.output.disconnect()
    ctx?.close().catch(() => {})
    ctx = bank = null
  }
  return { start, update, stop, dispose }
}
