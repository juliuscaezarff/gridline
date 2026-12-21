import { engineSpeed } from '../sim/sim.js'
import { defaultCircuit } from '../circuits/registry.js'
import { TYRE, ARM, flat } from '../sim/damage.js'
import { audioGraph } from './audio-graph.js'
import { drivers } from '../race/roster.js'

const unit = (x) => Math.max(0, Math.min(1, x))
const inRange = (x, start, end) => unit((x - start) / 60) * unit((end - x) / 60)

// Original acoustic voicings, shared by both seats in each team. Vary
// collector and inlet resonances and the amount of turbo whine. The
// combustion frequency still comes directly from the simulated crank.
const tuning = {
  Ferrari: [1.2, 1.08, 0.91],
  Mercedes: [0.81, 0.9, 1.19],
  McLaren: [1.04, 1.16, 0.91],
  'Red Bull Racing': [0.91, 0.89, 1.06],
  'Aston Martin': [1.08, 0.84, 1.16],
  Williams: [0.89, 1.04, 0.85],
  Alpine: [1.01, 0.94, 1.21],
  'Racing Bulls': [0.96, 0.85, 1.12],
  Audi: [1.13, 1.04, 0.9],
  Haas: [1.09, 0.87, 1.02],
  Cadillac: [1.05, 0.92, 0.83],
}
const neutral = [1, 1, 1]
const profile = drivers.map(({ team }) => tuning[team] ?? neutral)

function powerUnit(graph) {
  const { bank, gain, filter, tone, loop, noise, band, glide, track, hit } = graph
  const output = gain(track, 1)
  const vibration = gain(graph.chassis, 1)
  const ignition = gain(output, 1)
  const cut = gain(ignition, 1)
  const exhaustLevel = gain(cut),
    intakeLevel = gain(cut)
  const bore = filter(exhaustLevel, 'lowpass', 2600, 1.7)
  const throat = filter(intakeLevel, 'lowpass', 1300, 2.7)
  // Short independent paths model the first reflections off the chassis.
  // These stay close to the source, separately from the grandstand returns.
  const body = gain(vibration)
  const enclosure = gain(output, 0.223)
  for (const side of [-1, 1]) {
    const delay = graph.delay(graph.pan(enclosure, 0.78 * side), side < 0 ? 0.00176 : 0.00294)
    cut.connect(filter(delay, 'bandpass', side < 0 ? 1270 : 1850, 0.69))
  }
  const mounts = filter(body, 'bandpass', 286, 0.62)
  const block = loop(mounts, bank.block, 0, 0.42)
  const exhaust = loop(bore, bank.exhaust, 0, 0.42)
  const intake = loop(throat, bank.inlet, 0, 0.42)
  // The crank, gearbox and inlet share tiny variations in shaft speed.
  // Turbo pitch responds more slowly, including a brief pressure release.
  const flutter = gain(exhaust.detune, 195)
  flutter.connect(intake.detune)
  flutter.connect(block.detune)
  noise(filter(flutter, 'lowpass', 51))
  const limit = gain(ignition.gain)
  const limiterBeat = tone(limit, 16.3, 'triangle')
  const pitPulse = gain(body.gain)
  const pitDrift = gain(limiterBeat.detune)
  limiterBeat.connect(pitPulse)
  flutter.connect(pitDrift)
  const rasp = band(cut, 2110, 0.81)
  const compression = band(cut, 420, 0.88)
  const surge = gain(exhaustLevel.gain, 4.8)
  noise(filter(surge, 'lowpass', 124))
  const wastegate = band(output, 2840, 0.91)
  const flutterJet = band(output, 5780, 0.66)
  const spool = gain(output)
  const turbo = tone(spool, 1220)
  noise(filter(gain(turbo.detune, 319), 'lowpass', 85))
  const breath = band(output, 3340, 1.88)
  const whine = gain(vibration)
  const gear = tone(whine, 780, 'triangle')
  flutter.connect(gear.detune)
  const recovery = gain(vibration)
  const motor = tone(recovery, 460)
  noise(filter(gain(motor.detune, 137), 'lowpass', 118))
  let previous = 0,
    open = 0,
    lastShift = -1,
    lastLift = -1,
    lastFrame = 0
  function update(car, input, now, fresh) {
    const speed = unit(car.v / 94)
    const [collector, runners, boost] = profile[car.driver] ?? neutral
    const rpm = engineSpeed(car)
    const playbackRate = rpm / bank.rpm
    const rev = unit((rpm - 3900) / 9600)
    const brake = unit(car.brake || 0)
    const running = !car.wrecked && !car.repair && !car.pitService
    const gas = running ? unit(car.throttle ?? input.gas) * (1 - brake) : 0
    const blip = car.shiftTime < 0 ? Math.sin(Math.PI * unit(-car.shiftTime / 0.12)) : 0
    const load = Math.max(gas, blip * 0.88)
    if (fresh) {
      previous = car.gear
      open = gas
      lastShift = lastLift = -1
      cut.gain.cancelScheduledValues(now)
      cut.gain.setValueAtTime(1, now)
    }
    if (running && previous && car.gear !== previous && now - lastShift > 0.07) {
      lastShift = now
      const up = car.gear > previous
      cut.gain.cancelScheduledValues(now)
      cut.gain.setTargetAtTime(up ? 0.115 : 0.62, now, 0.005)
      cut.gain.setTargetAtTime(1, now + (up ? 0.053 : 0.025), 0.016)
      hit(bank.clunk, 0.88 * (0.52 + 0.48 * rev), up ? 1.32 : 1.03)
      if (up && gas > 0.35) hit(bank.pop, 0.55 * load, 0.92 + 0.19 * speed, 0.11, 0.038)
      if (!up && rev > 0.3) hit(bank.snap, 0.245 * rev, 0.79 + 0.042 * car.gear, -0.14, 0.05)
    }
    // Store a slowly falling torque envelope to detect an actual lift,
    // independent of how many render frames were delivered in between.
    if (running && open - gas > 0.42 && rev > 0.3 && now - lastLift > 0.34) {
      lastLift = now
      const level = open * rev
      hit(bank.pop, 0.52 * level, 0.81 + 0.17 * rev, -0.12, 0.026)
      hit(bank.debris, 0.21 * level, 1.47, 0.18, 0.067)
      if (rev > 0.66) hit(bank.pop, 0.26 * level, 1.08, 0.09, 0.124)
    }
    previous = car.gear
    open = Math.max(gas, open * Math.exp(-3.46 * (now - lastFrame)))
    lastFrame = now
    const free = car.start && car.start !== 'away'
    // Distinguish the slower cuts at the pit speed cap from the high-RPM
    // limiter. Entering the lane below the cap leaves ignition untouched.
    const pitCut = car.inPits && car.limiting && running
    const limiting = pitCut || car.limiter || (free && gas > 0.975 && rev > 0.9)
    const energy = 0.52 + 0.48 * Math.max(load, speed, 0.7 * rev)
    const power = car.repair ? 0.11 : car.wrecked ? 0.19 : energy
    glide(output.gain, power, 0.066)
    glide(vibration.gain, power, 0.047)
    glide(limiterBeat.frequency, pitCut ? 10.5 : 16.3, 0.019)
    glide(pitPulse.gain, pitCut ? 0.125 : 0, 0.021)
    glide(pitDrift.gain, pitCut ? 13 : 0, 0.023)
    glide(ignition.gain, limiting ? 0.6 : 1, 0.009)
    glide(limit.gain, limiting ? 0.51 : 0, 0.013)
    glide(exhaust.playbackRate, playbackRate, 0.016)
    glide(intake.playbackRate, playbackRate, 0.016)
    glide(block.playbackRate, playbackRate, 0.019)
    glide(body.gain, 0.287 + 0.15 * rev + 0.277 * load)
    glide(mounts.frequency, (159 + 182 * rev) * runners)
    glide(flutter.gain, 513 - 282 * rev + 94 * (1 - load))
    glide(surge.gain, 1.45 + 1.72 * load + 0.79 * rev)
    glide(exhaustLevel.gain, 0.174 + 0.099 * rev + 0.295 * load)
    glide(intakeLevel.gain, 0.156 + 0.143 * rev + 0.216 * load)
    glide(bore.frequency, (1250 + rev * 1700 + load * 3350) * collector, 0.029)
    glide(throat.frequency, (715 + rev * 920 + load * 960) * runners, 0.039)
    const vent = now - lastLift < 0.19 ? Math.exp((lastLift - now) * 6.4) : 0
    const shift = Math.abs(car.shiftTime || 0) * 8
    glide(wastegate.level, 0.454 * vent + 0.349 * shift, 0.017)
    glide(flutterJet.level, 0.026 * rev + 0.13 * load + 0.28 * shift, 0.023)
    glide(compression.level, 0.094 + 0.18 * rev + 0.175 * load)
    glide(compression.hz, 305 + 260 * rev, 0.091)
    glide(rasp.level, 0.089 + 0.267 * load + 0.086 * rev)
    glide(rasp.hz, (1320 + 1330 * load + 720 * rev) * collector)
    glide(turbo.frequency, 1050 + 538 * rev + 1180 * rev * load, 0.156)
    glide(spool.gain, (0.012 + 0.034 * load) * rev * boost, 0.091)
    glide(breath.level, 0.066 * rev * load + (now - lastLift < 0.134 ? 0.168 * rev : 0), 0.032)
    glide(gear.frequency, Math.max(124, rpm * (0.119 + car.gear * 0.0028)), 0.025)
    glide(whine.gain, 0.061 * Math.sqrt(speed) * (1.25 - 0.52 * load))
    glide(motor.frequency, 375 + speed * 2150, 0.032)
    glide(recovery.gain, (0.012 * gas + 0.049 * brake) * speed)
  }
  return update
}

function roadSound(graph) {
  const { bank, gain, pan, loop, noise, band, glide, track, hit, tone, filter } = graph
  // Air buffets the helmet less in a slipstream. The windward ear takes
  // more pressure as the car starts to slide.
  const visor = gain(track, 1)
  noise(filter(gain(visor.gain, 5.2), 'lowpass', 19))
  const wind = [band(visor, 382, 0.67, -0.88), band(visor, 452, 0.72, 0.88)]
  const roll = band(graph.chassis, 189, 0.93)
  const shoulders = band(track, 720, 0.83)
  const dirt = band(track, 2300, 1.12)
  const rub = pan(track)
  const slide = band(rub, 1270, 2.27)
  const squeal = gain(rub),
    tyre = tone(squeal, 900)
  noise(filter(gain(tyre.detune, 1296), 'lowpass', 364))
  const scrub = band(rub, 2420, 1.13)
  const bump = gain(graph.chassis)
  const kerb = loop(bump, bank.kerb)
  const flatSide = pan(track)
  const slap = gain(flatSide)
  const puncture = loop(slap, bank.flat)
  const scrape = band(flatSide, 1550, 1.12)
  const stones = gain(track)
  const scatter = loop(stones, bank.stones)
  let lastHit = 0,
    strength = 0,
    brokenParts = 0,
    lastCrash = -1

  return function update(car, now, fresh) {
    const speed = unit(car.v / 94),
      rolling = unit(car.v / 9)
    const { surface, damage, wheelSlip } = car
    const grass = surface === 'grass',
      gravel = surface === 'gravel',
      paint = surface === 'paint'
    const dirtSpeed = gravel || grass ? rolling * (0.32 + 0.68 * speed) : 0
    const rumble = unit(Math.max(car.kerb || 0, surface === 'kerb' ? 0.68 : 0)) * rolling
    const spin = unit(car.spin) * rolling
    const locked = unit(car.lockup) * rolling
    const skid = unit(car.skid) * rolling
    const tyreLevel = Math.max(0.72 * skid, spin, locked)
    const left = Math.abs(wheelSlip[0]) + Math.abs(wheelSlip[2])
    const right = Math.abs(wheelSlip[1]) + Math.abs(wheelSlip[3])
    glide(rub.pan, Math.tanh(right - left) * 0.66, 0.027)
    glide(slide.hz, 960 + 440 * locked + 280 * skid + 126 * speed)
    glide(slide.level, (0.25 * skid + 0.21 * spin + 0.39 * locked) * (gravel ? 0.23 : 1))
    glide(tyre.frequency, 723 + 266 * locked + 138 * speed - 107 * spin, 0.054)
    glide(squeal.gain, (0.026 * tyreLevel + 0.056 * locked) * (grass || gravel ? 0.12 : 1), 0.035)
    glide(scrub.level, 0.16 * tyreLevel + 0.099 * spin)
    glide(bump.gain, 0.62 * rumble, 0.023)
    glide(kerb.playbackRate, Math.max(0.17, car.v / (1.76 * bank.contactsPerSecond)), 0.03)
    glide(shoulders.level, dirtSpeed * (grass ? 0.65 : 0.46) + 0.27 * rumble, 0.034)
    glide(dirt.level, dirtSpeed * (gravel ? 0.39 : 0.043), 0.024)
    glide(scatter.playbackRate, 0.7 + speed * 0.72, 0.072)
    glide(stones.gain, gravel ? dirtSpeed * 0.89 : 0, 0.021)
    glide(roll.level, rolling * (0.086 + speed * 0.28) * (paint ? 0.57 : 1) + 0.31 * rumble)
    glide(roll.hz, 111 + speed * 176 + (paint ? 108 : 0))
    const air = (0.075 * speed + 0.396 * speed ** 2) * (1 - 0.34 * unit(car.draft))
    const slip = 0.42 * Math.tanh(car.slip * 5)
    glide(wind[0].level, air * (1 - slip), 0.095)
    glide(wind[1].level, air * (1 + slip), 0.095)

    let side = 0,
      count = 0,
      snapped = 0
    for (let i = 0; i < 4; i++) {
      if (damage[TYRE + i] >= flat) {
        count++
        side += i % 2 ? 1 : -1
      }
      if (damage[ARM + i] >= 1) snapped++
    }
    const broken = snapped + Number(damage[0] >= 1) + Number(damage[1] >= 1) + Number(damage[2] >= 1)
    const hitSide = car.hitSide * 0.71
    if (fresh) {
      lastHit = car.hits
      strength = car.impact
      brokenParts = broken
      lastCrash = -1
    }
    if (
      !car.repair &&
      now - lastCrash > 0.074 &&
      (car.impact > strength + 0.1 || (car.hits !== lastHit && car.impact > 0.15))
    ) {
      lastCrash = now
      const weight = Math.sqrt(car.impact)
      hit(bank.impact, 1.36 * weight, 0.98 - 0.19 * weight, hitSide * 0.38)
      hit(bank.snap, 0.78 * weight, 1.23 - 0.44 * weight, hitSide)
      if (car.impact > 0.33) hit(bank.debris, 0.54 * weight, 0.82, hitSide, 0.045)
    }
    if (broken > brokenParts) {
      hit(bank.snap, 0.75, 1.21, hitSide, 0.036)
      hit(bank.debris, 0.69, 0.75, -hitSide * 0.5, 0.14)
    }
    brokenParts = broken
    strength = car.impact
    lastHit = car.hits
    glide(flatSide.pan, count ? Math.tanh(side) * 0.72 : hitSide)
    glide(puncture.playbackRate, Math.max(0.08, car.v / (2.17 * bank.contactsPerSecond)), 0.023)
    glide(slap.gain, count && !car.repair ? 0.57 * unit(car.v / 4) : 0, 0.021)
    glide(scrape.hz, 550 + 1730 * speed)
    glide(scrape.level, rolling * (snapped ? 0.32 : car.off ? 0.31 * car.impact : 0), 0.036)
  }
}

function opponents(graph) {
  const { bank, gain, pan, loop, glide, track, filter } = graph
  const slots = Array.from({ length: 3 }, (_, index) => {
    // A passing rival reaches the closer ear first. Keep each ear's path
    // independent, with a maximum interaural delay of 620 microseconds.
    const ears = [-1, 1].map((side) => {
      const offset = graph.delay(pan(track, side), 0.00031)
      return { side, offset, amplitude: gain(offset) }
    })
    const level = gain(ears[0].amplitude)
    level.connect(ears[1].amplitude)
    const low = filter(level, 'lowpass', 2300)
    return { ears, level, low, engine: loop(low, bank.exhaust, 0.131 * (index + 1)), id: null }
  })
  // Use each car's instantaneous velocity along the line between driver and
  // rival. A car departing through the mirrors drops in pitch after the pass.
  return function update(car, cars, circuit) {
    const { LENGTH, wrap, locate } = circuit.track
    const origin = locate(car.s, car.d)
    const heading = origin.angle + car.hdg
    const moving = heading + car.slip
    const nearby = []
    for (const other of cars) {
      if (other.i === car.i || other.finish || other.repair || other.ghost) continue
      const gap = wrap(other.s - car.s + LENGTH * 0.5) - LENGTH * 0.5
      if (Math.abs(gap) > 115) continue
      const p = locate(other.s, other.d),
        dx = p.x - origin.x,
        dz = p.z - origin.z
      const range = Math.max(1, Math.hypot(dx, dz))
      if (range >= 83) continue
      const direction = p.angle + other.hdg + other.slip
      const radial = (speed, a) => (speed * (dx * Math.sin(a) - dz * Math.cos(a))) / range
      const doppler = (343 + radial(car.v, moving)) / (343 + radial(other.v, direction))
      const across = dx * Math.cos(heading) + dz * Math.sin(heading)
      const pitch = engineSpeed(other) / bank.rpm
      const [collector] = profile[other.driver] ?? neutral
      const volume = other.wrecked ? 0.18 : 0.57 + 0.29 * other.throttle
      const facing = radial(1, heading)
      const id = other.i
      const score = range * (slots.some((slot) => slot.id === id) ? 0.85 : 1)
      nearby.push({ id, range, volume, across, facing, rate: pitch * doppler, collector, score })
    }
    const voices = nearby.sort((a, b) => a.score - b.score).slice(0, slots.length)
    for (const slot of slots) {
      if (!voices.some((v) => v.id === slot.id)) {
        slot.id = null
        glide(slot.level.gain, 0, 0.058)
      }
    }
    for (const voice of voices) {
      const slot = slots.find((s) => s.id === voice.id) || slots.find((s) => s.id === null)
      const { range, across, facing, id, rate, volume, collector } = voice
      const fresh = slot.id === null
      slot.id = id
      const distance = (1 - range / 83) / (1 + 0.074 * range)
      const lateral = Math.tanh(across / (1.44 + 0.127 * range))
      for (const ear of slot.ears) {
        const near = lateral * ear.side
        glide(ear.offset.delayTime, 0.00031 * (1 - near), 0.018)
        glide(ear.amplitude.gain, Math.sqrt(0.5 + 0.444 * near), 0.028)
      }
      glide(slot.low.frequency, (1200 + 4100 * distance) * collector * (0.93 + 0.15 * facing), 0.056)
      glide(slot.engine.playbackRate, rate, fresh ? 0.008 : 0.024)
      glide(slot.level.gain, 0.51 * volume * distance, fresh ? 0.09 : 0.044)
    }
  }
}

function pitCrew({ bank, hit }) {
  // Stagger both sides and axles slightly. The rear tools are quieter
  // behind the seat, each spinning at a slightly different rate.
  function wheels(buffer, direction) {
    hit(buffer, 0.61, 1.06, -0.83 * direction)
    hit(buffer, 0.58, 0.98, 0.78 * direction, 0.023)
    hit(buffer, 0.39, 1.12, 0.59 * direction, 0.041)
    hit(buffer, 0.36, 1.03, -0.53 * direction, 0.065)
  }
  let elapsed = -1,
    released = false
  return function update(car, fresh) {
    if (!car.inPits) {
      elapsed = -1
      released = false
      return
    }
    // A single acknowledgement once the box actually releases the car.
    // A predicted countdown reaching zero cannot trigger this early.
    if (car.pitServed && !car.pitWaiting) {
      if (!fresh && !released && elapsed >= 0) hit(bank.clear, 0.123)
      released = true
    }
    if (released || !car.pitService || !car.pitTotal) return
    const t = car.pitTotal - car.pitService
    if (t <= elapsed) return
    // Network reconciliation can add time back onto the clock. Advance
    // only past new cues, and skip stale ones when rejoining mid-service.
    const previous = Math.max(elapsed, t - (fresh ? 0.03 : 0.25))
    elapsed = t
    const crossed = (cue) => previous < cue && cue <= t
    if (crossed(0.12)) {
      hit(bank.jack, 0.93, 1.16)
      hit(bank.clunk, 0.51, 1.6, 0.23, 0.064)
    }
    if (crossed(0.24)) wheels(bank.remove, 1)
    if (crossed(0.72)) hit(bank.clunk, 0.24, 0.89, 0.42)
    if (crossed(1.61)) hit(bank.clunk, 0.31, 0.82, -0.37)
    if (crossed(1.78)) wheels(bank.tighten, -1)
    if (car.pitTotal > 5 && crossed(5.64)) {
      hit(bank.snap, 0.44, 0.93, -0.18)
      hit(bank.clunk, 0.63, 1.29, 0.22, 0.052)
    }
    if (crossed(car.pitTotal - 0.42)) {
      hit(bank.clunk, 0.55, 1.37, -0.16)
      hit(bank.jack, 1.17, 0.87, 0, 0.045)
    }
  }
}

export function createMix(ctx, muted = false, initialCircuit = defaultCircuit) {
  const graph = audioGraph(ctx, muted)
  const drive = powerUnit(graph),
    road = roadSound(graph),
    rivals = opponents(graph),
    crew = pitCrew(graph)
  // The two main seating banks are on the driver's left. Blend many
  // distant voices into a low bed underneath the much louder power unit.
  const gallery = graph.pan(graph.track, -0.58)
  const voices = graph.band(gallery, 581, 2.8)
  const applause = graph.band(gallery, 1540, 1.38)
  let fresh = true
  function update(car, cars, input, circuit = initialCircuit) {
    const { LENGTH, wrap } = circuit.track
    if (fresh) graph.open()
    const now = ctx.currentTime
    drive(car, input, now, fresh)
    road(car, now, fresh)
    rivals(car, cars, circuit)
    crew(car, fresh)
    fresh = false
    // The main grandstand straddles the timing line, with a second stretch
    // along the back straight. Keep a quiet outdoor return everywhere else.
    const s = wrap(car.s)
    const finish = s > LENGTH * 0.5 ? s - LENGTH : s
    const stands = Math.max(
      0,
      ...circuit.crowdRanges.map(([start, end, relative]) => inRange(relative ? s : finish, start, end)),
    )
    graph.space(0.012 + stands * 0.173, car.inPits)
    const crowd = stands * 0.56 * (1 - 0.51 * unit(car.v / 91))
    const swell = 0.74 + 0.18 * Math.sin(now * 2.61) + 0.08 * Math.sin(now * 7.85)
    graph.glide(voices.level, crowd * swell * 0.29, 0.135)
    graph.glide(applause.level, crowd * (1.28 - swell) * 0.154, 0.072)
  }
  function stop() {
    graph.close()
    fresh = true
  }
  return { ctx, update, stop, mute: graph.mute }
}

let engine,
  muted = false,
  racing = false,
  circuit = defaultCircuit,
  idleTimer
function rest() {
  clearTimeout(idleTimer)
  if (!engine || (racing && !muted)) return
  // Allow the master fade and any impact tails to drain before parking the
  // entire graph. A muted or paused game should not keep synthesising audio.
  idleTimer = setTimeout(() => {
    if ((!racing || muted) && engine.ctx.state === 'running') engine.ctx.suspend().catch(() => {})
  }, 1000)
}
function wake() {
  clearTimeout(idleTimer)
  if (!muted && engine.ctx.state !== 'running') engine.ctx.resume().catch(() => {})
}
function stop() {
  if (!racing) return
  racing = false
  engine?.stop()
  rest()
}
export const sound = {
  setCircuit(next) {
    circuit = next
  },
  unlock() {
    const Context = globalThis.AudioContext || globalThis.webkitAudioContext
    if (!Context) return
    try {
      if (!engine || engine.ctx.state === 'closed')
        engine = createMix(new Context({ latencyHint: 'interactive' }), muted)
      wake()
      rest()
    } catch {
      // A device can refuse an audio session. Driving remains available.
    }
  },
  mute(enabled) {
    muted = enabled
    if (!engine) return
    engine.mute(enabled)
    if (muted) engine.stop()
    else if (racing) wake()
    rest()
  },
  update(car, cars, input) {
    if (!car || car.finish) return stop()
    if (!engine) return
    if (!racing) {
      racing = true
      if (!muted) wake()
    }
    if (!muted) engine.update(car, cars, input, circuit)
  },
  stop,
}
