// Metres, seconds and radians. Positive lateral quantities point right.
// The browser, bots and server share this model. Forces are divided by mass.
import { ARM, FLOOR, REAR_WING, TYRE, flat, undamaged } from './damage.js'
import { createPitDrive } from './pit-drive.js'
import { createContact } from './contact.js'
import { defaultCircuit } from '../circuits/registry.js'
import { defaultBias } from '../race/roster.js'
import { difficulties, unassisted, validDifficulty } from '../race/difficulty.js'
import { transmission } from './transmission.js'
export { gearInfo, engineSpeed } from './transmission.js'

export function createSimulation(circuit) {
  const { LENGTH, locate, sample, surfaceAt, wrap } = circuit.track
  const { arc, racingLine } = circuit.line
  const { ENTRY, FAST_LANE, EXIT, PIT_IN, PIT_OUT, PIT_SPEED, pitAsphalt, pitCrossing, pitStation } =
    circuit.pitlane
  const pitDrive = createPitDrive(circuit)
  const { carLength, lateralExtent, rails, collisions } = createContact(circuit)

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
  const unit = (v) => clamp(v, 0, 1)
  const angle = (v) => Math.atan2(Math.sin(v), Math.cos(v))
  const smooth = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-dt * rate))
  const wheelbase = 3.6,
    frontWeight = 0.46
  const mechanical = 16.9,
    aero = 0.0045
  // Reference apex speed below the absolute dry limit.
  function cornerSpeed(radius) {
    return Math.min(92, Math.sqrt((0.76 * mechanical) / Math.max(0.0001, 1 / radius - 0.76 * aero)))
  }
  const baseBrake = 10.35,
    aeroBrake = 0.00465
  function brakeDistance(v, target) {
    return Math.max(
      0,
      Math.log((baseBrake + aeroBrake * v * v) / (baseBrake + aeroBrake * target * target)) / (2 * aeroBrake),
    )
  }
  // Invert the same speed-dependent braking distance for a slower car ahead.
  function approachSpeed(room, target) {
    // Inside the buffer, shed another 1 m/s per metre too close.
    if (room < 0) return target + room
    return Math.sqrt(target ** 2 + (target ** 2 + baseBrake / aeroBrake) * Math.expm1(2 * aeroBrake * room))
  }

  function restore(car, d) {
    // Recovery puts the car back on the circuit, even after a pit entry.
    if (car.pitEntry) car.pitEntry = false
    if (car.autoBrake) car.autoBrake = false
    Object.assign(car, {
      v: 0,
      gear: 1,
      shiftTime: 0,
      limiter: false,
      d,
      hdg: 0,
      yaw: 0,
      slip: 0,
      steer: 0,
      brake: 0,
      throttle: 0,
      rev: 0,
      draft: 0,
      off: false,
      surface: 'asphalt',
      rough: 0,
      skid: 0,
      impact: 0,
      spin: 0,
      lockup: 0,
      ax: 0,
      ay: 0,
      kerb: 0,
      heat: 0,
      wheelSlip: [0, 0, 0, 0],
      surfaceHeat: [0, 0, 0, 0],
      tyreWear: [0, 0, 0, 0],
      brakeHeat: 0,
      wear: 0,
      damage: undamaged(),
      wrecked: false,
      repair: 0,
      inPits: false,
      limiting: false,
      pitSpeeding: false,
      pitServed: false,
      pitJoin: null,
      pitExit: null,
      pitWaiting: false,
      pitHandover: 0,
      pitApproach: 0,
      pitTotal: 0,
      pitService: 0,
      ghost: 0,
      hitSide: 0,
      hitEnd: 0,
    })
    return car
  }
  function makeCar(i) {
    return restore(
      { i, s: -5 - i * 7, setup: 0, bias: defaultBias, manual: false, hits: 0 },
      i % 2 ? 2.65 : -2.65,
    )
  }
  function resetCar(car) {
    // Recovery never awards distance, clears a penalty or rewinds lap state.
    return restore(car, car.d < 0 ? -3.3 : 3.3)
  }

  // Speed-sensitive steering rack shared by all drivers. Ackermann wheel
  // angles are rendered separately. A twitch on the straight must not instantly
  // move the rack to the lock used in the final hairpin.
  const lock = (v) => Math.min(0.515, 0.025 + 88 / (v * v + 123))
  function tyre(slip) {
    const a = Math.abs(slip)
    return a <= 1 ? slip * (2 - a) : Math.sign(slip) * (0.71 + 0.29 / (1 + (a - 1) ** 2))
  }

  // Extra drive at the loaded outside rear rotates the car further into
  // the turn. As rear slip builds from 40% to 55% of the peak angle, trim
  // that wheel's drive limit towards the inside/outside load ratio.
  function rearDriveShare(slip, loadGain) {
    if (loadGain <= 0) return 1
    const ratio = (1 - loadGain) / (1 + loadGain)
    const t = unit((Math.abs(slip) - 0.4) / 0.15)
    return 1 + (ratio - 1) * t * t * (3 - 2 * t)
  }

  // Tarmac, kerb and run-off coefficients. A split surface under braking
  // creates a real yaw moment through unequal longitudinal tyre force.
  const surfaces = {
    asphalt: { grip: 1, roll: 0, drag: 0, rough: 0 },
    kerb: { grip: 0.91, roll: 0.15, drag: 0.014, rough: 0.38 },
    paint: { grip: 0.86, roll: 0.2, drag: 0.024, rough: 0.05 },
    grass: { grip: 0.43, roll: 1.09, drag: 0.101, rough: 0.52 },
    gravel: { grip: 0.49, roll: 1.92, drag: 0.184, rough: 1 },
  }
  // Share the contact position with track-limit checks and wheel spray.
  function wheelSurface(c, i, ca = Math.cos(c.hdg), sa = Math.sin(c.hdg)) {
    const along = i < 2 ? 1.78 : -1.82
    const across = (i % 2 ? 1 : -1) * (i < 2 ? 0.833 : 0.804)
    const s = c.s + along * ca - across * sa
    const d = c.d + across * ca + along * sa
    return pitAsphalt(s, d) ? 'asphalt' : surfaceAt(sample(s), d)
  }
  function outsideTrack(c) {
    if (Math.abs(c.d) < sample(c.s).width - 0.3) return false
    const ca = Math.cos(c.hdg),
      sa = Math.sin(c.hdg)
    for (let i = 0; i < 4; i++) if (wheelSurface(c, i, ca, sa) === 'asphalt') return false
    return true
  }
  // Four contact patches share vertical load. Longitudinal load transfer
  // responds to braking and drive, lateral transfer unloads the inside tyres.
  // A tyre that is heavily loaded has a lower coefficient of friction.
  function forces(c, v, dt, engine, wing, brakeDemand, driving, af, ar, section, assists) {
    const abs = assists === 'beginner'
    const intermediate = assists === 'intermediate'
    const d = c.damage
    const floor = 1 - 0.47 * d[FLOOR]
    const down = aero * v * v * (1 + 0.16 * wing) * floor
    const airFront = down * 0.455 * (1 - 0.365 * (d[0] + d[1])) * (1 - c.draft * 0.18)
    const airRear = down * 0.545 * (1 - 0.74 * d[REAR_WING])
    const friction = mechanical
    const grip = friction + airFront + airRear
    const transfer = clamp(-c.ax * 0.11, -friction * 0.14, grip * 0.146)
    const frontLoad = friction * frontWeight + airFront + transfer
    const roll = clamp(c.ay / grip, -1, 1) * 0.33
    const bias = (c.bias ?? defaultBias) * 0.01
    // Signed longitudinal slip by corner, FL FR RL RR. Never mutate a
    // snapshot array in place while the browser predicts between packets.
    const wheelSlip = [],
      surfaceHeat = [],
      tyreWear = []
    let fx = 0,
      fyf = 0,
      fyr = 0,
      twist = 0,
      spin = 0,
      lockup = 0,
      braking = 0,
      drag = 0
    let worst = 0,
      kerb = 0,
      rough = 0
    c.surface = 'asphalt'
    const edge = Math.abs(c.d) > section.width - 2.42
    const ca = Math.cos(c.hdg),
      sa = Math.sin(c.hdg)
    for (let i = 0; i < 4; i++) {
      const front = i < 2,
        side = i % 2 ? 1 : -1
      const split = (front ? frontLoad : grip - frontLoad) * 0.5
      const load = split * (1 - side * roll)
      const ground = edge ? wheelSurface(c, i, ca, sa) : 'asphalt'
      const road = surfaces[ground]
      if (road.drag > worst) {
        worst = road.drag
        c.surface = ground
      }
      if (ground === 'kerb') kerb += 0.5
      rough += road.rough * 0.25
      const arm = d[ARM + i],
        rubber = d[TYRE + i],
        puncture = rubber >= flat
      const temperature = c.surfaceHeat[i],
        wear = c.tyreWear[i]
      const compound = 1 - 0.15 * wear - 0.09 * temperature ** 2
      const condition = compound * (1 - 0.53 * arm) * (puncture ? 0.22 : 1 - rubber * 0.43)
      const capacity = Math.max(0.01, load * (1 + 0.085 * side * roll) * road.grip * condition)
      const toe = side * arm * (front ? 1.52 : 0.93)
      const slip = (front ? af : ar) + toe
      const requested = tyre(slip)
      // Reserve grip for cornering at each tyre. The unloaded inside rear
      // can reach its limit well before the outside rear on a corner exit.
      const brakeLimit = capacity * (0.72 + 0.135 * unit((v - 42) / 35))
      let brake = brakeDemand * (front ? bias : 1 - bias) * 0.5
      let power = front ? 0 : engine * 0.5
      if (abs || (intermediate && power > 0)) {
        // Past peak slip the tyre produces less lateral force. Keep the
        // reserve at its peak until the rear hooks up again.
        const cornering = intermediate && Math.abs(slip) > 1 ? 1 : requested
        let available = Math.sqrt(1 - 0.92 * cornering ** 2)
        if (abs) brake = Math.min(brake, brakeLimit * available)
        else available *= rearDriveShare(slip, -side * roll)
        power = Math.min(power, capacity * available)
      }
      const demand = power - brake
      // At the limit both forces saturate together. Driven wheels lose
      // longitudinal bite progressively as lateral slip increases.
      const share = power > 0 ? 0.87 : 0.34
      const limit = demand < 0 ? brakeLimit : capacity
      const usage = Math.min(Math.abs(demand) / limit, Math.sqrt(1 - share * requested ** 2))
      const lock = unit((brake / limit - 1.025) * 5.4) * unit((v - 2) / 7)
      const spinning = unit((power / capacity - 1.04) * 1.92)
      const previous = c.wheelSlip[i]
      const target = puncture ? 0 : spinning - lock
      const onset = Math.abs(target) > Math.abs(previous)
      const longitudinalSlip = smooth(previous, target, onset ? 10 : 18, dt)
      wheelSlip.push(longitudinalSlip)
      const slide = Math.abs(longitudinalSlip)
      // Lateral scrub, wheelspin and locked braking heat the individual
      // tread. Heat dissipates with airflow, abrasion stays until service.
      const scrub = unit((Math.abs(slip) - 0.72) * 1.25) * unit((v - 9) / 8)
      const work = Math.max(slide, scrub) ** 2
      surfaceHeat.push(
        unit(
          temperature + dt * (work * 0.32 + Math.abs(requested) * 0.016 - (0.05 + 0.001 * v) * temperature),
        ),
      )
      tyreWear.push(
        unit(
          wear +
            dt *
              v *
              (0.000027 +
                0.000012 * Math.abs(requested) +
                work * (longitudinalSlip < -0.5 ? 0.00024 : 0.00011)),
        ),
      )
      const longitudinal = Math.sign(demand) * usage * limit * (1 - 0.19 * slide)
      // Ease gravel resistance under drive only. Blend back to the full
      // rolling load by 10 m/s, leaving the trap's speed-dependent drag intact.
      let resistance = road.roll
      if (ground === 'gravel' && driving) {
        const drive = unit((engine - brakeDemand) / 6)
        const lowSpeed = unit(1 - (v / 10) ** 2)
        resistance *= 1 - (drive * lowSpeed ** 2) / 3
      }
      const rolling =
        (puncture ? 1.1 + v * 0.075 : rubber * 0.35 + 0.55 * arm) +
        0.25 * (resistance * unit(v / 3) + v * road.drag)
      drag += rolling
      twist += side * (rolling - longitudinal) * 0.81
      fx += longitudinal
      braking += Math.max(0, -longitudinal)
      // Combined slip: hard braking removes turn-in, too much throttle makes
      // the rear step out. The tyre still generates a little sliding force.
      const lateral = Math.sqrt(Math.max(0.038, 1 - (0.96 * usage) ** 2)) * (1 - 0.49 * slide)
      const force = capacity * clamp(requested, -lateral, lateral)
      if (front) fyf += force
      else fyr += force * 1.065
      spin = Math.max(spin, longitudinalSlip)
      lockup = Math.max(lockup, -longitudinalSlip)
    }
    c.kerb = unit(kerb) * unit(v / 23)
    c.rough = rough * unit(v / 23)
    c.wheelSlip = wheelSlip
    c.surfaceHeat = surfaceHeat
    c.tyreWear = tyreWear
    c.heat = Math.max(...surfaceHeat)
    c.wear = Math.max(...tyreWear)
    c.spin = spin
    c.lockup = lockup
    c.brakeHeat = unit(c.brakeHeat + dt * ((braking * v) / 3100 - c.brakeHeat * (0.09 + 0.0028 * v)))
    return { fx: fx - drag, fyf, fyr, twist }
  }

  function step(c, input, dt, session, trafficAge = 0) {
    if (c.inPits && !c.wrecked)
      return pitDrive(c, session?.phase === 'qualifying' ? [] : session?.cars || [], dt)
    if (c.pitHandover) c.pitHandover = Math.max(0, c.pitHandover - dt)
    const hard = unassisted(session?.difficulty, c)
    const assists = c.bot || c.wrecked ? undefined : session?.difficulty
    if (assists === 'beginner') input = assistedInput(c, input, dt, session, trafficAge)
    const v = c.v,
      v2 = v * v,
      d = c.damage
    c.impact = Math.max(0, c.impact - dt * 2.45)
    c.ghost = Math.max(0, c.ghost - dt)
    c.rev *= Math.exp(-dt * 3.75)
    const gas = c.wrecked ? 0 : unit(input.gas)
    c.throttle = smooth(c.throttle, gas, gas > c.throttle ? 14 : 28, dt)
    c.brake = smooth(c.brake, c.wrecked ? 1 : unit(input.brake), input.brake > c.brake ? 29 : 23, dt)
    const target = clamp(input.steer, -1, 1) * lock(v)
    const rate = target === 0 ? 13.2 : target * c.steer < 0 ? 11.8 : 8.1
    c.steer = smooth(c.steer, target, rate, dt)
    const steer = c.steer + 0.043 * (d[ARM + 1] - d[ARM]) + 0.007 * (d[TYRE + 1] - d[TYRE])
    const p = sample(c.s)
    const wing = c.setup === 1 ? 1 : c.setup === 2 ? -1 : 0
    const { torque, overrun } = transmission(c, input.shift, dt)
    const startTorque = unit(1 - v / 11)
    const engine =
      Math.min(10.6 + v * 0.072, 915 / Math.max(1, v)) *
      c.throttle *
      torque *
      (1 - c.brake) *
      (1 - 0.32 * startTorque + 0.65 * c.rev * startTorque)
    const drag =
      0.39 +
      v2 * 0.00114 * (1 + 0.115 * wing + 0.12 * d[FLOOR]) * (1 - 0.23 * c.draft) +
      (1 - c.throttle) * (1 - c.brake) * Math.min(v * 0.096, 1.55) * overrun
    // Brake-by-wire curve. At high speed downforce supports a high initial
    // pressure. As velocity falls, easing off prevents a locked front axle.
    const brakeDemand = (14.5 + 0.00391 * v2) * (1 + 0.052 * wing) * c.brake
    const u = Math.max(10, v * Math.cos(c.slip)),
      w = v * Math.sin(c.slip)
    const a = wheelbase * (1 - frontWeight),
      r = wheelbase * frontWeight
    const af = (steer - Math.atan2(w + a * c.yaw, u)) / 0.112
    const ar = -Math.atan2(w - r * c.yaw, u) / 0.105
    // Lifting or touching the brake ends the gravel relief even while torque decays.
    const driving = !hard && gas > 0 && !input.brake
    const { fx, fyf, fyr, twist } = forces(c, v, dt, engine, wing, brakeDemand, driving, af, ar, p, assists)
    const front = fyf * Math.cos(steer)
    const ax = fx - fyf * Math.sin(steer),
      ay = front + fyr
    const climb = 9.81 * (sample(c.s + 2).y - p.y) * 0.5 * Math.cos(c.hdg + c.slip)
    const accel = ax * Math.cos(c.slip) + ay * Math.sin(c.slip) - drag - climb
    const yawRate = c.yaw + ((a * front - r * fyr + twist) / 1.95) * dt
    const slipRate = (ay * Math.cos(c.slip) - ax * Math.sin(c.slip)) / Math.max(10, v) - c.yaw
    // Blend to kinematic steering at parking speeds to avoid division by zero.
    const dynamic = unit((v - 10) / 7)
    const tangent = Math.tan(steer)
    let yaw = clamp(dynamic * yawRate + ((1 - dynamic) * v * tangent) / wheelbase, -3, 3)
    let slip =
      dynamic * (c.slip + slipRate * dt) + (1 - dynamic) * Math.atan(frontWeight * tangent) * unit(v / 2)
    // Beginner stability control, like a yaw-control system braking single
    // wheels. Once the rear slides it removes rotation beyond what the front
    // wheels ask for. It never turns the wheels or adds rotation.
    if (assists === 'beginner') {
      const rear = slip - (yaw * wheelbase * frontWeight) / Math.max(10, v)
      const sliding = unit((v - 12) / 4) * unit((Math.abs(rear) - 0.04) * 20)
      const excess = yaw - (v * tangent) / (wheelbase + 0.0008 * v2)
      if (excess * yaw > 0) {
        const hold = 1 - Math.exp(-dt * stability * sliding)
        yaw -= excess * hold
        slip *= 1 - hold * 0.5
      }
    } else if (assists === 'intermediate' && !c.impact) {
      // Slip is travel direction minus heading. Damp yaw only when it
      // swings the tail farther out, leaving corrective rotation alone.
      // Allow 3.7° of body slip, rising to 6.6° in fast sweepers. Ramp up
      // the damping over the next 0.08 rad, even with both pedals released.
      const onset = 0.065 + 0.05 * unit((v - 30) / 15)
      const sliding = unit((-Math.sign(yaw) * slip - onset) / 0.08)
      yaw *= Math.exp(-dt * 16 * dynamic * sliding)
    }
    c.skid = Math.max(c.spin, c.lockup, dynamic * unit((Math.max(Math.abs(af), Math.abs(ar)) - 0.72) * 1.25))
    c.v = clamp(v + accel * dt, 0, 103)
    if (c.v < 0.07 && (!gas || c.wrecked)) c.v = 0
    c.ax = smooth(c.ax, (c.v - v) / dt, 16, dt)
    c.ay = smooth(c.ay, dynamic * ay + (1 - dynamic) * v * yaw, 15, dt)

    // Integrate in track coordinates while keeping inertia in the world frame.
    const turn = (c.yaw + yaw) * dt * 0.5
    const direction = c.hdg + 0.5 * (turn + c.slip + slip)
    const travel = (c.v + v) * dt * 0.5
    const dd = travel * Math.sin(direction)
    const before = c.s
    c.s += (travel * Math.cos(direction)) / Math.max(0.38, 1 - (c.d + 0.5 * dd) * p.k)
    c.d += dd
    c.hdg = angle(c.hdg + turn + p.angle - sample(c.s).angle)
    c.yaw = yaw
    c.slip = clamp(slip, -Math.PI / 2, Math.PI / 2)
    rails(c)
    pitCrossing(c, before)
    // All four contact patches beyond the painted edge invalidate a fast lap.
    const outside = outsideTrack(c)
    if (outside && c.lap > 0) c.invalid = true
    c.off = outside || c.impact > 0.05
  }

  // Walk backwards from corners to find where to start braking. The
  // second pass carries braking across the start line.
  const count = Math.ceil(LENGTH / 1.5),
    spacing = LENGTH / count

  // Use the radius of the planned trajectory through a corner. Reserving
  // part of the racing line leaves room for a second car alongside.
  const lineUse = 0.72
  const ideal = Array.from({ length: count }, (_, i) => {
    const s = i * spacing
    return locate(s, racingLine(s) * lineUse)
  })
  const speeds = ideal.map((p, i) => {
    const a = ideal[(i + count - 4) % count],
      b = ideal[(i + 4) % count]
    const bend = Math.abs(arc(a, p, b))
    const k = Math.max(Math.abs(p.k) * 0.45, bend)
    return cornerSpeed(1 / k)
  })
  const straightSpeed = Math.max(...speeds)
  // Human Beginner speeds use the road as well as the suggested line.
  // A driver turning late can't rely on cutting across every apex as
  // closely as the AI. Limit how much of a tight bend the line can smooth.
  const assistPace = 0.88
  const bendBraking = 0.72
  const bendStart = 0.0008
  const stability = 8
  // Open straights have no speed cap. Carry the braking distance back even
  // above top speed so worn tyres can bring the braking point forward.
  const assistPlan = speeds.map((v, i) => {
    const road = cornerSpeed(1 / (Math.abs(ideal[i].k) * 0.8))
    const turn = Math.min(road, v)
    return turn < straightSpeed ? turn * assistPace : Infinity
  })
  // Use more of the available ABS braking on a straight. Reserve grip
  // for turning as the road bends, including kinks before a slow corner.
  function brakeZones(plan, base, extra = 0) {
    for (let i = count * 2 - 1; i >= 0; i--) {
      const next = plan[(i + 1) % count],
        share = base + extra * unit(1 - Math.abs(ideal[i % count].k) / bendStart),
        decel = (9.2 + 0.0039 * next * next) * share
      plan[i % count] = Math.min(plan[i % count], Math.sqrt(next * next + 2 * decel * spacing))
    }
  }
  const reservePlan = assistPlan.map((v) => (v * 0.8) / assistPace)
  brakeZones(speeds, 1)
  brakeZones(reservePlan, bendBraking)
  brakeZones(assistPlan, bendBraking, 1 - bendBraking)

  // Interpolate between plan samples so a driver holding power doesn't
  // get a fresh brake pulse each time they cross a 1.5 m boundary.
  function speedAt(plan, s) {
    // A negative station within rounding error of zero can wrap to LENGTH.
    const k = (wrap(s) / spacing) % count
    const i = Math.floor(k)
    return plan[i] + (plan[(i + 1) % count] - plan[i]) * (k - i)
  }
  function plannedSpeed(s) {
    return speedAt(speeds, s)
  }
  // Leave room to slow down on worn rubber or with damaged aero.
  const condition = (c) => 1 - 0.092 * c.wear - 0.04 * c.heat - 0.075 * Math.max(...c.damage.slice(0, 3))

  function botInput(c, cars, dt, difficulty = 'hard') {
    const pace =
      (0.95 + 0.016 * ((c.i * 3) % 5)) * condition(c) * difficulties[validDifficulty(difficulty)].pace
    return lineInput(c, cars, dt, pace)
  }

  function pitEntry(c, steering) {
    const station = pitStation(c.s)
    if (station < ENTRY || station >= PIT_IN) return false
    if (c.d > 8.9) return true
    if (steering <= 0.5) return false
    // Leave room to cross and brake. Once turning in, avoid switching
    // back and forth between the track and the pit wall as speed changes.
    return c.pitEntry || PIT_IN - station > Math.max(60, brakeDistance(c.v, PIT_SPEED) + 30)
  }

  // Beginner assists. The driver alone chooses when and which way to turn.
  // The brakes slow the car for the next corner or a slower car ahead and the
  // steering assist adds a little to light inputs into the current bend.
  // Both read only the car, the session and the latched command, so the
  // server and client prediction replay identical results.
  function assistedInput(c, { gas = 0, brake = 0, steer = 0, shift }, dt, session, trafficAge) {
    if (!c.v && !gas) {
      c.autoBrake = false
      return { gas, brake, steer, shift }
    }
    c.pitEntry = pitEntry(c, steer)
    const traffic = session.phase === 'qualifying' ? [] : session.cars
    const grip = condition(c)
    const trafficDemand = trafficPedal(c, traffic, grip, trafficAge)
    const cornerDemand = cornerPedal(c.s + c.v * dt, c.v, grip, c.damage, gas)
    const guide = pedals(Math.min(cornerDemand, trafficDemand), slideRecovery(c).saving)
    c.autoBrake = guide.brake > Math.max(0.04, brake)
    // The assist can lift, never press the accelerator or release a brake.
    // Keep the original command intact for paddle edges and network replay.
    brake = Math.max(brake, guide.brake)
    return { shift, steer: steeringAssist(c, steer), gas: brake ? 0 : Math.min(gas, guide.gas), brake }
  }

  // Only the bend under the car can help. No target lane, edge correction
  // or lingering assist on exit. A release or a turn away is always direct.
  function steeringAssist(c, steer) {
    steer = clamp(steer, -1, 1)
    const amount = Math.abs(steer)
    if (!amount || amount >= 0.65 || c.inPits || c.off || c.v < 3) return steer
    const curvature = Math.sign(steer) * sample(c.s).k
    const bend = unit((curvature - 0.002) / 0.01)
    const grip = unit((0.09 - Math.abs(c.slip)) / 0.05)
    // Fade out the boost before firm inputs. Even at maximum help the
    // added command peaks below 0.03 and every extra 0.01 gives at least 0.009.
    const boost = 0.3 * bend * grip * unit((c.v - 3) / 7) * (1 - amount / 0.65) ** 2
    return steer * (1 + boost)
  }

  // Losing a wing or the floor brings the braking point forward and
  // lowers the apex speed. A front flap counts as half a wing.
  function assistLimit(s, grip, damage) {
    const target = speedAt(assistPlan, s)
    const loss = unit(0.8 * (damage[REAR_WING] + damage[FLOOR] + 0.5 * (damage[0] + damage[1])))
    return (target + loss * (speedAt(reservePlan, s) - target)) * grip
  }

  // Positive demand permits throttle, zero coasts, negative applies brake.
  // Road markers preview this same clear-lane command at full power.
  function cornerPedal(s, v, grip, damage, gas = 1) {
    const speed = assistLimit(s, grip, damage)
    const demand = pedalDemand(v, speed)
    const next = assistLimit(s + v * 0.15, grip, damage)
    const drop = Math.max(0, speed - next)
    // Let drag correct a small excess. Allow more room when the driver
    // already lifted unless the target falls by 1.5 m/s in the next 150 ms.
    const coast = 0.16 + (1 - gas) * 0.45 * unit(1 - drop / 1.5)
    if (demand < 0) return Math.min(0, demand + coast)
    // Ease off before mild corrections. A steep fall already includes
    // the straight-line braking distance, so avoid counting it twice.
    const lift = unit(3 - drop)
    return Math.max(0, pedalDemand(v, speed - lift * drop))
  }

  // Judge only the path the driver is taking. The AI's passing targets,
  // single-file corners and speed penalties don't apply to a human.
  function trafficPedal(c, cars, grip, age = 0) {
    let pedal = 1
    const station = pitStation(c.s)
    if (c.pitEntry || c.inPits || (station >= PIT_OUT && station < EXIT && c.d > 8))
      pedal = pedalDemand(c.v, PIT_SPEED - 0.7)

    const k = sample(c.s).k
    const lateral = c.v * Math.sin(c.hdg + c.slip)
    const lookAhead = 0.35
    const pace = unit(c.v / 12)
    for (const other of cars) {
      if (other.i === c.i || other.finish || other.ghost || other.repair || other.inPits !== c.inPits)
        continue
      // Replay sees a copy of the driver and the original traffic snapshot.
      // Advance the other car along and across the road from that snapshot.
      const direction = other.hdg + other.slip
      const along = other.v * Math.cos(direction)
      const across = other.v * Math.sin(direction)
      const travel = age ? (age * along) / Math.max(0.38, 1 - other.d * sample(other.s).k) : 0
      const gap = wrap(other.s + travel - c.s + LENGTH / 2) - LENGTH / 2
      if (gap <= 0 || gap > 350) continue
      const projected = other.d + age * across
      const dd = c.d - projected
      // Look for a car cutting across the nose until we're past it. Give
      // the driver pulling out up to 100 ms of credit for opening a gap,
      // only while there's still space between the nose and the tail.
      const catching = Math.max(1, c.v - along)
      const closing = Math.sign(dd) * (across - lateral)
      const opening = Math.min(Math.sign(dd) * lateral, -closing)
      const untilPast = Math.min(lookAhead, (gap + carLength) / catching)
      const untilAlongside = Math.min(0.1, Math.max(0, gap - carLength) / catching)
      const separation =
        Math.abs(dd) - Math.max(0, closing) * untilPast + Math.max(0, opening) * untilAlongside
      const hull = lateralExtent(c) + lateralExtent(other)
      // At a crawl leave room to pull away beside a parked car. Widen
      // the margin with speed and blend the pedal across its outer edge.
      const clearance = hull + pace * Math.max(0.1, 2.4 - hull)
      const threat = unit(1 - (separation - clearance) / (0.1 + 0.4 * pace))
      if (!threat) continue
      const space = gap * clamp(1 - 0.5 * (c.d + projected) * k, 0.68, 1.35)
      // Follow the measured speed under ordinary braking. Above half
      // pedal, allow for a hard stop developing over the next 350 ms.
      const hardStop = unit((other.brake - 0.5) / 0.25)
      const ahead = Math.max(0, along - lookAhead * hardStop * (baseBrake + aeroBrake * along * along))
      const room = space - (ahead < 2.5 ? 11 : 7.7)
      // Scale the available braking work by the same squared speed
      // factor as the corner plan. Keep the standstill buffer intact.
      const follow = approachSpeed(room > 0 ? room * grip ** 2 : room, ahead)
      const command = clamp(pedalDemand(c.v, follow), -1, 1)
      pedal = Math.min(pedal, 1 - threat * (1 - command))
    }
    return pedal
  }

  function slideRecovery(c) {
    const rearSlip = c.slip - (c.yaw * wheelbase * frontWeight) / Math.max(10, c.v)
    const saving = unit((c.v - 15) / 3) * unit((Math.abs(rearSlip) - 0.054) * 16)
    return { rearSlip, saving }
  }

  function lineInput(c, cars, dt, pace) {
    const look = 5.4 + c.v * 0.55
    const p = locate(c.s, c.d)
    const k = sample(c.s + look).k
    let lane = racingLine(c.s + look) * lineUse + (c.i % 2 ? 1 : -1) * 0.17
    let speed = speeds[Math.floor(wrap(c.s + c.v * dt) / spacing)] * pace
    // Single-file approaches to tight bends. The inside path is considerably
    // shorter than the centreline, especially through a slow hairpin.
    const bend = Math.max(Math.abs(k), Math.abs(p.k), Math.abs(sample(c.s + look * 1.9).k))
    const committed = unit((bend - 0.017) / 0.015)
    let nearest = 45,
      passTarget = null,
      lo = -5.1,
      hi = 5.1,
      obstacle = null
    for (const other of cars) {
      if (other === c || other.ghost || other.repair || other.inPits !== c.inPits) continue
      const gap = wrap(other.s - c.s + LENGTH / 2) - LENGTH / 2
      if (gap < -7 || gap > 100) continue
      const dd = c.d - other.d
      if (gap < 16 && Math.abs(dd) > 1.3 && other.v > 3) {
        if (dd < 0) hi = Math.min(hi, other.d - 3.05)
        else lo = Math.max(lo, other.d + 3.05)
      }
      if (gap > 0 && (Math.abs(dd) < 2.65 || (committed > 0.45 && gap > 6 && other.v > 3))) {
        const stopped = other.v < 2.5
        const space = gap * clamp(1 - 0.5 * (c.d + other.d) * p.k, 0.68, 1.35)
        const margin = stopped ? 11 : 7.7 + 1.85 * committed
        const follow =
          Math.sqrt(other.v ** 2 + Math.max(0, space - margin) * 2 * (9 + 0.003 * c.v * c.v)) +
          Math.min(0, space - margin) * 1.05
        if (stopped && gap < 11.5) obstacle = other
        speed = Math.min(speed, Math.max(2.2, follow))
      }
      if (gap < 0 || gap >= nearest || (Math.abs(dd) > 3.8 && gap > 8)) continue
      nearest = gap
      passTarget = other
    }
    if (passTarget) {
      const attacking = Math.abs(lane - passTarget.d) < 6 && c.v > 5 && nearest < 18
      if (attacking && bend > 0.009) speed *= 1 - unit((bend - 0.009) * 70) * 0.055
      const dd = c.d - passTarget.d
      if (Math.abs(dd) < 3.6 && nearest < 20 && Math.abs(k) > 0.022) speed *= 0.95
      const side = passTarget.d > 1 ? -1 : passTarget.d < -1 ? 1 : Math.sign(dd) || 1
      const pass = Math.abs(dd) > 1.85 && nearest < 17 ? Math.sign(dd) : side
      const alongside = Math.abs(dd) > 2.1 && nearest < 7
      const room = alongside || passTarget.v < 3 ? 1 : 1 - committed
      lane += pass * Math.max(0, 3.15 - (lane - passTarget.d) * pass) * unit((46 - nearest) / 30) * room
    }
    lane = clamp(lane, lo, hi)
    const forcedWide =
      unit((Math.abs(c.d) - 4.5) / 2) * unit((Math.sign(c.d) * (c.hdg + c.slip) + 0.035) * 12)
    speed *= 1 - 0.18 * forcedWide
    if (obstacle && Math.abs(lane - obstacle.d) < 2.65) speed = obstacle.v
    const station = pitStation(c.s)
    if (c.inPits || (station >= PIT_OUT && station < EXIT && c.d > 8)) {
      // Clear the boxes in the fast lane and blend left after the wall.
      const blend = unit((station + look - PIT_OUT) / (EXIT - PIT_OUT))
      lane = FAST_LANE - 14.8 * blend
      speed = Math.min(speed, PIT_SPEED - 0.7)
    }
    const aim = locate(c.s + (obstacle && c.v < 5 ? 3.2 : look), lane)
    const dx = aim.x - p.x,
      dz = aim.z - p.z
    const error = Math.atan2(dx, -dz) - p.angle - c.hdg - c.slip
    const curvature = (2 * Math.sin(error)) / Math.hypot(dx, dz)
    const { rearSlip, saving } = slideRecovery(c)
    const steer = clamp(
      ((curvature * (wheelbase + 0.0008 * c.v * c.v)) / lock(c.v)) * (1 - saving) +
        Math.sign(rearSlip) * saving,
      -1,
      1,
    )
    return { steer, ...pedals(pedalDemand(c.v, speed), saving) }
  }

  function pedalDemand(v, speed) {
    return (speed - v) * 0.36 + (0.45 + v * v * 0.00113) / Math.min(13 + v * 0.057, 920 / Math.max(1, v))
  }

  function pedals(pedal, saving) {
    return { gas: unit(pedal) * (1 - saving), brake: unit(-pedal) * (1 - saving) }
  }

  return {
    cornerSpeed,
    brakeDistance,
    makeCar,
    resetCar,
    lock,
    wheelSurface,
    outsideTrack,
    step,
    lineUse,
    assistPace,
    plannedSpeed,
    condition,
    botInput,
    assistedInput,
    steeringAssist,
    cornerPedal,
    collisions,
    pitDrive,
  }
}

const simulations = new WeakMap()
export function simulationFor(circuit = defaultCircuit) {
  if (!simulations.has(circuit)) simulations.set(circuit, createSimulation(circuit))
  return simulations.get(circuit)
}

export const {
  cornerSpeed,
  brakeDistance,
  makeCar,
  resetCar,
  lock,
  wheelSurface,
  outsideTrack,
  step,
  lineUse,
  assistPace,
  plannedSpeed,
  condition,
  botInput,
  assistedInput,
  steeringAssist,
  cornerPedal,
  collisions,
} = simulationFor(defaultCircuit)
