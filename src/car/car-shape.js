import { Vector3 } from 'three'
import { drivers } from '../race/roster.js'

// Styling offsets from the shared mould, in millimetres. These are visual
// interpretations of team profiles, independent of the physics and setup.
// Pods: inlet projection, lower lip lift, undercut, shoulder, waist, rear slope.
// Cover: airbox half-width, lower cowling fullness, dorsal rise, fin tip, sweep.
// Trim: nose half-width, nose rise, front sweep, flap rise, rear wing bow.
function profile(
  [inlet, lip, undercut, shoulder, waist, slope],
  [airbox, cowl, crown, fin, sweep],
  [nose, rise, leading, flap, bow],
) {
  return {
    inlet,
    lip,
    undercut,
    shoulder,
    waist,
    slope,
    airbox,
    cowl,
    crown,
    fin,
    sweep,
    nose,
    rise,
    leading,
    flap,
    bow,
  }
}
const moulds = {
  Ferrari: profile([35, 13, 54, 17, 14, -15], [-14, 14, 46, 74, 28], [2, -15, 21, 19, -22]),
  Mercedes: profile([-24, -18, 51, -12, -24, -43], [19, -16, -16, 12, -52], [-11, 22, -16, -8, 19]),
  McLaren: profile([16, -14, 71, 25, -44, -55], [9, -23, 21, 44, -18], [-6, -24, 38, -21, 26]),
  'Red Bull Racing': profile([44, 11, 81, 11, -57, -33], [-9, -28, 17, -44, -48], [-12, 14, -22, 24, -17]),
  'Aston Martin': profile([-32, 18, 25, 21, 25, 42], [12, 25, 3, 63, 51], [13, -13, 5, 11, 12]),
  Williams: profile([21, 5, 35, -9, 6, -9], [-4, 29, 6, -59, 14], [8, -18, 14, -16, 4]),
  Alpine: profile([39, 15, 44, 31, -18, 5], [17, 2, -21, -35, -34], [6, 13, 32, 22, -12]),
  'Racing Bulls': profile([-16, -6, 65, 3, -37, -46], [2, -13, 29, 27, 45], [-9, -11, -6, -23, -26]),
  Audi: profile([-43, -19, 14, -16, 41, 59], [22, 21, 37, 58, 66], [16, 20, -29, 5, 28]),
  Haas: profile([22, 7, 23, -6, 29, 22], [-16, 9, 30, 23, -18], [5, 8, -13, 13, -9]),
  Cadillac: profile([-10, -11, 58, 14, -9, 13], [5, -4, 10, -39, 21], [-8, 26, 24, -11, 15]),
}
const mouldByColor = new Map(drivers.map(({ team, color }) => [color.toLowerCase(), moulds[team]]))

function ramp(a, b, x) {
  if (x <= a) return 0
  if (x >= b) return 1
  const u = (x - a) / (b - a)
  return u * u * (3 - 2 * u)
}

// All finishes of a component use the same displacement field, including
// projected graphics, radiator vanes, panel edges and the rear LED strips.
function body(p, x, y, z, out) {
  const r = Math.abs(x)
  let dx = 0,
    dy = 0,
    dz = 0
  // Leave the front jack point, detachable collar and lower suspension
  // pick-ups fixed. The crest transitions back into the tub before the halo.
  if (z > -2.31 && z < -0.61 && r < 0.31 && y > 0.234) {
    const crest = ramp(-2.31, -1.92, z) * (1 - ramp(-1.64, -0.61, z))
    const upper = ramp(0.234, 0.382, y)
    const root = ramp(-1.75, -1.38, z) * ramp(0.07, 0.143, r)
    const section = crest * upper * (1 - root)
    dx = (x / 0.15) * p.nose * section
    dy = p.rise * section
  }
  if (z > -0.82 && z < 1.44 && r > 0.241 && y > 0.204 && y < 0.77) {
    const rear = ramp(0.12, 0.77, z)
    const side = ramp(0.355 - 0.114 * rear, 0.659 - 0.121 * rear, r)
    const base = ramp(0.204, 0.421 - 0.055 * ramp(-0.62, -0.18, z), y)
    const span = ramp(-0.82, -0.553, z) * (1 - ramp(1.036, 1.44, z))
    // Protect the mirror glass, its rolled edge and the stalk's upper mounts.
    const corner = ramp(0.724, 0.874, r)
    const mirror = (1 - ramp(-0.37, -0.19, z)) * ramp(0.534, 0.654, y) * (1 - corner)
    const w = side * base * span * (1 - mirror) * (1 - ramp(0.67, 0.77, y))
    const mouth = 1 - ramp(-0.47, -0.104, z)
    const height = y + 0.128 * z * ramp(0, 0.17, z)
    const high = ramp(0.287, 0.516, height)
    const belt = ramp(-0.418, 0.327, z)
    const lower = 1 - ramp(0.28, 0.484, height)
    const flare = p.waist * belt + (0.4 * p.waist - 0.165 * p.inlet) * corner * mouth
    // The lip, undercut and descending top deck meet continuously. The
    // lower skin remains on the plank as the outer shoulder folds inward.
    dx += Math.sign(x) * w * (flare * (1 - 0.54 * lower) - p.undercut * lower)
    dy +=
      w * (p.lip * mouth * (1 - ramp(0.463, 0.581, y)) + high * ((1 - rear) * p.shoulder + rear * p.slope))
    dz -= w * (p.inlet * mouth * (1 - 1.32 * ramp(0.445, 0.63, y)) - 0.93 * p.waist * rear)
  }
  if (z > 0.226 && z < 0.866 && r < 0.214 && y > 0.849 && y < 1.054) {
    // Reshape the mouth and splitter below the camera bar. Vary the width
    // more at the bottom of the aperture than at the top.
    const lip = ramp(0.226, 0.24, z) * (1 - ramp(0.414, 0.866, z)) * (1 - ramp(0.15, 0.214, r))
    const opening = ramp(0.849, 0.909, y) * (1 - ramp(1.012, 1.054, y))
    dx += (x / 0.13) * p.airbox * lip * opening * (1 - (y - 0.944) * 4.1)
  }
  // Vary the engine cover and fin together, fading out above the exhaust.
  if (z > 0.54 && z < 1.94 && r < 0.342 && y > 0.465) {
    const core = ramp(0.54, 0.95, z) * (1 - ramp(1.45, 1.84, z))
    const spine = ramp(0.54, 1.02, z) * (1 - ramp(1.743, 1.94, z))
    const edge = ramp(1.04, 1.73, z)
    const cap = ramp(0.465, 0.751, y)
    dx += (x / 0.21) * p.cowl * core * (1 - ramp(0.254, 0.342, r)) * cap
    dy += spine * (1 - ramp(0.15, 0.291, r)) * cap * (p.crown * (1 - edge) + p.fin * edge)
    dz += spine * (1 - ramp(0.09, 0.205, r)) * cap * p.sweep * edge
  }
  return out.set(x + dx * 0.001, y + dy * 0.001, z + dz * 0.001)
}

function frontWing(p, x, y, z, out) {
  const r = Math.abs(x)
  const tip = ramp(0.151, 0.967, r)
  const flap = ramp(0.076, 0.222, y) * (1.57 * tip - 0.57 * ramp(0.151, 0.48, r))
  const sweep = tip * (1 - ramp(-2.454, -2.154, z))
  return out.set(x, y + 0.001 * p.flap * flap, z + 0.001 * p.leading * sweep)
}

function rearWing(p, x, y, z, out) {
  const tip = ramp(0.249, 0.586, Math.abs(x))
  const arc = p.bow * 0.001 * ramp(0.411, 0.726, y)
  return out.set(x, y + arc * (1 - 1.66 * tip), z - arc * 0.8 * tip)
}

function fieldFor(name) {
  if (name === 'paint' || name === 'carbon' || name === 'metal') return body
  if (name.startsWith('left:') || name.startsWith('right:')) return frontWing
  if (name.startsWith('rear:')) return rearWing
}

// Warp the original tangent plane along with each vertex. Two short,
// perpendicular offsets transport the normal without welding an intentional
// split at a foil edge or introducing a lighting seam at the UV wrap.
export function fitBodywork(geometry, name, color) {
  const field = fieldFor(name)
  if (!field || typeof color !== 'string') return geometry
  const mould = mouldByColor.get(color.toLowerCase())
  if (!mould) return geometry
  const { position, normal } = geometry.attributes
  const point = new Vector3(),
    n = new Vector3(),
    u = new Vector3(),
    v = new Vector3()
  const eps = 0.0001 // 0.1 mm in chassis space
  let result
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i)
    field(mould, x, y, z, point)
    if (point.x === x && point.y === y && point.z === z) continue
    // Leave an untouched batch shared with the rest of the grid.
    result ??= geometry.clone()
    result.attributes.position.setXYZ(i, point.x, point.y, point.z)
    n.fromBufferAttribute(normal, i)
    if (n.lengthSq() < 1e-12) continue
    if (Math.abs(n.y) > 0.8) u.set(n.y, -n.x, 0)
    else u.set(n.z, 0, -n.x)
    u.setLength(eps)
    v.crossVectors(n, u)
    field(mould, x + u.x, y + u.y, z + u.z, u).sub(point)
    field(mould, x + v.x, y + v.y, z + v.z, v).sub(point)
    n.crossVectors(u, v).normalize()
    result.attributes.normal.setXYZ(i, n.x, n.y, n.z)
  }
  if (!result) return geometry
  result.boundingBox = null
  result.boundingSphere = null
  return result
}
