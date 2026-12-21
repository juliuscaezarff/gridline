import * as T from 'three'
import { Batch } from './venue-batch.js'

export const white = 0xeef1ed,
  silver = 0xb0b9bb,
  steel = 0x667078,
  graphite = 0x232b34,
  teal = 0x007f79

function canvasMap(width, height, draw) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  draw(canvas.getContext('2d'), width, height)
  const texture = new T.CanvasTexture(canvas)
  texture.colorSpace = T.SRGBColorSpace
  texture.anisotropy = 8
  return texture
}

function lettering(g, label, x, y, w, h, ink, italic = true) {
  g.save()
  g.font = (italic ? 'italic ' : '') + '900 128px Arial, sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'alphabetic'
  g.fillStyle = ink
  g.translate(x, y)
  g.scale(w / g.measureText(label).width, h / 92)
  g.fillText(label, 0, 46)
  g.restore()
}

export function flag(g, x, y, w, h) {
  g.save()
  g.translate(x, y)
  g.scale(w / 280, h / 140)
  for (let i = 0; i < 14; i++) {
    g.fillStyle = i % 2 ? '#fff' : '#d51e30'
    g.fillRect(0, 10 * i, 280, 10)
  }
  g.fillStyle = '#142862'
  g.fillRect(0, 0, 140, 80)
  const disc = (x, y, r, col) => {
    g.fillStyle = col
    g.beginPath()
    g.arc(x, y, r, 0, 2 * Math.PI)
    g.fill()
  }
  disc(58, 40, 30, '#ffd431')
  disc(65, 40, 26.5, '#142862')
  g.fillStyle = '#ffd431'
  g.beginPath()
  for (let i = 0; i < 28; i++) {
    const a = (i * Math.PI) / 14,
      r = i % 2 ? 10 : 23
    g.lineTo(90 + Math.cos(a) * r, 40 + Math.sin(a) * r)
  }
  g.fill()
  g.restore()
}

const sponsorBands = 8
export const band = (i) => [0.002, 1 - (i + 1) / sponsorBands + 0.002, 0.998, 1 - i / sponsorBands - 0.002]
function teamBand(teams, i, driver = 0) {
  const u = driver === 0 ? 0 : driver < 0 ? 0.5 : 0.75
  return [
    u + 0.002,
    1 - (i + 1) / teams.length + 0.005,
    u + (driver === 0 ? 0.5 : 0.25) - 0.002,
    1 - i / teams.length - 0.005,
  ]
}

function hoardings() {
  return canvasMap(2048, 2048, (g, w) => {
    const bar = (i, bg) => {
      g.fillStyle = bg
      g.fillRect(0, i * 256, w, 256)
    }
    const stripes = (x, y, scale, col) => {
      g.fillStyle = col
      for (let i = 0; i < 3; i++) {
        const p = x + scale * i * 62
        g.beginPath()
        g.moveTo(p, y + 77)
        g.lineTo(p + 45 * scale, y + 77)
        g.lineTo(p + 106 * scale, y - 77)
        g.lineTo(p + 61 * scale, y - 77)
        g.fill()
      }
    }
    // A single original event livery wraps the bridge front and rear.
    const gradient = g.createLinearGradient(0, 0, w, 0)
    gradient.addColorStop(0, '#083634')
    gradient.addColorStop(0.34, '#111922')
    gradient.addColorStop(0.66, '#111922')
    gradient.addColorStop(1, '#083634')
    bar(0, gradient)
    for (let x = -100; x < w; x += 38) {
      g.fillStyle = '#ffffff05'
      g.beginPath()
      g.moveTo(x, 256)
      g.lineTo(x + 7, 256)
      g.lineTo(x + 120, 0)
      g.lineTo(x + 113, 0)
      g.fill()
    }
    flag(g, 64, 71, 214, 114)
    lettering(g, 'S E P A N G', 470, 130, 292, 81, '#faffff')
    stripes(723, 128, 0.48, '#ff2839')
    lettering(g, 'GRIDLINE', 990, 128, 378, 140, '#ffffff')
    lettering(g, 'GP', 1266, 128, 132, 140, '#ff2635')
    lettering(g, 'M A L A Y S I A', 1545, 130, 349, 79, '#faffff')
    flag(g, 1775, 71, 212, 114)
    bar(1, '#047e79')
    for (let i = 0; i < 2; i++) {
      const x = 1024 * i
      lettering(g, 'S E P A N G', x + 512, 383, 769, 118, 'white')
      g.fillStyle = '#ffffff'
      g.fillRect(x + 136, 471, 738, 7)
    }
    bar(2, '#ebf0ed')
    for (let i = 0; i < 2; i++) {
      const x = 1024 * i
      stripes(x + 78, 639, 0.94, '#ea222e')
      lettering(g, 'GRIDLINE', x + 632, 639, 651, 135, '#172333')
    }
    bar(3, '#152432')
    lettering(g, 'P A D D O C K   C L U B', 1024, 898, 1460, 123, '#faf4e2', false)
    bar(4, '#162847')
    flag(g, 105, 1054, 342, 182)
    lettering(g, 'M A L A Y S I A', 1197, 1151, 1300, 138, 'white', false)
    bar(5, '#0f2830')
    lettering(g, 'R A C E   C O N T R O L', 1024, 1406, 1660, 135, '#ffffff', false)
    bar(6, '#ffffff')
    for (let x = 0; x < 2048; x += 64)
      for (let i = 0; i < 4; i++)
        if ((x / 64 + i) % 2 === 0) {
          g.fillStyle = '#12171e'
          g.fillRect(x, 1536 + 64 * i, 64, 64)
        }
    bar(7, '#fff')
    flag(g, 0, 1792, w, 256)
  })
}

function teamMap(teams, drivers) {
  return canvasMap(2048, teams.length * 128, (g, w) => {
    teams.forEach(({ team, color }, i) => {
      const top = i * 128
      g.fillStyle = '#17202c'
      g.fillRect(0, top, w, 128)
      g.fillStyle = color
      g.fillRect(0, top, 132, 128)
      g.fillRect(966, top, 58, 128)
      lettering(
        g,
        String(i + 1).padStart(2, '0'),
        64,
        top + 64,
        80,
        68,
        new T.Color(color).getHSL({}).l > 0.64 ? '#101922' : '#f4f3ee',
        false,
      )
      lettering(g, team.toUpperCase(), 547, top + 64, Math.min(715, team.length * 77), 66, '#fff')
      for (let j = 0; j < 2; j++) {
        const d = drivers?.[i * 2 + j] ?? { num: i + 1, tag: j ? 'BAY B' : 'BAY A' },
          x = 1024 + 512 * j
        g.fillStyle = '#1b2534'
        g.fillRect(x, top, 512, 128)
        g.fillStyle = color
        g.fillRect(x + 2, top + 3, 111, 122)
        g.fillRect(x + 113, top + 117, 400, 8)
        const shade = new T.Color(color).getHSL({}).l > 0.62 ? '#161c24' : '#ffffff'
        lettering(g, String(d.num), x + 55, top + 64, 63, 65, shade)
        lettering(g, d.tag, x + 303, top + 64, 236, 57, '#fcfeff', false)
      }
    })
  })
}

// Crossed strips keep small stanchions solid from oblique views while
// using four triangles instead of a separate solid box per upright.
export function upright(batch, [x, h, z], height, size, col) {
  for (const [a, b] of [
    [size / 2, 0],
    [0, size / 2],
  ]) {
    batch.quad(
      [x - a, h, z - b],
      [x + a, h, z + b],
      [x + a, h + height, z + b],
      [x - a, h + height, z - b],
      col,
    )
  }
}

// The fabric darkens at its tension points and changes shade slightly
// between the stitched panels. Geometry supplies the folds and ribs.
function fabric() {
  return canvasMap(512, 512, (g, w, h) => {
    g.fillStyle = '#ffffff'
    g.fillRect(0, 0, w, h)
    for (let i = 0; i < 18; i++) {
      const x = (i * w) / 18
      g.fillStyle = i % 3 ? '#6d695710' : '#6d695719'
      g.fillRect(x, 0, w / 18, h)
      g.fillStyle = '#69615235'
      g.fillRect(x, 0, 1, h)
    }
    for (const x of [0, w])
      for (const y of [0, h * 0.74]) {
        const shade = g.createRadialGradient(x, y, 0, x, y, w * 0.35)
        shade.addColorStop(0, '#392d206e')
        shade.addColorStop(1, '#443f2d00')
        g.fillStyle = shade
        g.fillRect(0, 0, w, h)
      }
  })
}

function windows(random) {
  return canvasMap(1024, 384, (g, w, h) => {
    const sky = g.createLinearGradient(0, 0, 0, h)
    for (const [p, c] of [
      [0, '#172b31'],
      [0.2, '#426571'],
      [0.52, '#91b1b9'],
      [0.54, '#618184'],
      [0.86, '#263b41'],
      [1, '#243439'],
    ])
      sky.addColorStop(p, c)
    g.fillStyle = sky
    g.fillRect(0, 0, w, h)
    g.fillStyle = '#14242c7d'
    g.beginPath()
    g.moveTo(0, h)
    for (let x = 0; x <= w; x += 4) g.lineTo(x, 192 + Math.sin(x * 0.019) * 16 + random() * 14)
    g.lineTo(w, h)
    g.fill()
    for (let x = 0; x < w; x += 128) {
      g.fillStyle = 'rgba(24,36,45,' + random() * 0.32 + ')'
      g.fillRect(x, 0, 128, h)
      g.fillStyle = '#17272d'
      g.fillRect(x, 0, 6, h)
      g.fillStyle = '#e6f6f9'
      g.fillRect(x + 6, 0, 2, h)
      if (random() > 0.3) {
        g.fillStyle = '#fff9d6b6'
        g.fillRect(x + 30, 42, 76, 4)
        g.fillStyle = '#fff9d670'
        g.fillRect(x + 43, 74, 54, 3)
      }
      g.fillStyle = '#2f4755'
      g.fillRect(x, 90, 128, 6)
      g.fillStyle = '#101c2b'
      g.fillRect(x, h - 29, 128, 22)
      g.fillStyle = '#c7d1cd'
      g.fillRect(x, h - 8, 128, 6)
    }
  })
}

// Thin rails use one double-sided vertical ribbon, with solid beams reserved
// for columns and girders. Keep finishes in separate batches per section so
// the long banks are culled around the rest of the circuit.
export function rail(batch, p, q, size, col) {
  const offset = (v, f) => [v[0], v[1] + f * size, v[2]]
  batch.quad(offset(p, -0.5), offset(q, -0.5), offset(q, 0.5), offset(p, 0.5), col)
}

export function watcher({ fans, random }, a, b, h, shade = 1) {
  const u = random(),
    v = Math.floor(random() * 4) * 0.25
  const k = shade * (0.77 + random() * 0.23)
  const width = Math.hypot(b[0] - a[0], b[2] - a[2])
  const top = (p) => [p[0], p[1] + h, p[2]]
  fans.quad(a, b, top(b), top(a), new T.Color(k, k, k * 1.02), [
    u,
    v + 0.019,
    u + ((random() > 0.5 ? 1 : -1) * width) / 8.6,
    v + 0.19,
  ])
}

export function steward({ officials, random }, x, y, z, type, angle = 0.82) {
  const h = 1.7 + random() * 0.16
  const p = (t, l) => [x + Math.cos(angle) * t * h * 0.26, y + l * h, z + Math.sin(angle) * t * h * 0.26]
  const u = (type % 6) / 6
  const uv = type < 6 ? [u + 0.002, 0.526, u + 0.165, 0.999] : [u + 0.002, 0.007, u + 0.165, 0.503]
  if (random() < 0.5) [uv[0], uv[2]] = [uv[2], uv[0]]
  officials.quad(p(-1, 0), p(1, 0), p(1, 1), p(-1, 1), white, uv)
}

export function venueSections(scene, crowd, staff, random, teams, drivers) {
  const common = { vertexColors: true, side: T.DoubleSide }
  const metal = new T.MeshLambertMaterial(common)
  const print = (map) => new T.MeshLambertMaterial({ ...common, map })
  const textiles = new T.MeshLambertMaterial({ ...common, map: fabric(), emissive: 0x444341 })
  const finishes = {
    body: metal,
    detail: metal,
    canvas: textiles,
    signs: print(hoardings()),
    names: print(teamMap(teams, drivers)),
    glazing: new T.MeshStandardMaterial({
      ...common,
      map: windows(random),
      metalness: 0.38,
      roughness: 0.225,
    }),
    fans: new T.MeshLambertMaterial({ ...common, map: crowd, alphaTest: 0.38, alphaToCoverage: true }),
    officials:
      staff && new T.MeshLambertMaterial({ ...common, map: staff, alphaTest: 0.78, alphaToCoverage: true }),
  }
  return (name, create) => {
    const sections = { random, teams, teamBand: (i, driver) => teamBand(teams, i, driver) }
    for (const key of Object.keys(finishes)) sections[key] = new Batch()
    create(sections)
    for (const [key, material] of Object.entries(finishes)) {
      const batch = sections[key]
      if (!material || !batch.index.length) continue
      const mesh = batch.build(scene, material, key === 'body' || key === 'canvas')
      mesh.name = name + ' ' + key
    }
  }
}
