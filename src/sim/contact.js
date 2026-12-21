import { strike } from './damage.js'
import { defaultCircuit } from '../circuits/registry.js'

export function createContact(circuit) {
  const { LENGTH, locate, wrap, sample } = circuit.track
  const { PIT_IN, PIT_OUT, PIT_LEFT, PIT_RIGHT, divided, mergeLane, outerEdge, pitStation, pitCrossing } =
    circuit.pitlane

  const unit = (v) => Math.max(0, Math.min(1, v))
  const angle = (v) => Math.atan2(Math.sin(v), Math.cos(v))
  const width = 1.025,
    length = 2.575
  const extent = (long, cross) => length * Math.abs(long) + width * Math.abs(cross)

  const carLength = 2 * length
  // Half the road width occupied by a car, including one stopped sideways.
  const lateralExtent = (c) => extent(Math.sin(c.hdg), Math.cos(c.hdg))

  // Project the car hull onto the local barrier normal. At the end of a
  // gravel trap the barrier can be angled relative to the asphalt centreline.
  function rails(c) {
    if (Math.abs(c.d) < 9.5) return
    if (c.d > 15 && divided(c.s)) {
      // Workers and garage equipment beyond the red line are kept outside
      // the drivable apron. Stop at that boundary without a fictitious hit.
      if (c.d > PIT_RIGHT - 1) {
        c.d = PIT_RIGHT - 1
        if (c.hdg > 0) c.hdg = Math.min(c.hdg, 0.012)
        c.v *= 0.94
      }
      railContact(c, -1, -PIT_LEFT, 0)
      return
    }
    const side = Math.sign(c.d),
      key = side < 0 ? 'left' : 'right'
    const p = sample(c.s)
    const ramp = side > 0 && mergeLane(c.s)
    if (ramp && dividerEnd(c)) return
    const bound = ramp ? outerEdge(c.s) : p[key]
    if (Math.abs(c.d) + 6 < bound) return
    const distance = ramp ? outerEdge : (s) => sample(s)[key]
    const slope = side * (distance(c.s + 0.5) - distance(c.s - 0.5))
    const wallAngle = Math.atan(slope / Math.max(0.2, 1 - side * bound * p.k))
    railContact(c, side, bound, wallAngle)
  }

  // Check the projecting end of the pit splitter while the driver's centre
  // of mass is still in the merge. This prevents side-swapping at speed.
  function dividerEnd(c) {
    const s = pitStation(c.s)
    const direction = s < PIT_IN ? 1 : -1
    const gap = direction * ((direction > 0 ? PIT_IN : PIT_OUT) - s)
    if (gap > 3 || c.d > PIT_LEFT + 3) return false
    const sin = Math.sin(c.hdg),
      cos = Math.cos(c.hdg)
    const nose = direction * cos >= 0 ? 2.75 : -2.38
    const overlap = direction * nose * cos + Math.abs(sin) - gap
    const x = c.d + nose * sin
    if (overlap <= 0 || x + Math.abs(cos) <= 13 || x - Math.abs(cos) >= PIT_LEFT) return false
    c.s -= direction * overlap
    const hit = direction * c.v * Math.cos(c.hdg + c.slip)
    if (hit > 0) {
      const side = x < 13.48 ? 1 : x > PIT_LEFT - 0.48 ? -1 : 0
      strike(c, hit, side * Math.sign(cos), Math.sign(nose))
      c.v = c.slip = c.yaw = 0
    }
    return true
  }

  function railContact(c, side, bound, wallAngle) {
    const localAngle = c.hdg - wallAngle
    const forward = side * Math.sin(localAngle),
      across = side * Math.cos(localAngle)
    const extent = Math.abs(forward) * (forward > 0 ? 2.75 : 2.38) + Math.abs(across)
    const limit = bound - extent / Math.cos(wallAngle)
    if (side * c.d <= limit) return
    c.d = side * limit
    const normal = Math.sin(localAngle + c.slip) * side
    const end = Math.abs(forward) < 0.038 ? 0 : Math.sign(forward)
    const speed = Math.max(0, c.v * normal + end * 2 * c.yaw * across)
    if (speed < 0.01) return
    strike(c, speed, Math.abs(across) < 0.29 ? 0 : Math.sign(across), end)
    const tangent = Math.cos(localAngle + c.slip)
    const residual = Math.max(0, Math.abs(tangent) * c.v - speed * 0.38 - Math.min(c.v * 0.05, 0.16))
    c.v = Math.min(c.v, residual)
    const parallel = (tangent < 0 ? Math.PI : 0) + wallAngle
    c.hdg = angle(parallel + angle(c.hdg - parallel) * 0.38)
    c.slip = -angle(c.hdg - parallel) * 0.96
    c.yaw = -side * Math.min(0.33, speed * 0.018) * Math.sign(tangent)
  }

  function hull(c) {
    const p = locate(c.s, c.d),
      a = p.angle + c.hdg
    return {
      c,
      p,
      x: Math.sin(a),
      z: -Math.cos(a),
      vx: c.v * Math.sin(a + c.slip),
      vz: -c.v * Math.cos(a + c.slip),
    }
  }
  function translate({ c, p }, x, z) {
    const ca = Math.cos(p.angle),
      sa = Math.sin(p.angle)
    c.s += (x * sa - z * ca) / Math.max(0.45, 1 - c.d * p.k)
    c.d += x * ca + z * sa
  }
  function push(h, nx, nz, speed, closing, depth, other) {
    const { c, x, z, p } = h
    const dx = other.p.x - p.x,
      dz = other.p.z - p.z
    const relLong = dx * x + dz * z,
      relSide = dz * x - dx * z
    const end = Math.abs(relLong) > 1.28 ? Math.sign(relLong) : 0
    const side = Math.abs(relSide) > 0.46 ? Math.sign(relSide) : 0
    strike(c, closing * 0.81, side, end)
    const along = nx * x + nz * z,
      cross = nz * x - nx * z
    const before = c.s
    translate(h, -nx * depth, -nz * depth)
    // The closing car loses additional energy in the crush structures.
    c.v = Math.max(0, c.v - speed * along - Math.abs(along) * closing * 0.2)
    c.slip -= cross * Math.min(0.31, speed / Math.max(11, c.v))
    c.yaw += Math.max(-0.62, Math.min(0.62, closing * (side * along * 0.018 - end * cross * 0.047)))
    rails(c)
    // A nudge can move the car across the line after its own driving step.
    // Check this displacement too. An existing visit cannot be charged twice.
    pitCrossing(c, before)
  }
  const staged = (c) => c.start && c.start !== 'away'
  function contact(a, b) {
    const dx = b.p.x - a.p.x,
      dz = b.p.z - a.p.z
    let overlap = Infinity,
      nx,
      nz
    // Separating axes of both oriented rectangles. The minimum translation
    // vector is also the normal used for momentum and damage.
    for (const h of [a, b]) {
      for (const forward of [true, false]) {
        const x = forward ? h.x : -h.z,
          z = forward ? h.z : h.x
        const distance = x * dx + z * dz
        const radius = (v) => extent(v.x * x + v.z * z, v.x * z - v.z * x)
        const penetration = radius(a) + radius(b) - Math.abs(distance)
        if (penetration <= 0) return
        if (penetration < overlap) {
          overlap = penetration
          nx = x * (Math.sign(distance) || 1)
          nz = z * (Math.sign(distance) || 1)
        }
      }
    }
    const closing = Math.max(0, (a.vx - b.vx) * nx + (a.vz - b.vz) * nz)
    // Protect a car in its grid slot just like one held on jacks. The
    // moving driver still makes contact and can damage their own car.
    const fixedA = staged(a.c) || a.c.pitService || a.c.pitApproach
    const fixedB = staged(b.c) || b.c.pitService || b.c.pitApproach
    const share = fixedA || fixedB ? 1 : 0.5
    const impulse = closing * (fixedA || fixedB ? 1 : 0.55)
    if (!fixedA) push(a, nx, nz, impulse, closing, overlap * share, b)
    if (!fixedB) push(b, -nx, -nz, impulse, closing, overlap * share, a)
  }

  // The shortest wrapped distance is used only for broad phase and drafting.
  // Each driver retains their own lap and unwrapped timing distance.
  function collisions(cars, dt) {
    for (const c of cars) c.draft = Math.max(0, c.draft - dt * 2)
    for (let i = 0; i < cars.length; i++)
      for (let j = i + 1; j < cars.length; j++) {
        const x = cars[i],
          y = cars[j]
        if (x.ghost || y.ghost || x.repair || y.repair) continue
        if (x.inPits !== y.inPits && divided(x.s) && divided(y.s)) continue
        const gap = wrap(y.s - x.s + LENGTH / 2) - LENGTH / 2
        const ds = Math.abs(gap)
        if (ds > 50) continue
        const [a, b] = gap > 0 ? [x, y] : [y, x]
        const dd = Math.abs(b.d - a.d)
        if (!staged(a) && !a.inPits && !b.inPits && b.v > 28 && dd < 3 && ds > 4)
          a.draft = Math.max(a.draft, unit((50 - ds) / 35) * (1 - dd / 3))
        if (ds < 10 && dd < 6) contact(hull(a), hull(b))
      }
  }

  return { carLength, lateralExtent, rails, collisions }
}

export const { carLength, lateralExtent, rails, collisions } = createContact(defaultCircuit)
