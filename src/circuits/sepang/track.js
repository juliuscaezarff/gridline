// Local metric coordinates derived from Tomislav Bacinger's my-1999.geojson.
// See public/circuit-license.txt. The start straight points towards -Z.
const route = [
  [0.0, 0.0],
  [-0.0, -300.78],
  [2.24, -314.42],
  [9.47, -326.3],
  [19.14, -334.09],
  [31.72, -337.73],
  [45.5, -337.15],
  [59.5, -330.99],
  [69.4, -318.47],
  [73.1, -302.34],
  [67.93, -284.27],
  [52.93, -251.18],
  [53.87, -239.62],
  [62.61, -229.21],
  [73.99, -225.15],
  [89.54, -226.99],
  [105.89, -235.89],
  [136.29, -256.79],
  [154.5, -265.21],
  [175.64, -269.94],
  [196.62, -271.33],
  [220.11, -269.39],
  [277.49, -258.99],
  [303.9, -247.67],
  [330.43, -231.11],
  [347.08, -215.25],
  [365.32, -191.46],
  [378.7, -166.96],
  [385.67, -141.87],
  [419.06, -1.38],
  [450.97, 104.34],
  [475.03, 175.3],
  [491.45, 221.12],
  [496.4, 236.9],
  [495.02, 248.27],
  [488.0, 257.61],
  [475.29, 260.13],
  [367.45, 270.42],
  [311.75, 277.53],
  [244.02, 288.45],
  [217.43, 298.29],
  [198.05, 310.18],
  [177.75, 331.69],
  [163.69, 353.49],
  [156.17, 375.71],
  [153.34, 397.88],
  [155.13, 423.55],
  [163.08, 450.28],
  [174.75, 469.74],
  [210.25, 508.77],
  [219.44, 527.25],
  [226.7, 555.71],
  [225.53, 579.35],
  [220.51, 602.34],
  [211.21, 620.52],
  [196.41, 636.24],
  [-49.31, 818.27],
  [-60.59, 818.45],
  [-72.95, 812.76],
  [-146.94, 772.23],
  [-153.29, 761.34],
  [-155.17, 748.93],
  [-150.7, 564.64],
  [-156.69, 390.74],
  [-164.43, 295.04],
  [-171.01, 285.47],
  [-182.85, 281.6],
  [-197.02, 288.46],
  [-239.8, 352.69],
  [-255.86, 366.19],
  [-278.65, 374.68],
  [-301.91, 378.0],
  [-334.43, 374.54],
  [-361.44, 367.86],
  [-387.64, 359.57],
  [-420.45, 340.71],
  [-453.38, 313.82],
  [-460.61, 299.96],
  [-461.68, 287.17],
  [-457.84, 273.11],
  [-449.48, 262.32],
  [-258.72, 66.18],
  [-252.07, 51.9],
  [-249.41, 33.07],
  [-252.91, 11.94],
  [-285.94, -68.01],
  [-290.68, -89.02],
  [-292.0, -113.64],
  [-290.01, -134.99],
  [-279.53, -174.25],
  [-266.1, -200.44],
  [-250.69, -216.89],
  [-217.72, -237.92],
  [-193.76, -244.3],
  [-179.48, -244.35],
  [-164.33, -233.18],
  [-157.32, -211.32],
  [-72.55, 635.82],
  [-63.01, 648.64],
  [-43.56, 659.05],
  [-26.35, 656.01],
  [-7, 642.14],
  [0, 617.55],
]
export const LENGTH = 5543
export const HALF_WIDTH = 8
export const wrap = (s) => s - Math.floor(s / LENGTH) * LENGTH
const step = 0.5,
  count = LENGTH / step
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x))
const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t))
function resample(points) {
  const distances = [0]
  for (let i = 0; i < points.length; i++) {
    const [x, z] = points[i],
      [u, v] = points[(i + 1) % points.length]
    distances.push(distances.at(-1) + Math.hypot(u - x, v - z))
  }
  let i = 0
  const path = Array.from({ length: count }, (_, k) => {
    const s = (k * distances.at(-1)) / count
    while (distances[i + 1] < s) i++
    const t = (s - distances[i]) / (distances[i + 1] - distances[i])
    const a = points[i],
      b = points[(i + 1) % points.length]
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
  })
  return { path, length: distances.at(-1) }
}
// Filter the survey points in distance space. The second arc-length pass
// gives equal motion per metre at the hairpins and down both straights.
const coarse = resample(route).path
const kernel = Array.from({ length: 149 }, (_, j) => Math.exp(-((((j - 74) * step) / 10.6) ** 2) * 0.5))
const total = kernel.reduce((a, b) => a + b, 0)
const filtered = coarse.map((p, i) => {
  let x = 0,
    z = 0
  for (let j = 0; j < kernel.length; j++) {
    const v = coarse[(i + j - 74 + count) % count]
    x += v[0] * kernel[j]
    z += v[1] * kernel[j]
  }
  return [x / total, z / total]
})
const road = resample(filtered),
  scale = LENGTH / road.length

// The rise of the terrain, kerb extents and escape areas are an interpretation.
// Both long straights and the pit apron share a level datum.
const heights = [
  [0, 0],
  [255, 0],
  [383, -1.9],
  [506, -6.8],
  [697, -10],
  [916, -7.6],
  [1308, 7.6],
  [1520, 5.4],
  [1724, 1.4],
  [1950, 4.2],
  [2270, 1.6],
  [2450, 3.8],
  [2630, 2.3],
  [2882, -2.2],
  [3037, 3.4],
  [3245, 12],
  [3410, 7.6],
  [3580, 4.4],
  [3770, 5.7],
  [3978, 0],
  [4820, 0],
  [4900, 0.62],
  [4980, 0],
  [LENGTH, 0],
]
const corners = [
  ['First right', 273, 443, 35, 1],
  ['Turn 2', 443, 549, 21, -1],
  ['Turn 3', 565, 910, 117, 1],
  ['Turn 4', 1262, 1340, 25, 1],
  ['Fast left', 1543, 1809, 101, -1],
  ['Turn 6', 1810, 1990, 93, 1],
  ['Turn 7', 2246, 2322, 43, 1],
  ['Turn 8', 2365, 2436, 47, 1],
  ['Hairpin', 2838, 2942, 19, -1],
  ['Turn 10', 2966, 3106, 74, 1],
  ['Turn 11', 3120, 3297, 41, 1],
  ['Turn 12', 3528, 3627, 68, -1],
  ['Turn 13', 3670, 3877, 117, 1],
  ['Turn 14', 3880, 3996, 34, 1],
  ['Final hairpin', 4792, 4956, 33, -1],
]
export const TURNS = corners.map(([name, s, end, r, dir], i) => ({ name, n: i + 1, s, end, r, dir }))
// [station, road half-width, left barrier offset, right barrier offset].
// The two sides open independently around the outside of each turn.
const sections = [
  [0, 9.5, 15, 13],
  [126, 9.5, 15, 13],
  [165, 9.6, 16, 13],
  [240, 10.7, 29, 16],
  [302, 11, 56, 18],
  [385, 10.6, 52, 17],
  [422, 9.1, 30, 17],
  [458, 8.25, 13, 24],
  [486, 8, 12.4, 36],
  [525, 8.15, 13.5, 39],
  [573, 8.5, 27, 26],
  [638, 8.7, 43, 22],
  [811, 8.25, 47, 21],
  [978, 8, 29, 24],
  [1130, 8.4, 28, 26],
  [1222, 8.8, 41, 17],
  [1292, 9.3, 59, 13.7],
  [1326, 9.1, 56, 14],
  [1413, 8.2, 32, 18],
  [1520, 8, 20, 31],
  [1661, 8.25, 22, 47],
  [1760, 8.2, 26, 48],
  [1832, 8, 40, 24],
  [1935, 8.65, 50, 21],
  [2057, 8, 27, 23],
  [2170, 8.3, 32, 22],
  [2265, 9.3, 54, 16],
  [2312, 9, 54, 16.5],
  [2390, 9.1, 56, 15],
  [2434, 8.8, 51, 17.5],
  [2553, 8, 22, 21],
  [2748, 8.6, 19, 25],
  [2817, 9.4, 17, 33],
  [2858, 9.49, 13.35, 33.5],
  [2872, 9.5, 12.7, 41],
  [2895, 9.2, 12.7, 52],
  [2939, 8.5, 15, 39],
  [3035, 8.35, 43, 22],
  [3165, 8.2, 37, 23],
  [3241, 8.7, 49, 16],
  [3308, 8.5, 45, 18],
  [3452, 8.1, 22, 31],
  [3564, 8.4, 20, 46],
  [3621, 8.3, 30, 36],
  [3721, 8.6, 45, 20],
  [3838, 8.8, 51, 20],
  [3941, 9.6, 48, 17],
  [4000, 9.2, 42, 19],
  [4160, 8.5, 17, 19],
  [4580, 8.5, 17, 21],
  [4723, 9.4, 18, 32],
  [4822, 10.5, 19, 53],
  [4880, 10.8, 19, 59],
  [4931, 10.4, 18, 49],
  [4995, 9.5, 15, 30],
  [5100, 9.5, 15, 13],
  [LENGTH, 9.5, 15, 13],
]
function interpolate(rows, s, column) {
  let j = 1
  while (j < rows.length - 1 && s > rows[j][0]) j++
  const a = rows[j - 1],
    b = rows[j]
  return a[column] + (b[column] - a[column]) * smooth((s - a[0]) / (b[0] - a[0]))
}
const path = road.path.map(([x, z], i) => {
  const s = i * step
  const turn = TURNS.find((t) => s > t.s - 3 && s < t.end + 9)
  const width = interpolate(sections, s, 1)
  const p = { x: x * scale, z: z * scale, y: interpolate(heights, s, 1), width }
  // Inside kerbs lead the corner. The outer exit strip extends farther.
  for (const side of [-1, 1]) {
    const left = side < 0
    const barrier = interpolate(sections, s, left ? 2 : 3)
    const kerb = turn && (side === turn.dir || s > turn.s + (turn.end - turn.s) * 0.46)
    const pit = s < 150 || s >= LENGTH - 441
    const outside = barrier > 32
    const painted = kerb ? (outside ? 4.25 : 2.48) : outside ? 2.7 : 1
    p[left ? 'left' : 'right'] = barrier
    p[left ? 'kerbL' : 'kerbR'] = !!kerb
    p[left ? 'paintL' : 'paintR'] = pit ? barrier : Math.min(width + painted, barrier - 0.58)
    // Gravel after a narrow grass strip, progressively wider in the traps.
    p[left ? 'trapL' : 'trapR'] = Math.max(
      width + painted + 0.45,
      barrier - clamp((barrier - 27) * 0.87, 0, 30),
    )
  }
  return p
})
const at = (i) => path[(i + count) % count]
const delta = (a) => Math.atan2(Math.sin(a), Math.cos(a))
for (let i = 0; i < count; i++) {
  const a = at(i - 1),
    b = at(i + 1)
  path[i].angle = Math.atan2(b.x - a.x, a.z - b.z)
}
for (let i = 0; i < count; i++) path[i].k = delta(at(i + 1).angle - at(i - 1).angle) / (2 * step)
export function sample(s) {
  const u = wrap(s) / step,
    i = Math.floor(u) % count,
    t = u - Math.floor(u)
  const a = path[i],
    b = at(i + 1)
  return {
    x: a.x + (b.x - a.x) * t,
    z: a.z + (b.z - a.z) * t,
    y: a.y + (b.y - a.y) * t,
    angle: a.angle + delta(b.angle - a.angle) * t,
    k: a.k + (b.k - a.k) * t,
    width: a.width + (b.width - a.width) * t,
    left: a.left + (b.left - a.left) * t,
    right: a.right + (b.right - a.right) * t,
    kerbL: a.kerbL,
    kerbR: a.kerbR,
    paintL: a.paintL + (b.paintL - a.paintL) * t,
    paintR: a.paintR + (b.paintR - a.paintR) * t,
    trapL: a.trapL + (b.trapL - a.trapL) * t,
    trapR: a.trapR + (b.trapR - a.trapR) * t,
  }
}
export function locate(s, d = 0, h = 0) {
  const p = sample(s)
  p.x += d * Math.cos(p.angle)
  p.z += d * Math.sin(p.angle)
  p.y += h
  return p
}
export function surfaceAt(p, d) {
  const x = Math.abs(d),
    left = d < 0
  if (x <= p.width) return 'asphalt'
  if (x <= p.width + 1.39 && (left ? p.kerbL : p.kerbR)) return 'kerb'
  if (x <= (left ? p.paintL : p.paintR)) return 'paint'
  return x >= (left ? p.trapL : p.trapR) ? 'gravel' : 'grass'
}
