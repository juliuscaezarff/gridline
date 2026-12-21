// The pit apron is straight and level. Drive in metres along it, retaining
// the car's unwrapped distance so race timing needs no special pit cases.
import { ARM, TYRE } from './damage.js'
import { gearInfo } from './transmission.js'
import { defaultCircuit } from '../circuits/registry.js'

export function createPitDrive(circuit) {
  const { LENGTH } = circuit.track
  const {
    PIT_IN,
    PIT_OUT,
    PIT_LEFT,
    PIT_RIGHT,
    PIT_SPEED,
    HAND_BACK,
    BOX_X,
    FAST_LANE,
    boxStation,
    boxDistance,
    pitStation,
    teamOf,
    occupied,
  } = circuit.pitlane

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
  const blend = (distance, length) => {
    const t = clamp(distance / length, 0, 1)
    return t * t * (3 - 2 * t)
  }
  const clearance = 7
  const braking = 7
  const maxBrake = 13
  const acceleration = 7.5
  const stoppingSpeed = (distance, dt) =>
    Math.max(0, Math.sqrt(2 * braking * Math.max(0, distance)) - braking * dt)
  const turnIn = 40
  const mergeRoom = clearance + turnIn - 5
  const queue = 11
  // Finish the entry before even the first team starts to turn right.
  const joined = boxStation(10) - turnIn - 3
  const planExit = PIT_OUT - 34
  const merge = PIT_OUT + 6
  const wideExit = 8
  const yieldPoint = PIT_OUT + 22
  const exitLine = (s, target) => {
    // If another car has stopped just beyond the wall, move right while
    // the apron is still wide. There is no room to pass it on the left.
    if (target === wideExit) {
      const outside = PIT_RIGHT - 2.7
      const turn = PIT_OUT + 20
      return (
        FAST_LANE +
        (outside - FAST_LANE) * blend(s - planExit, 28) +
        (target - outside) * blend(s - turn, HAND_BACK - turn)
      )
    }
    // The outer route turns later. The left routes cross the taper
    // earlier, leaving room to pass on either side of a stopped car.
    const start = target === 9 ? PIT_OUT + 40 : merge
    const end = target < 7 ? HAND_BACK - 18 : HAND_BACK
    return FAST_LANE + (target - FAST_LANE) * blend(s - start, end - start)
  }
  const slow = 14

  // Choose a clear strip of track before turning across the taper. A stopped
  // car at the usual handover point must not strand the whole pit lane. Check
  // the path over the length of both cars, not just at their centres.
  function clears(other, target, from, to) {
    return other.d > exitLine(from - clearance, target) + 3 || other.d < exitLine(to + clearance, target) - 3
  }
  function canPass(other, target, station, atCatch = false) {
    const from = pitStation(other.s)
    // Allow for a slow car still coasting ahead. Compare the paths at the
    // projected catch point as well as the car's current position.
    const seconds = clamp((from - station) / (PIT_SPEED - other.v), 0, 5)
    // A braking car may stop well before its constant-speed catch point.
    // Do not steer across it on the assumption that it will keep rolling.
    const stopping = other.brake > 0.1 ? other.v ** 2 / (2 * Math.max(1, -other.ax)) : Infinity
    const to = from + Math.min(other.v * seconds, stopping)
    return clears(other, target, atCatch ? to : from, to)
  }
  function planMerge(c, cars, station) {
    if (station < planExit - 1) return
    const obstacles = cars.filter(
      (other) =>
        !other.inPits &&
        !other.finish &&
        !other.ghost &&
        !other.repair &&
        other.v < slow &&
        pitStation(other.s) >= Math.max(PIT_OUT, station) &&
        pitStation(other.s) <= HAND_BACK + clearance,
    )
    c.pitExit ??= 7
    const blocked = obstacles.filter((other) => !canPass(other, c.pitExit, station))
    if (!blocked.length) return
    const paths = [7, 9, 3, 0, -3, wideExit]
    // For a moving obstruction the whole corridor may be occupied. Pick
    // the route that will be free when we catch it and follow until clear.
    const free = (atCatch) =>
      paths.find((target) => obstacles.every((other) => canPass(other, target, station, atCatch)))
    const target = free(false) ?? free(true)
    if (target == null || target === c.pitExit) return
    // A driver may brake to a stop after we have started turning. Blend
    // from our actual position and tangent, reaching the new line before
    // drawing alongside. Keep following if there is no safe turn left.
    const start = c.pitExit === wideExit || target === wideExit ? planExit : merge
    if (station > start) {
      const room = Math.min(...blocked.map((other) => pitStation(other.s) - station - clearance))
      const length = Math.min(40, HAND_BACK - station, room)
      if (length < 5 || Math.abs(exitLine(station + length, target) - c.d) > length * 0.5) return
      c.pitJoin = join(c, station, length)
    }
    c.pitExit = target
  }

  // Fade the incoming offset and tangent into the fast lane. Bound the
  // tangent's control point inside the rails even on a wide or angled entry.
  function join(c, station, length = Math.min(42, joined - station)) {
    const tangent = clamp(Math.tan(c.hdg), -0.4, 0.4)
    const point = c.d + (length * tangent) / 3
    const handle = station < joined ? clamp(point, PIT_LEFT + 1.4, PIT_RIGHT - 1.4) : point
    return { start: station, length, offset: c.d, handle }
  }
  function line(c, station, box) {
    const lane = station > planExit ? exitLine(station, c.pitExit ?? 7) : FAST_LANE
    if (c.pitJoin) {
      const { start, length, offset, handle } = c.pitJoin
      const t = clamp((station - start) / length, 0, 1)
      return offset + (lane - offset) * t * t * (3 - 2 * t) + 3 * (handle - offset) * t * (1 - t) ** 2
    }
    if (station > planExit) return lane
    // Straight for the last few metres under the jacks and on release.
    const distance = station - box
    const weight = distance < 0 ? blend(turnIn + distance, turnIn - 5) : 1 - blend(distance - 5, 28)
    return FAST_LANE + (BOX_X - FAST_LANE) * weight
  }

  // A car in the work area leaves the fast lane free. Give through traffic
  // priority before setting off. Once released, following drivers yield.
  function unsafeRelease(c, cars) {
    const box = boxStation(teamOf(c))
    return cars.some((other) => {
      if (other.i === c.i || other.finish || !other.inPits || other.repair) return false
      if (!other.pitServed && boxStation(teamOf(other)) <= box) return false
      const gap = pitStation(other.s) - box
      return gap > -42 && gap < clearance
    })
  }

  function service(c, cars, dt) {
    c.pitService -= dt
    c.brakeHeat *= Math.exp(-dt * 0.09)
    if (c.pitService > 0.00001) return
    // Only tyres and front aero. Recovery is still required for other damage.
    c.damage = c.damage.slice()
    c.damage.fill(0, 0, 2)
    c.damage.fill(0, TYRE, ARM)
    c.wear = c.heat = c.brake = c.pitService = 0
    c.tyreWear = [0, 0, 0, 0]
    c.surfaceHeat = [0, 0, 0, 0]
    c.pitServed = true
    c.pitWaiting = unsafeRelease(c, cars)
  }

  function trafficLimit(c, cars, station, dt) {
    let speed = PIT_SPEED
    let alongside = false
    // Leave room for a tightly packed second row to cross the speed line
    // before slowing one column down to merge. They still own their pedals.
    const entering =
      station < PIT_IN + 26 &&
      cars.some(
        (other) =>
          !other.inPits &&
          !other.finish &&
          other.d > 15 &&
          other.v > 3 &&
          pitStation(other.s) < PIT_IN &&
          pitStation(other.s) > PIT_IN - 15,
      )
    for (const other of cars) {
      if (other.i === c.i || other.finish || other.repair || other.ghost) continue
      const gap = pitStation(other.s) - station
      if (!other.inPits) {
        // Yield on the wide part of the exit taper if a car on the right
        // would reach the merge at the same time. Keep the main track free.
        if (station < PIT_OUT - 30) continue
        const target = c.pitExit ?? 7
        const direction = other.hdg + other.slip
        const forward = Math.cos(direction)
        // A car on the far left now can still cross our path by the exit.
        const distance = HAND_BACK + clearance - station - gap
        const drift = (Math.max(0, distance) * Math.sin(direction)) / Math.max(0.2, forward)
        const right = other.d + Math.max(0, drift)
        if (right < target - 3.5) continue
        // Use the throttle as well as measured acceleration so a car still
        // building speed gets room before we commit to the merge.
        const gaining = Math.min(10, Math.max(other.ax, other.throttle * 10.6))
        if (other.v < slow && gaining < 1 && canPass(other, target, station)) continue
        // A car we slow down for will catch us earlier. Compare time to
        // clear the exit, not the shifting point where we would meet.
        // Hold on the apron until it has passed by a full car length.
        const velocity = other.v * forward
        const stopAt = station + c.v ** 2 / (2 * maxBrake)
        const safe = station < yieldPoint + clearance || exitLine(stopAt, target) > right + 3.5
        if (safe && (velocity > slow || gaining >= 1) && gap < clearance) {
          const accelerate = (PIT_SPEED - c.v) ** 2 / (2 * acceleration * PIT_SPEED)
          const clearTime = (HAND_BACK - station) / PIT_SPEED + accelerate + 0.8
          const reach = velocity * clearTime + 0.5 * gaining * clearTime ** 2
          if (distance < reach) speed = Math.min(speed, stoppingSpeed(yieldPoint - station, dt))
        }
        if (gap <= 0 || gap > 55 || other.d > FAST_LANE + 3) continue
      } else {
        if (station < PIT_IN + 50 && Math.abs(gap) < clearance && Math.abs(other.d - c.d) > 1.8)
          alongside = true
        if (gap < 0 || (gap === 0 && c.i < other.i)) continue
        if (
          teamOf(c) !== teamOf(other) &&
          other.d > 22.5 &&
          (other.pitWaiting || (!other.pitServed && boxDistance(other) < 20))
        )
          continue
      }
      // Match a moving car or stop one car length short of a queue.
      if (entering && Math.abs(other.d - c.d) > 1.8) continue
      // Leave room to change lines behind a road car until the merge is
      // clear. A single car length is enough in the controlled pit queue.
      const merging = !other.inPits && other.ax < 1 && station + gap <= HAND_BACK + clearance
      const room = gap - (entering ? 5.8 : merging ? mergeRoom : clearance)
      const follow = Math.sqrt(other.v ** 2 + 2 * braking * Math.max(0, room)) + Math.min(0, room) * 2
      speed = Math.min(speed, Math.max(0, follow))
    }
    return { speed, alongside }
  }

  function pitDrive(c, cars, dt) {
    if (c.pitService) return service(c, cars, dt)
    if (c.pitWaiting) {
      c.pitWaiting = unsafeRelease(c, cars)
      if (c.pitWaiting) return
    }

    const station = pitStation(c.s)
    const box = boxStation(teamOf(c))
    const gap = box - station
    const busy = !c.pitServed && !c.pitApproach && occupied(c, cars)
    const remaining = c.pitServed ? Infinity : Math.max(0, gap - (busy ? queue : 0))
    planMerge(c, cars, station)
    const { speed, alongside } = trafficLimit(c, cars, station, dt)
    // Side-by-side at entry, straighten before converging. The trailing car
    // eases off until there is room, including across different racing laps.
    if (alongside) c.pitJoin = null
    else if (station < joined && !c.pitJoin && (c.d !== FAST_LANE || c.hdg)) c.pitJoin = join(c, station)
    const v = c.v
    const target = Math.min(speed, stoppingSpeed(remaining, dt))
    const decel = Math.max(maxBrake, (v * v) / (2 * Math.max(1, remaining)))
    c.v = clamp(target, v - decel * dt, v + acceleration * dt)
    const travel = ((v + c.v) / 2) * dt
    const path = (s) => (alongside ? c.d : line(c, s, box))
    const heading = (s) => Math.atan((path(s + 0.05) - path(s - 0.05)) / 0.1)
    const ds = Math.min(remaining, travel * Math.cos(heading(station + travel / 2)))
    const next = station + ds
    const hdg = heading(next)
    c.s += ds
    c.d = path(next)
    c.steer = Math.atan(3.6 * (heading(next + 0.5) - heading(next - 0.5)))
    c.yaw = clamp((hdg - c.hdg) / dt, -1.5, 1.5)
    c.hdg += c.yaw * dt
    if (c.pitJoin && next >= c.pitJoin.start + c.pitJoin.length) c.pitJoin = null

    c.ax = (c.v - v) / dt
    c.ay = c.v * c.yaw
    c.gear = gearInfo(c.v).gear
    c.limiting = c.v >= PIT_SPEED - 0.05
    c.throttle = c.ax > 0 ? 0.75 : c.limiting ? 0.22 : 0
    c.brake = clamp(-c.ax / 14, 0, 1)
    c.ghost = Math.max(0, c.ghost - dt)
    c.slip = c.spin = c.lockup = c.skid = c.impact = c.shiftTime = c.rev = c.kerb = c.rough = 0
    c.off = c.limiter = false
    c.surface = 'asphalt'
    c.wheelSlip = [0, 0, 0, 0]
    c.brakeHeat *= Math.exp(-dt * 0.09)
    c.tyreWear = c.tyreWear.map((wear) => Math.min(1, wear + travel * 0.000027))
    c.surfaceHeat = c.surfaceHeat.map((heat) => heat * Math.exp(-dt * (0.05 + 0.001 * c.v)))
    c.wear = Math.max(...c.tyreWear)
    c.heat = Math.max(...c.surfaceHeat)

    if (!c.pitServed && !busy) {
      // Feed the same remaining approach clock to both local and remote crews.
      c.pitApproach = box - next < 24 ? Math.sqrt((2 * Math.max(0, box - next)) / braking) : 0
      if (box - next < 0.001) {
        c.s = Math.round(c.s / LENGTH) * LENGTH + box
        c.d = BOX_X
        c.v = c.ax = c.ay = c.steer = c.hdg = c.yaw = c.pitApproach = 0
        c.brake = 1
        c.pitTotal = 2.65 + (c.damage[0] || c.damage[1] ? 5 : 0)
        c.pitService = c.pitTotal
      }
    } else if (next >= HAND_BACK) {
      c.inPits = c.pitServed = c.pitSpeeding = c.limiting = false
      c.pitTotal = 0
      c.pitExit = null
      c.pitHandover = 2
    }
  }

  return pitDrive
}

export const pitDrive = createPitDrive(defaultCircuit)
