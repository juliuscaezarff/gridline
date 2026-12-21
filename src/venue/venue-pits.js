import {
  band,
  white,
  silver,
  steel,
  graphite,
  rail,
  steward,
  teal,
  upright,
  watcher,
} from './venue-finish.js'
import { BOX_X as boxX, PIT_IN, PIT_OUT, PIT_RIGHT, boxStation } from '../circuits/sepang/pitlane.js'

// The car stops under the centre of the boom, 5.1 metres back from
// the service board. Coordinates are shared with the illuminated faces.
export const boxZ = (team) => -boxStation(team)
export const boom = -5.1,
  gateX = 15.36
export const pitIn = -PIT_IN - 1,
  pitOut = -PIT_OUT + 1

const concrete = 0xc7c8c3,
  ink = 0x142027,
  glass = 0x283b48

// Front elevations face west, toward the main stand. Pit lane and the
// garage apron are separated by a red strip edged in white.
function face(batch, x, y, z, h, width, color, uv) {
  const a = z - width / 2,
    b = z + width / 2
  batch.quad([x, y, a], [x, y, b], [x, y + h, b], [x, y + h, a], color, uv)
}

function flagpole({ detail, signs }, x, h, z, height = 6) {
  detail.box(x, h + height * 0.5, z, 0.075, height, 0.075, silver)
  const [, v, , w] = band(7)
  const wave = (u, t) => [
    x + 0.26 * Math.sin(u * 9) + u * 0.6,
    h + height - 1.63 + t * 1.55 - 0.36 * u + 0.07 * Math.sin(u * 6),
    z + u * 2.9,
  ]
  for (let i = 0; i < 7; i++) {
    const a = i / 7,
      b = (i + 1) / 7
    signs.quad(wave(a, 0), wave(b, 0), wave(b, 1), wave(a, 1), white, [a, v, b, w])
  }
}

function stripe(detail, x, z, w, l, col, y = 0.028) {
  detail.quad([x, y, z], [x + w, y, z], [x + w, y, z + l], [x, y, z + l], col)
}

function pitLane(section) {
  const { body, detail, signs, glazing, random, teams } = section
  // The textured driving surface between these strips belongs to
  // pitVisuals. Keep the outboard faces continuous under the garages.
  stripe(body, 13, -PIT_OUT, 3, PIT_OUT - PIT_IN, 0x88898b, 0)
  stripe(body, 32, -PIT_OUT, 23, PIT_OUT - PIT_IN, 0x64666b, 0)
  stripe(body, 32, -55, 5.12, 400, 0x54565d, 0.009)
  // Hatching keeps the empty apron distinct at the two merge points.
  for (const [start, end] of [
    [-PIT_OUT, -61],
    [347, -PIT_IN],
  ]) {
    for (let z = start + 1; z < end - 6; z += 5.6) {
      detail.quad(
        [22.67, 0.017, z],
        [23.01, 0.017, z],
        [27.51, 0.017, z + 3.3],
        [27.17, 0.017, z + 3.3],
        white,
      )
    }
  }
  // End cladding joins the outside rails without extending into the
  // working area. Team boxes and their approaches remain fully open.
  const edge = PIT_RIGHT + 0.18
  for (const [start, end] of [
    [-PIT_OUT, boxZ(0) - 18],
    [boxZ(teams.length - 1) + 18, -PIT_IN],
  ]) {
    const mid = (start + end) / 2
    body.box(edge + 0.23, 0.476, mid, 0.46, 0.955, end - start, concrete)
    detail.box(edge + 0.23, 0.953, mid, 0.525, 0.07, end - start, white)
    detail.box(edge + 0.23, 0.142, mid, 0.48, 0.19, end - start, steel)
    const panels = Math.ceil((end - start) / 15)
    const width = (end - start) / panels
    for (let i = 0; i < panels; i++) {
      const t = start + (i + 0.5) * width
      face(signs, edge - 0.033, 0.27, t, 0.588, width - 0.2, white, band(i % 3 === 1 ? 2 : 1))
      for (const z of [t - width * 0.5, t]) detail.box(edge + 0.3, 0.69, z + 0.06, 0.18, 1.37, 0.094, steel)
    }
    for (const z of [start + 0.12, end - 0.12]) {
      body.box(edge + 0.23, 0.56, z, 0.5, 1.12, 0.186, graphite)
      for (const y of [0.19, 0.58, 0.97]) detail.box(edge + 0.23, y, z, 0.514, 0.158, 0.211, 0xf6bd24)
    }
  }
  for (const z of [-PIT_OUT, -PIT_IN - 0.34]) stripe(detail, 16.14, z, 5.04, 0.34, white, 0.016)
  // Posts and backs of the speed restriction boards. The lamps and
  // printed faces use a shared atlas, seen head-on from the fast lane.
  for (const z of [pitIn, pitOut]) {
    const h = z === pitIn ? 2.45 : 2.23
    body.box(gateX, h * 0.5, z - 0.18, 0.13, h, 0.13, silver)
    body.box(gateX, 1.17, z - 0.18, 0.4, 0.29, 0.28, steel)
    body.box(gateX, h, z - 0.11, 1.05, 1.05, 0.18, ink)
    detail.box(gateX, h, z - 0.019, 1.01, 1.01, 0.024, white)
  }
  body.box(gateX, 3.49, pitOut - 0.14, 0.49, 1.42, 0.27, ink)
  for (const y of [3.03, 3.49, 3.95]) {
    detail.box(gateX, y + 0.173, pitOut + 0.1, 0.45, 0.046, 0.32, graphite)
  }
  // Protective cabinets and repeater markers along the pit wall.
  for (let z = -116; z < 376; z += 36) {
    body.box(15.38, 1.26, z, 0.48, 1.36, 0.83, steel)
    detail.box(15.63, 1.44, z, 0.06, 0.62, 0.69, 0xc83929)
    detail.box(15.67, 1.53, z, 0.036, 0.084, 0.52, white)
    detail.box(15.67, 1.53, z, 0.036, 0.41, 0.084, white)
  }
  for (let j = 0; j < 22; j++) {
    const z = 405 - j * 1.49
    const x = 13.98 + random() * 1.2
    if (j % 3 === 0 && Math.abs(z - 390) > 3.5) steward(section, x, 0, z, j % 6)
  }
  for (const z of [-133, 390]) {
    body.box(14.77, 1.36, z, 1.73, 2.72, 5.51, steel)
    face(signs, 13.88, 1.43, z, 1, 5.48, white, band(6))
    face(glazing, 15.65, 1.22, z, 1.35, -5.38, white)
    detail.box(15.66, 1.16, z, 0.087, 0.13, 5.56, teal)
    for (const side of [-1, 1]) {
      const t = z + side * 2.78
      glazing.quad(
        [13.98, 1.22, t],
        [15.56, 1.22, t],
        [15.56, 2.57, t],
        [13.98, 2.57, t],
        white,
        [0, 0, 0.34, 1],
      )
      detail.box(14.79, 1.15, t, 1.81, 0.13, 0.06, teal)
    }
    body.box(14.77, 2.79, z, 2.1, 0.19, 5.95, white)
  }
}

function pitWall(section, z, team, color) {
  const { body, detail, names, teamBand } = section
  body.box(14.93, 0.46, z, 1.86, 0.92, 9.61, ink)
  for (const t of [-4.69, 0, 4.69]) {
    body.box(14.03, 1.48, z + t, 0.11, 2.14, 0.13, steel)
    body.beam([14.03, 2.37, z + t], [15.74, 1.77, z + t], 0.09, silver)
    detail.box(15.81, 1.29, z + t, 0.074, 1.96, 0.08, steel)
  }
  // Pit-wall stations have open sides, a bank of screens and a thin
  // cantilevered rain cover. No part of the cover overhangs the raceway.
  body.box(14.93, 2.52, z, 2.21, 0.16, 9.84, white)
  detail.box(14.93, 2.61, z, 2.15, 0.048, 9.8, color)
  face(names, 13.8, 1.94, z, 0.65, 9.84, white, teamBand(team))
  face(names, 16.05, 1.98, z, 0.62, -9.84, white, teamBand(team))
  detail.box(15.93, 1.05, z, 0.08, 0.1, 9.56, steel)
  detail.box(15.93, 0.93, z, 0.071, 0.062, 9.56, color)
  for (let i = 0; i < 7; i++) {
    const s = z - 4.03 + i * 1.34
    detail.box(14.35, 1.26, s, 0.15, 0.52, 1.23, graphite)
    face(detail, 14.26, 1.02, s, 0.46, 1.16, glass)
    detail.box(15.56, 1.13, s, 0.19, 0.41, 0.51, graphite)
    detail.box(15.56, 1.36, s, 0.16, 0.12, 0.38, color)
    steward(section, 15.24, -0.33, s, (i % 2) + 8)
  }
  for (const n of [-1, 1]) {
    body.box(14.91, 1.59, z + 4.77 * n, 2.03, 1.34, 0.115, color)
    steward(section, 14.52, 0, z + 5.84 * n, n < 0 ? 7 : 8, 0.93)
  }
}

function serviceArea(section, z, col, i) {
  const { body, detail, names, random, teamBand } = section
  const space = 0x262933
  // A trolley of slicks parked against the garage opening.
  const wheelZ = z + 8.5
  detail.box(30.18, 0.14, wheelZ, 0.9, 0.18, 1.79, ink)
  for (const n of [-1, 1]) {
    const middle = wheelZ + n * 0.424
    const p = (j, y, r = 0.366) => [
      30.18 + r * Math.cos((j * Math.PI) / 6),
      y,
      middle + r * Math.sin((j * Math.PI) / 6),
    ]
    for (let j = 0; j < 12; j++) {
      for (let m = 0; m < 3; m++) {
        const y = 0.23 + m * 0.36
        detail.quad(p(j, y), p(j + 1, y), p(j + 1, y + 0.35), p(j, y + 0.35), 0x191c22)
      }
      detail.quad(p(j, 1.3), p(j + 1, 1.3), p(j + 1, 1.3, 0.23), p(j, 1.3, 0.23), 0x303138)
    }
  }
  for (const n of [-1, 1]) {
    body.box(29, 0.58, z + n * 4, 1.08, 1.18, 2.13, space)
    detail.box(29, 1.03, z + n * 4, 1.1, 0.29, 2.15, col)
    const cabinet = z + n * 4
    for (let k = 0; k < 4; k++) {
      stripe(detail, 28.58, cabinet - 0.86 + k * 0.5, 0.79, 0.28, graphite, 1.19)
      const y = 0.24 + k * 0.17
      face(detail, 28.44, y, cabinet, 0.052, 2.02, steel)
      detail.box(29, y, cabinet + 1.077, 0.99, 0.038, 0.036, steel)
    }
    for (const q of [-1, 1]) detail.box(28.99 + q * 0.51, 0.59, cabinet + 1.087, 0.056, 1.02, 0.049, silver)
    detail.box(29, 0.93, cabinet + 1.102, 0.5, 0.084, 0.059, ink)
    for (let j = 0; j < 3; j++) {
      const t = z + n * (5.64 + j * 1.81 + random() * 0.45)
      if (j === 1 && i % 2 === 1) continue
      const x = 28.28 + random() * 1.01
      steward(section, x, 0, t, i === 0 ? 10 + (j % 2) : 8 + (j % 2))
      stripe(detail, x - 0.42, t - 0.18, 0.64, 0.37, 0x706f6e)
    }
  }
  // The cantilever carries the permanent team ID and a separate release
  // signal. Only the selected team's dark panels are lit by pitVisuals.
  const front = z + boom
  body.box(30, 2.16, front, 0.25, 4.32, 0.25, steel)
  body.beam([30, 2.12, front], [27.98, 4.16, front], 0.17, silver)
  body.box(26.57, 4.29, front, 7.1, 0.23, 0.28, graphite)
  body.box(boxX, 4.01, front, 4.67, 0.94, 0.33, ink)
  body.box(boxX, 4.42, front, 4.72, 0.104, 0.36, col)
  detail.box(boxX, 3.515, front, 4.67, 0.14, 0.37, graphite)
  const p = (u, h) => [boxX + u, h, front + 0.187]
  names.quad(p(-2.28, 3.59), p(2.28, 3.59), p(2.28, 4.36), p(-2.28, 4.36), white, teamBand(i))
  for (const dx of [-0.86, 0.86]) detail.box(boxX + dx, 3.41, front, 0.073, 0.39, 0.12, silver)
  body.box(boxX, 2.96, front, 2.35, 0.72, 0.28, ink)
  detail.box(boxX, 3.34, front + 0.06, 2.39, 0.066, 0.47, graphite)
  // Low duplicate on the right-hand post, below the driver's halo.
  body.box(28.5, 1.06, front, 0.136, 2.12, 0.12, steel)
  body.box(28.5, 1.55, front, 1.45, 0.55, 0.21, ink)
  detail.box(28.5, 1.88, front, 1.44, 0.12, 0.22, col)
  for (const t of [0, 0.22, 0.44]) {
    const pos = (u) => [27.6 + 2.34 * u, 4.05 - 0.59 * Math.sin(Math.PI * u) - t, front - 0.12 + t * 0.1]
    for (let j = 0; j < 6; j++) rail(detail, pos(j / 6), pos((j + 1) / 6), 0.047, space)
  }
}

function garages(section, i) {
  const { body, detail, signs, names, glazing, random, teams, teamBand } = section
  const z = boxZ(i),
    col = teams[i].color
  // A trio of recessed garages per team sits below the continuous paddock.
  for (let j = -1; j <= 1; j++) {
    const t = z + 12 * j
    body.box(37.38, 2.35, t, 1.07, 4.73, 12, ink)
    body.box(33.96, 2.36, t - 5.77, 5.91, 4.72, 0.46, concrete)
    if (i === teams.length - 1 && j === 1) body.box(33.96, 2.36, t + 5.77, 5.91, 4.72, 0.46, concrete)
    if (j !== 0) {
      face(detail, 30.54, 4.41, t, 1.29, 11.96, 0x162331)
      face(detail, 30.52, 4.47, t, 0.1, 11.94, col)
    }
    face(names, 30.48, 4.41, t, 1.29, j === 0 ? 11.96 : 5.98, white, teamBand(i, j))
    // Roller shutters are partly open, exposing tool cabinets and lighting.
    const drop = random() < 0.13 ? 4.45 : 0.55 + random() * 1.09
    face(body, 31.48, 4.44 - drop, t, drop, 11.55, 0x838887)
    stripe(detail, 31.22, t - 5.68, 0.38, 11.4, 0x454851, 0.035)
    for (let k = 0; k < drop; k += 0.2) face(detail, 31.46, 4.44 - k, t, 0.04, 11.55, steel)
    face(detail, 31.42, 4.34 - drop, t, 0.16, 11.55, col)
    if (drop < 4) {
      face(detail, 36.79, 2.58, t, 0.24, 11.57, col)
      face(detail, 36.79, 2.24, t, 0.06, 11.57, silver)
      for (const n of [-1, 1]) {
        body.box(35.4, 0.72, t + n * 3.24, 1.02, 1.42, 3.67, graphite)
        detail.box(35.4, 1.18, t + n * 3.24, 1.04, 0.27, 3.71, col)
        detail.box(34.7, 3.99, t + n * 2.49, 0.24, 0.08, 3.55, white)
        detail.box(35.51, 1.94, t + n * 3.9, 0.11, 0.87, 1.31, glass)
        detail.box(35.51, 1.51, t + n * 3.9, 0.13, 0.047, 1.29, silver)
        for (let k = 0; k < 4; k++) face(detail, 34.85, 0.34 + k * 0.189, t + n * 3.24, 0.034, 3.61, steel)
        steward(section, 32 + random() * 1.32, 0, t + n * (2.38 + random() * 1.52), i === 0 ? 10 : 8)
      }
    }
    body.box(31.25, 7.83, t - 5.87, 1.27, 4.71, 0.31, silver)
    face(glazing, 32.61, 5.66, t, 4.31, 12, white)
    detail.box(30.64, 6.39, t, 0.082, 0.056, 12, silver)
    if (random() > 0.36) watcher(section, [31.49, 5.74, t - 5.18], [31.49, 5.74, t + 5.09], 1.47)
    face(glazing, 35.35, 10.64, t, 3.61, 12, 0xf2f6ff)
    for (let n = 0; n < 6; n++) {
      const left = t - 6 + n * 2
      const p = [26.55 + Math.sin((n * Math.PI) / 6) * 0.31, 15.72, left]
      detail.beam(p, [31.42, 14.31, left], 0.12, white, 0.13)
      detail.beam(p, [34.64, 15.48, left], 0.13, silver, 0.22)
      if (n % 2 === 0) detail.beam([31.42, 14.31, left], [34.61, 15.48, left], 0.15, steel)
    }
    for (let n = 0; n < 5; n++) {
      const x = 26.43 + n * 0.72
      detail.quad(
        [x, 15.76 - n * 0.047, t - 6],
        [x + 0.57, 15.56 - n * 0.047, t - 6],
        [x + 0.57, 15.56 - n * 0.047, t + 6],
        [x, 15.76 - n * 0.047, t + 6],
        white,
      )
    }
    body.beam([34.68, 10.44, t - 5.78], [32.42, 14.71, t - 5.78], 0.32, white)
    body.beam([32.43, 14.55, t - 5.78], [28.61, 14.36, t - 5.78], 0.24, steel)
    watcher(section, [30.94, 10.63, t - 5.28], [30.94, 10.63, t + 5.22], 1.49, 1.06)
    if (j === 0) flagpole(section, 30.72, 15.29, t, 5.16 + random() * 0.68)
  }
  body.box(45.7, 7.34, z, 15.9, 14.7, 36, 0xb9c5c8)
  if (i === teams.length - 1) {
    const end = z + 18
    // Window returns on the gable overlooking the pit entry.
    body.box(42.17, 7.4, end + 0.19, 23.15, 14.71, 0.42, 0xc8d0d1)
    for (const y of [1.24, 5.68, 10.74]) {
      for (const x of [31.94, 42.33]) {
        const p = (w, h) => [x + w, y + h, end + 0.42]
        glazing.quad(p(0, 0), p(9.92, 0), p(9.92, 3.32), p(0, 3.32), white)
      }
      body.box(42.17, y + 3.63, end + 0.67, 23.33, 0.32, 0.93, white)
    }
    const b = end + 1.15
    signs.quad([30.5, 9.2, b], [53.82, 9.2, b], [53.82, 10.86, b], [30.5, 10.86, b], white, band(4))
  }
  body.box(40.97, 5.04, z, 20.81, 1.21, 36, white)
  body.box(40.58, 10.19, z, 21.55, 1.08, 36, white)
  body.box(38.11, 14.98, z, 20.94, 0.81, 36, white)
  body.box(39.49, 14.51, z, 21.76, 0.19, 36, steel)
  for (const side of [-1, 1]) {
    face(signs, 29.76, 9.51, z + side * 9, 1.49, 17.97, white, band(i % 3 === 1 ? 3 : 1))
    if (i % 3 === 1) face(signs, 27.56, 14.59, z + side * 9, 0.75, 17.97, white, band(4))
  }
  for (let k = 0; k < 15; k++) upright(detail, [29.96, 10.84, z - 18 + k * 2.4], 1.31, 0.07, steel)
  for (const h of [11.39, 11.97]) detail.box(29.96, h, z, 0.091, 0.069, 36, silver)
  for (const h of [4.27, 5.75]) detail.box(30.58, h, z, 0.15, 0.14, 36, steel)
  serviceArea(section, z, col, i)
  pitWall(section, z + 7.4, i, col)
}

function control(section) {
  const { body, detail, glazing, signs } = section
  // Curved, stepped glass control room facing the pit exit, with a
  // projecting viewing terrace along the grid side.
  body.box(42.8, 3.17, -84.5, 23.6, 6.4, 60.8, concrete)
  for (let n = 0; n < 5; n++) {
    face(glazing, 30.96, 1.1, -60.3 - n * 12, 4.11, 11.5, white)
    body.box(30.51, 3.1, -66.12 - n * 12, 1.12, 6.25, 0.49, silver)
  }
  body.box(41.43, 6.04, -84.61, 26.15, 1.25, 60.98, white)
  const corner = (a, y, d) => [37.68 - Math.cos(a) * d, y, -79.42 + Math.sin(a) * d]
  for (let n = 0; n < 3; n++) {
    const k = 6.62 + 4.34 * n,
      r = 7.51 + n * 0.84
    body.box(45.37, k + 1.9, -91.38, 15.45, 3.92, 47.19, steel)
    for (let j = -3; j < 5; j++) {
      const a = (Math.max(0, j) * Math.PI) / 10,
        b = (Math.max(0, j + 1) * Math.PI) / 10
      const p = (t, h, d, offset) => {
        const q = corner(t, h, d)
        q[2] += Math.min(0, offset) * 11.85
        return q
      }
      const shell = (batch, y, h, s, t, c) =>
        batch.quad(p(a, y, s, j), p(b, y, s, j + 1), p(b, h, t, j + 1), p(a, h, t, j), c)
      shell(glazing, k, k + 3.76, r, r + 0.84, white)
      shell(body, k + 3.72, k + 3.72, r + 0.81, r + 2.19, steel)
      shell(body, k + 3.72, k + 4.36, r + 2.16, r + 2.16, white)
      shell(body, k + 4.36, k + 4.36, 0, r + 2.16, white)
      detail.beam(p(a, k, r + 0.02, j), p(a, k + 3.91, r + 0.89, j), 0.104, silver)
    }
    face(glazing, 30.55, k, -61.66, 3.74, 14.88, white)
    body.box(40.15, k + 4, -61.66, 23.53, 0.69, 14.88, white)
  }
  face(signs, 26.22, 14.2, -95.84, 2.73, 31.12, white, band(5))
  body.box(26.79, 15.56, -95.84, 1.05, 2.72, 31.14, ink)
  for (let i = 0; i < 6; i++) flagpole(section, 29.67, 19.68, -111.04 + 5.66 * i, 6.45)
  // Trackside broadcast and timing mast.
  body.box(43.21, 26.43, -95.53, 6.12, 16.1, 8.42, graphite)
  for (let n = 0; n < 6; n++) {
    const h = 21.34 + n * 2.22
    body.box(43.21, h, -95.53, 6.71, 0.19, 8.99, silver)
    face(glazing, 40.11, h + 0.08, -95.53, 2.02, 8.41, 0xb3c7cb)
    glazing.quad(
      [40.1, h + 0.08, -91.29],
      [46.32, h + 0.08, -91.29],
      [46.32, h + 2.16, -91.29],
      [40.1, h + 2.16, -91.29],
      white,
    )
  }
  for (const x of [41.54, 43.21, 44.81]) {
    detail.box(x, 37.56, -95.58, 0.18, 8, 0.18, steel)
    detail.box(x, 41.59, -95.58, 0.31, 0.35, 0.31, 0xd52232)
  }
  body.box(43.21, 34.62, -95.53, 7.87, 0.57, 10.41, white)
  body.box(43.21, 33.48, -95.53, 6.61, 1.53, 9.31, teal)
}

export function pitComplex(section, count) {
  section('Pit lane', pitLane)
  section('Race control', control)
  for (let i = 0; i < count; i += 6) {
    section('Garages ' + i, (b) => {
      for (let j = i; j < Math.min(count, i + 6); j++) garages(b, j)
    })
  }
}
