import * as THREE from 'three'
import { coverUV, uvPanel } from './car-atlas.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
export const TAU = Math.PI * 2
const { sin, cos, abs } = Math
export const dark = '#14161c',
  carbon = '#252830',
  silver = '#b3bcc2',
  black = '#06070a'

// A ruled surface between columns of coordinates. Duplicated edge vertices
// let an aerofoil, its side and the neighbouring flaps catch light separately.
export function surface(rows, cols, sample, tex) {
  const p = [],
    uv = [],
    ix = []
  for (let i = 0; i <= rows; i++)
    for (let j = 0; j <= cols; j++) {
      const a = i / rows,
        b = j / cols,
        k = i * (cols + 1) + j
      p.push(...sample(a, b, i, j))
      uv.push(...(tex ? tex(a, b, i, j) : [a, b]))
      if (i < rows && j < cols) ix.push(k, k + cols + 1, k + 1, k + cols + 1, k + cols + 2, k + 1)
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(ix)
  g.computeVertexNormals()
  return g
}
export { uvPanel }
export const V = (p) => new THREE.Vector3(...p)

// Shape-preserving interpolation along the car's length. Generating
// intermediate cross-sections avoids faceted reflections and preserves the
// small radii around the sidepod inlet and rear of the engine cover.
function smoothSections(rows) {
  const out = []
  const slope = (i, k) => ((rows[i + 1][k] || 0) - (rows[i][k] || 0)) / (rows[i + 1][0] - rows[i][0])
  const tangent = (i, k) => {
    if (!i || i === rows.length - 1) return 0
    const a = slope(i - 1, k),
      b = slope(i, k)
    return a * b > 0 ? (2 * a * b) / (a + b) : 0
  }
  for (let i = 0; i < rows.length - 1; i++) {
    out.push(rows[i])
    const span = rows[i + 1][0] - rows[i][0]
    const pieces = span < 0.012 ? 1 : Math.min(5, Math.ceil(span / 0.074) + 1)
    for (let j = 1; j < pieces; j++) {
      const t = j / pieces
      const section = [rows[i][0] + t * span]
      for (let k = 1; k < 6; k++) {
        const a = rows[i][k] || 0,
          b = rows[i + 1][k] || 0
        section.push(
          a +
            (b - a) * t * t * (3 - 2 * t) +
            span * t * (1 - t) * ((1 - t) * tangent(i, k) - t * tangent(i + 1, k)),
        )
      }
      out.push(section)
    }
  }
  out.push(rows.at(-1))
  return out
}

export function geometryBatch(detail) {
  const batches = {}
  // Wings and the four wishbones move independently of the survival cell.
  let part = ''
  const add = (name, g, tint = 0xffffff) => {
    if (name === 'steering') {
      for (let i = 0; i < g.attributes.uv.count; i++) g.attributes.uv.setXY(i, 0.125, 0.125)
    } else if (name === 'label') name = 'steering'
    if (name === 'driver' && detail) {
      const white = uvPanel('palette', 7.5 / 8, 0.5)
      for (let j = 0; j < g.attributes.uv.count; j++) g.attributes.uv.setXY(j, ...white)
    } else if (name === 'driverPrint') name = 'driver'
    if (typeof name === 'number') {
      const tile = uvPanel('palette', (name + 0.5) / 8, 0.5)
      for (let j = 0; j < g.attributes.uv.count; j++) g.attributes.uv.setXY(j, ...tile)
      name = 'paint'
    }
    const tone = new THREE.Color(tint)
    const col = new Float32Array(g.attributes.position.count * 3)
    for (let i = 0; i < col.length; i += 3) tone.toArray(col, i)
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    // A few silver screws don't need their own material on every upright
    // and front flap. They keep their colour in that part's hardware batch.
    if ((part && name === 'metal') || (!detail && ['driver', 'metal', 'visor'].includes(name)))
      name = 'carbon'
    ;(batches[part ? part + ':' + name : name] ??= []).push(g)
  }
  function box(name, pos, dim, tint, rot = 0) {
    add(name, new THREE.BoxGeometry(...dim).rotateX(rot).translate(...pos), tint)
  }
  function ball(name, pos, dim, tint) {
    const n = detail ? (Math.max(...dim) > 0.08 ? 20 : 12) : 10
    add(name, new THREE.SphereGeometry(1, n, n / 2 + 1).scale(...dim).translate(...pos), tint)
  }
  function arm(name, p1, p2, r, tint, r2 = r, n = detail ? (r < 0.006 ? 6 : 9) : 5) {
    const a = V(p1),
      b = V(p2),
      length = b.distanceTo(a)
    const q = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      b.clone().sub(a).normalize(),
    )
    add(
      name,
      new THREE.CylinderGeometry(r2, r, length, n).applyQuaternion(q).translate(...a.lerp(b, 0.5)),
      tint,
    )
  }
  function pipe(name, points, r, tint) {
    const curve = new THREE.CatmullRomCurve3(points.map(V))
    const steps = detail
      ? Math.min(24, Math.max(points.length * 2, Math.ceil(curve.getLength() / 0.031)))
      : 10
    const sides = detail ? (r < 0.005 ? 5 : r < 0.01 ? 7 : 10) : 5
    add(name, new THREE.TubeGeometry(curve, steps, r, sides), tint)
  }
  // Sections [distance, half width, bottom, top, sideways centre, bottom taper].
  // The exponent gives the radiused-square sections used on the monocoque.
  const signed = (p, n) => Math.sign(p) * Math.pow(abs(p), n)
  function body(name, sections, power = 0.75, row = 0, side = 0, tint = 0xffffff) {
    if (detail && sections.length > 3) sections = smoothSections(sections)
    const at = (i, b) => {
      const [z, w, lo, hi, x = 0, taper = 0] = sections[i],
        angle = b * TAU
      const k = signed(cos(angle), power)
      return [
        x + w * signed(sin(angle), power) * (1 + Math.min(0, k) * taper),
        lo + (k + 1) * 0.5 * (hi - lo),
        z,
      ]
    }
    const segments = detail ? (row ? 44 : name === 'fabric' ? 24 : 32) : row ? 16 : 12
    const n = sections.length - 1
    // Print on the formed skin. Unfold the nose from its centreline. Both
    // halves of the cowl use a common Y/Z datum, with separate texture
    // vertices at the crown so a triangle never spans the opposite logo.
    const covered = row === 'cover' || row === 'helmet'
    const half = segments / 2
    for (const pass of covered ? [-1, 1] : [0]) {
      const arc = (f) => (covered ? (pass < 0 ? f * 0.5 : 0.5 + f * 0.5) : f)
      const cols = covered ? half : segments
      const g = surface(
        n,
        cols,
        (_, b, i) => at(i, arc(b) - 0.5),
        (_, b, i) => {
          if (!row) return [0, 0]
          const [x, y, z] = at(i, arc(b) - 0.5)
          if (row === 'helmet') {
            const u = (z + 0.086) / 0.326
            return uvPanel(pass < 0 ? 'helmetL' : 'helmetR', pass < 0 ? u : 1 - u, 2 * abs(arc(b) - 0.5))
          }
          if (covered) return coverUV(pass, z, y)
          if (row === 'nose') {
            const [, width, lo, hi] = sections[i]
            // Continue around the lower radius in the same direction. This
            // keeps side lettering from folding back underneath the tub.
            const span = y < (lo + hi) * 0.5 ? 2 * width - abs(x) : abs(x)
            const skin = Math.sign(x) * (span + (hi - y) * 0.77)
            return uvPanel('nose', 0.5 - skin / 1.74, (-0.312 - z) / 2.4)
          }
          const u = (z + 0.603) / 2.283
          // Unwrap the top shoulder into one continuous stripe. A plain
          // side projection would repeat all the lettering on the inner
          // surface and exaggerate tiny changes in the height of the deck.
          const a = (arc(b) - 0.5) * TAU,
            q = sin(a) * side
          const outer = Math.max(0, Math.min(1, q / 0.84))
          const reach = cos(a) < 0 ? (q < 0 ? 1 - q ** 4 : 1) : outer * outer * (3 - 2 * outer)
          return uvPanel(row, side === 1 ? 1 - u : u, ((0.67 - y - 0.1 * Math.max(0, z)) * reach) / 0.55)
        },
      )
      add(row === 'helmet' && detail ? 'driverPrint' : row ? 'paint' : name, g, tint)
      const col = g.attributes.color
      const normal = g.attributes.normal
      for (let k = 0; k < col.count; k++) {
        const b = arc((k % (cols + 1)) / cols)
        let shade = 0.49 + 0.51 * Math.min(1, 1.34 + cos((b - 0.5) * TAU))
        if (side) shade *= 0.58 + 0.42 * Math.min(1, 1 + side * sin((b - 0.5) * TAU))
        if (covered && b === 0.5) {
          const y = normal.getY(k),
            z = normal.getZ(k),
            len = Math.hypot(y, z) || 1
          normal.setXYZ(k, 0, y / len, z / len)
        }
        col.setXYZ(k, col.getX(k) * shade, col.getY(k) * shade, col.getZ(k) * shade)
      }
    }
    // Project vents and small details onto this exact skin, including its
    // taper. Using the same stations as the mesh prevents floating decals.
    return (z, angle, standOff = 0) => {
      let i = 0
      while (i < n - 1 && sections[i + 1][0] < z) i++
      const a = at(i, angle / TAU),
        b = at(i + 1, angle / TAU)
      const t = (z - a[2]) / (b[2] - a[2])
      return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]) + standOff, z]
    }
  }

  return {
    detail,
    add,
    arm,
    ball,
    box,
    pipe,
    body,
    // Moving components can have several finishes, merged independently.
    select(name) {
      part = name
    },
    merge() {
      return Object.fromEntries(Object.entries(batches).map(([key, list]) => [key, mergeGeometries(list)]))
    },
  }
}
