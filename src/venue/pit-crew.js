import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { BOX_X, boxDistance, boxStation, teamOf } from '../circuits/sepang/pitlane.js'
import { drivers } from '../race/roster.js'
import { crewModels } from './pit-crew-models.js'
import { build } from '../car/car-chassis.js'
import { geometryBatch, carbon as carbonFibre, silver } from '../car/car-geometry.js'
import { livery } from '../car/car-livery.js'
import { fitBodywork } from '../car/car-shape.js'
import { paintFinish } from '../car/team-paint.js'

// The car and crew share a service clock, including the hand-off between the
// car's rotating wheel mesh and the two loose sets handled beside each hub.
const ease = (a, b, t) => {
  const u = Math.max(0, Math.min(1, (t - a) / (b - a)))
  return u * u * (3 - 2 * u)
}
const parked = Object.freeze({ lift: 0, wheels: 0, hideWheels: false, freshWheels: false, wing: false })
export function pitMotion(car) {
  if (!(car?.pitService > 0)) return parked
  const left = car.pitService,
    elapsed = car.pitTotal - left
  return {
    lift: 0.068 * ease(0.12, 0.39, elapsed) * ease(0.31, 0.57, left),
    wheels: ease(0.52, 0.91, elapsed) * (1 - ease(1.39, 1.78, elapsed)),
    hideWheels: elapsed >= 0.91 && elapsed < 1.39,
    freshWheels: elapsed >= 1.39,
    wing: car.pitTotal > 3 && elapsed >= 5.64,
  }
}
const V = (x, y, z) => new T.Vector3(x, y, z)
const sides = [-1, 1]
const { sin, cos, PI } = Math
const turn = (yaw, roll = 0) => new T.Quaternion().setFromEuler(new T.Euler(0, yaw, roll, 'YXZ'))
const ahead = (yaw) => V(sin(yaw), 0, cos(yaw))
const lateral = (yaw) => V(cos(yaw), 0, -sin(yaw))

// The hips travel continuously. Stagger the feet so a boot stays planted
// while its partner travels, even on a longer run with a replacement wing.
function steps(feet, delta, travel, lead, count) {
  const phase = (travel * count) % 1
  if (phase === 0) return feet
  for (const [index, foot] of feet.entries()) {
    const first = sides[index] === lead
    const fraction = ease(first ? 0 : 0.5, first ? 0.5 : 1, phase)
    foot.addScaledVector(delta, (fraction - phase) / count)
    foot.y += 0.087 * sin(PI * fraction)
  }
  return feet
}
function stride(from, to, yaw, travel, lead = 1, count = 1) {
  const center = from.clone().lerp(to, travel)
  center.y = 0.079
  const feet = sides.map((side) =>
    center
      .clone()
      .addScaledVector(lateral(yaw), 0.216 * side)
      .addScaledVector(ahead(yaw), 0.107 * side * lead),
  )
  const delta = to.clone().sub(from)
  delta.y = 0
  return steps(feet, delta, travel, lead, count)
}

// One wheel-nut operator, one catcher and one fitter at each corner. The
// catcher and fitter use opposite sides of the axle, leaving a straight
// approach for the wrench and a clear path for the departing car.
function serviceCorner(pool, side, front, clock) {
  const { t, ready, stop } = clock
  const z = front ? -1.78 : 1.82
  const axle = front ? 0.833 : 0.804
  const y = 0.366 + stop.lift
  const retract = ease(0.41, 0.84, t) * (1 - ease(1.44, 1.79, t))
  const finish = ease(2.03, 2.62, t)
  const active = ready * (1 - finish)
  const distance = 1 - active
  const shift = front ? 0.057 * side : -0.032 * side
  const withdraw = retract + distance
  const socket = V(
    side * (axle + (front ? 0.165 : 0.194) + 0.74 * withdraw),
    y + (0.26 + shift) * distance,
    z,
  )
  const yaw = (-side * PI) / 2
  const hammer =
    ease(0.2, 0.26, t) * (1 - ease(0.48, 0.54, t)) + ease(1.73, 1.8, t) * (1 - ease(2.06, 2.12, t))
  const gunRoll = 0.046 * hammer * sin(105 * t)
  pool.put('wrench', socket, turn(yaw, gunRoll))
  const grip = (depth, down) => V(socket.x + side * depth, socket.y - down, z)
  const hip = V(
    socket.x + side * 0.856,
    0.45 + 0.125 * retract + 0.225 * distance + shift * 0.48,
    z - 0.059 * side,
  )
  const hands = [grip(0.272, 0.105), grip(0.126, 0.042)]
  if (side < 0) hands.reverse()
  // The operator braces the gun for each burst. On release the free
  // glove goes up as a visible confirmation for the front jack operator.
  const ack = ease(2.06 + shift, 2.43 + shift, t) * (1 - ease(2.96 + shift, 3.42 + shift, t))
  const free = side < 0 ? 0 : 1
  hands[free].lerp(V(hip.x - side * 0.488, 1.297, z - 0.331 * side), ack)
  const stance = V(side * (axle + (front ? 0.165 : 0.194) + 0.856), 0, hip.z)
  const heels = stride(stance, stance.clone().add(V(side * 0.74, 0, 0)), yaw, withdraw, side)
  pool.person(hip, yaw, 0.795 - 0.235 * distance, 0.55 + 0.18 * active - 0.31 * ack, hands, heels)
  let last = grip(0.294, 0.175)
  for (let j = 1; j <= 9; j++) {
    const k = j / 9
    const p = V(
      last.x + (side * (3.09 - Math.abs(last.x))) / (10 - j),
      Math.max(0.026, socket.y - 0.175 - 1.31 * k + 0.68 * k * k),
      z + 0.26 * sin(PI * k),
    )
    pool.link('hose', last, p, 0.012)
    last = p
  }
  pool.link('alloy', last, V(last.x + 0.083 * side, 0.026, last.z), 0.021)
  for (const role of sides) {
    const catcher = role === 1
    const progress = catcher ? ease(0.91, 1.47, t) : 1 - ease(0.87, 1.39, t)
    const handOff = catcher ? t >= 0.91 : t < 1.39
    const loaded = catcher ? ease(0.42, 1.65, t) : 1 - ease(0.86, 1.82, t)
    const clear = catcher ? ease(1.41, 2.42, t) : ease(1.81, 2.62, t)
    const retreat = 1 - ready + clear * ready
    const tyre = V(
      side *
        (axle +
          0.6 * (handOff ? 1 : stop.wheels) +
          0.266 * progress +
          0.46 * (1 - ready) +
          0.46 * clear * progress),
      handOff ? 0.434 + 0.057 * sin(progress * PI) - 0.069 * progress : y,
      z + role * (1.106 * progress + 0.17 * clear * progress),
    )
    if (handOff) pool.wheel(side, front, tyre, -role * side * progress * 1.17)
    const joint = V(
      side * (1.294 + 0.43 * loaded + 0.657 * retreat),
      0.493 + 0.156 * retreat + shift * role * 0.51,
      z + role * (0.731 + 0.96 * progress + 0.163 * retreat),
    )
    const facing = Math.atan2(tyre.x - joint.x, tyre.z - joint.z)
    const lean = 0.861 - 0.388 * retreat + 0.027 * sin(9 * t + side)
    const holding = handOff
      ? 1
      : active * (catcher ? 1 : ease(0.8, 1.52, t)) * (catcher ? 1 : 1 - ease(1.79, 2.13, t))
    const across = lateral(facing)
    const hands = sides.map((s) => {
      const goal = tyre.clone().addScaledVector(across, 0.169 * s)
      goal.y += 0.281
      goal.z += role * 0.104
      const rest = joint
        .clone()
        .addScaledVector(ahead(facing), 0.464)
        .addScaledVector(across, s * 0.193)
      rest.y = 0.61
      return rest.lerp(goal, holding)
    })
    if (!catcher) {
      // Step clear with the incoming wheel fitted. The hand rises once,
      // then clears the driving line before release.
      const wave = ease(1.933 + shift, 2.296 + shift, t) * (1 - ease(2.713 + shift, 3.316 + shift, t))
      const signal = side > 0 ? 0 : 1
      const confirm = V(joint.x - side * 0.567, 1.182, z - 0.584)
      hands[signal].lerp(confirm, wave)
    }
    const origin = joint.clone()
    origin.z = z + role * 0.698
    origin.x = side * (1.43 + 0.46 * retreat)
    const feet = stride(origin, joint, facing, progress, role * side)
    const nod = 0.405 + 0.315 * (1 - retreat) + 0.112 * sin(t * 4.32 + role) + 0.067 * side
    pool.person(joint, facing, lean, nod, hands, feet)
  }
}

function jack(pool, direction, clock) {
  const { t, remaining, stop, entry, distance, extended } = clock
  const front = direction < 0
  const raised = stop.lift / 0.068
  const release = 1 - ease(0.018, 0.434, remaining)
  // Both jacks start outside the driving lane. The rear jack comes around
  // the car only as the tail clears the box during automatic alignment.
  const stage = 1 - ease(front ? -0.65 : -0.411, front ? -0.053 : 0.123, entry)
  const offset = Math.max(stage, release)
  const behind = front ? 0 : Math.min(1.21, Math.max(0, distance))
  const sweep = extended && front ? ease(1.74, 2.86, t) * (1 - ease(5.84, 6.72, t)) : 0
  const position = front ? 2.89 : 2.67
  const base = V(1.61 * offset, 0.089, direction * (position + 0.48 * offset + behind))
  const pan = V(base.x, 0.091 + stop.lift, base.z - direction * (0.33 - 0.23 * offset))
  const lever = V(
    base.x + 0.082,
    0.965 - 0.263 * raised - 0.2 * sweep,
    base.z + direction * (0.51 + 0.137 * raised + 1.09 * sweep),
  )
  pool.link('beam', pan, base, 0.19, 0.064)
  for (const s of sides) {
    const bottom = base.clone()
    bottom.x += 0.112 * s
    const top = lever.clone()
    top.x += 0.108 * s
    pool.link('alloy', bottom, top, 0.022)
    const socket = pan.clone()
    socket.x += 0.075 * s
    pool.link('beam', socket, bottom, 0.036, 0.034)
    const edge = bottom.clone()
    edge.x += s * 0.108
    pool.link('alloy', bottom, edge, 0.023)
    bottom.x += s * 0.034
    pool.link('roller', bottom, edge, 0.087)
  }
  const yaw = front ? -0.067 : PI + 0.067
  const handle = lateral(yaw)
  const grip = (x) => lever.clone().addScaledVector(handle, x)
  pool.link('hose', grip(-0.283), grip(0.283), 0.028)
  pool.link('beam', base, lever, 0.071, 0.048)
  pool.shadow(base, 0.79, 0.89)
  const from = V(
    0.084,
    0.798 - 0.162 * raised - 0.106 * sweep,
    direction * (position + 1.171 + behind + 1.09 * sweep),
  )
  const hip = from.clone()
  hip.x += 1.697 * offset
  hip.z += direction * 0.48 * offset
  const to = from.clone().add(V(1.697, 0, direction * 0.48))
  const feet = stride(from, to, yaw, offset, front ? 1 : -1, 3)
  steps(feet, V(0, 0, direction * 1.09), sweep, -1, 2)
  const nod = 0.421 - 0.236 * raised + 0.133 * sin(4 * t)
  pool.person(hip, yaw, 0.38 + 0.188 * raised + 0.197 * sweep, nod, [grip(-0.192), grip(0.192)], feet)
}

function spareWing(parent, driver) {
  const shape = build(false)
  // The detachable panels on the car are separate for damage. The carriers
  // handle them as one assembly, with the mounting collar still attached.
  const collar = geometryBatch(false)
  collar.body(
    0,
    [
      [-2.71, 0.012, 0.184, 0.19],
      [-2.692, 0.063, 0.146, 0.218],
      [-2.642, 0.09, 0.141, 0.246],
      [-2.47, 0.102, 0.165, 0.293],
      [-2.32, 0.112, 0.185, 0.331],
    ],
    0.66,
    'nose',
  )
  collar.body(
    'carbon',
    [
      [-2.339, 0.106, 0.184, 0.325],
      [-2.313, 0.113, 0.184, 0.331],
      [-2.309, 0.001, 0.257, 0.259],
    ],
    0.66,
    0,
    0,
    carbonFibre,
  )
  for (const side of sides) {
    collar.arm('carbon', [side * 0.058, 0.247, -2.333], [side * 0.058, 0.247, -2.282], 0.013, silver)
  }
  const socket = collar.merge()
  const group = new T.Group()
  const paint = new T.MeshPhysicalMaterial({
    vertexColors: true,
    side: T.DoubleSide,
  })
  const carbon = new T.MeshStandardMaterial({
    vertexColors: true,
    side: T.DoubleSide,
    metalness: 0.34,
    roughness: 0.41,
  })
  const panels = []
  for (const name of ['carbon', 'paint']) {
    // Preserve the vertex tints of the matching chassis panels.
    const geometry = mergeGeometries([shape['left:' + name], socket[name], shape['right:' + name]])
    const panel = new T.Mesh(geometry, name === 'paint' ? paint : carbon)
    panel.position.z = 2.53
    panel.position.y = -0.155
    panel.castShadow = panel.receiveShadow = true
    group.add(panel)
    panels.push({ name, panel, geometry })
  }
  parent.add(group)
  // Both sides use the same symmetric displacement field. The central
  // mounting collar sits inside the fixed root of the two flaps.
  function fit(next) {
    if (next === driver && paint.map) return
    if (!paint.map || next.color !== driver.color) {
      for (const { name, panel, geometry } of panels) {
        if (panel.geometry !== geometry) panel.geometry.dispose()
        panel.geometry = fitBodywork(geometry, 'left:' + name, next.color)
      }
      Object.assign(paint, paintFinish(next.color, false))
    }
    paint.map?.dispose()
    paint.map = livery(next.color, next.num, false)
    driver = next
  }
  return { group, fit }
}

function wingChange(pool, spare, clock) {
  const t = clock.t
  const arrive = ease(1.87, 4.54, t)
  const lower = ease(4.42, 5.64, t)
  const clear = ease(5.72, 7.1, t)
  const x = -2.32 * (1 - arrive)
  const z = -3.42 + 0.89 * lower
  const height = 0.737 + 0.018 * sin(8 * t) * (1 - lower) - 0.514 * lower
  spare.position.set(x, height, z)
  spare.visible = t < 5.64
  for (const s of sides) {
    const hip = V(
      x + s * (0.917 + clear * 1.13),
      0.69 - 0.332 * lower + 0.426 * clear + 0.016 * sin(10 * PI * arrive),
      z - 0.65 - 0.55 * clear,
    )
    const yaw = -s * 0.235
    const grip = sides.map((k) => {
      const hand = V(x + s * 0.848 + 0.134 * k, height + 0.069, z + 0.008)
      const rest = hip.clone().add(V(k * 0.15, 0.015, 0.377))
      return hand.lerp(rest, clear)
    })
    const start = V(x + 0.917 * s, 0, z - 0.714)
    const feet = stride(start, hip, yaw, clear, s, 2)
    steps(feet, V(2.32, 0, 0), arrive, 1, 5)
    steps(feet, V(0, 0, 0.89), lower, s, 2)
    pool.person(
      hip,
      yaw,
      0.522 + 0.474 * lower - 0.716 * clear,
      0.528 + 0.407 * lower - 0.672 * clear,
      grip,
      feet,
    )
  }
}

export function createPitCrew(scene) {
  let pool, wing
  return function updatePitCrew(car, dt, reflection) {
    const distance = car && Number.isFinite(car.s) ? boxDistance(car) : 0
    if (!car?.inPits || car.wrecked || distance > 96 || distance < -15) {
      if (pool) pool.group.visible = false
      return
    }
    const working = car.pitService > 0
    const driver = drivers[car.driver] || drivers[0]
    pool ??= crewModels(scene, driver)
    pool.begin(driver, BOX_X, -boxStation(teamOf(car)), reflection, dt)
    const remaining = working ? car.pitService : car.pitServed ? 0 : Infinity
    const t = working ? car.pitTotal - remaining : car.pitServed ? car.pitTotal || 2.65 : 0
    const ready = working || car.pitServed ? 1 : car.pitApproach ? 1 - ease(0.055, 0.75, car.pitApproach) : 0
    const entry = working || car.pitServed ? t : car.pitApproach ? -car.pitApproach : -2
    const extended = car.pitTotal > 3 || (!working && !car.pitServed && (car.damage?.[0] || car.damage?.[1]))
    const clock = { t, remaining, ready, entry, distance, extended, stop: pitMotion(car) }
    for (const side of sides) {
      serviceCorner(pool, side, true, clock)
      serviceCorner(pool, side, false, clock)
      jack(pool, side, clock)
    }
    if (wing) wing.group.visible = false
    if (extended) {
      wing ??= spareWing(pool.group, driver)
      wing.fit(driver)
      wingChange(pool, wing.group, clock)
    }
    pool.end()
  }
}
