import * as T from 'three'
import { Batch } from './venue-batch.js'
import { drivers } from '../race/roster.js'
import { boxZ, boom, gateX, pitIn, pitOut } from './venue-pits.js'
import {
  BOX_X as boxX,
  FAST_LANE,
  PIT_IN,
  PIT_OUT,
  PIT_RIGHT,
  PIT_SPEED,
  teamOf,
} from '../circuits/sepang/pitlane.js'

function canvasTexture(w, h) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 8
  return map
}

// A single apron tile covers one team. All dimensions, including the
// wheel guides, are in the same metre coordinates as the physical boxes.
function lanePaint() {
  const map = canvasTexture(1024, 2048)
  const g = map.image.getContext('2d')
  g.scale(map.image.width / 16, map.image.height / 36)
  g.translate(-16, 18)
  const white = '#edeee7',
    yellow = '#ffcf26'
  let seed = 824237
  const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const rect = (x, z, w, l, col) => {
    g.fillStyle = col
    g.fillRect(x, z, w, l)
  }
  const line = (x, z, a, b, w, col) => {
    g.strokeStyle = col
    g.lineWidth = w
    g.beginPath()
    g.moveTo(x, z)
    g.lineTo(a, b)
    g.stroke()
  }
  // Service road, expansion joints, recessed linear drain beside garages.
  rect(16, -18, 16, 36, '#53565f')
  for (let k = 0; k < 6; k++) {
    for (const x of [22, 26.55]) {
      const z = k * 6 - 18
      rect(x, z, 4.55, 6, rnd() < 0.6 ? '#aaa9a3' : '#a7a8a5')
      rect(x, z, 0.028, 6, '#686a6c')
      rect(x, z, 4.55, 0.039, '#646668')
    }
  }
  rect(31.1, -18, 0.9, 36, '#7f837e')
  rect(30.3, -18, 0.3, 36, '#3b3e41')
  for (let z = -18; z < 17.95; z += 0.104) rect(30.32, z, 0.26, 0.037, '#747576')
  // Thin tyre tracks in the fast lane and less regular arcs from boxes.
  for (const dir of [-1, 1]) {
    for (let j = 0; j < 55; j++) {
      const offset = 0.81 * dir + (rnd() - 0.5) * 0.59
      const size = 0.02 + rnd() * 0.097
      const x = FAST_LANE + offset
      line(x, -18, x + rnd() * 0.13, 18, size, '#0f152005')
      for (const end of [-1, 1]) {
        g.strokeStyle = end === 1 ? '#36272106' : '#2524280b'
        g.lineWidth = size
        g.beginPath()
        g.moveTo(boxX + offset, end * (1.37 + rnd() * 0.83))
        g.bezierCurveTo(
          boxX + offset,
          end * 6.6,
          24.3 + offset,
          end * (7.1 + rnd()),
          x,
          end * (12.54 + rnd() * 3.6),
        )
        g.stroke()
      }
    }
  }
  for (let i = 0; i < 1750; i++) {
    const x = 22.9 + rnd() * 6.97,
      z = rnd() * 10.3 - 5.15
    rect(x, z, 0.025 + rnd() * 0.052, 0.02 + rnd() * 0.084, '#21202424')
  }
  // Contrasting division between the fast lane and working lane.
  rect(16.02, -18, 0.16, 36, white)
  rect(21.18, -18, 0.9, 36, white)
  rect(21.32, -18, 0.62, 36, '#c33a3b')
  rect(22.51, -18, 0.104, 36, yellow)
  rect(PIT_RIGHT, -18, 0.12, 36, yellow)
  for (let z = -18; z < 18; z += 1.5) {
    line(PIT_RIGHT + 0.22, z, PIT_RIGHT + 0.53, z + 0.4, 0.087, '#d3b155')
  }
  for (let z = -18; z < 18; z += 3) {
    rect(21.53, z, 0.2, 0.064, white)
    rect(21.53, z + 0.1, 0.2, 0.064, white)
  }
  for (let z = -18; z < 18; z += 1.5) {
    line(30.9, z, 31.78, z + 0.96, 0.13, '#d1b953')
  }
  // Front and rear wheel positions. The long centre line and arrowheads
  // remain visible over the nose as the driver turns into the box.
  for (const dir of [-1, 1]) {
    const edge = boxX + dir * 1.9
    rect(edge - 0.067, -3.55, 0.134, 7.1, white)
    for (const side of [-1, 1]) {
      const y = side * 1.79
      line(edge, side * 3.5, boxX + dir * 0.37, side * 3.5, 0.149, white)
      line(boxX + dir * 0.48, y, boxX + dir * 1.56, y, 0.15, yellow)
      line(boxX + dir * 1.12, y - 0.51, boxX + dir * 1.12, y + 0.51, 0.15, yellow)
    }
    for (const z of [4.11, 6.9, 9.69]) line(boxX, z, boxX + dir * 0.59, z + 0.92, 0.16, yellow)
  }
  rect(boxX - 0.062, -4.63, 0.124, 8.13, yellow)
  rect(boxX - 0.44, -4.66, 0.88, 0.16, yellow)
  // Work the pigment into the aggregate so painted edges are not sterile.
  for (let j = 0; j < 11000; j++) {
    rect(
      16 + rnd() * 16,
      -18 + rnd() * 36,
      0.02 + rnd() * 0.032,
      0.03 + rnd() * 0.042,
      rnd() < 0.5 ? '#17182422' : '#fffadb12',
    )
  }
  return map
}

function paving(scene, grit) {
  const boxes = drivers.length / 2
  const batch = new Batch()
  const ground = (a, b, u = 0) =>
    batch.quad([16, 0, b], [32, 0, b], [32, 0, a], [16, 0, a], 0xffffff, [0, u, 1, 1])
  for (let i = 0; i < boxes; i++) ground(boxZ(i) - 18, boxZ(i) + 18)
  // Reuse only the unmarked end of the slab beyond the garages.
  for (const [a, b] of [
    [-PIT_OUT, boxZ(0) - 18],
    [boxZ(boxes - 1) + 18, -PIT_IN],
  ]) {
    for (let z = a; z < b; z += 6) {
      const end = Math.min(z + 6, b)
      ground(z, end, 1 - (end - z) / 36)
    }
  }
  const mat = new T.MeshStandardMaterial({ map: lanePaint(), roughness: 0.78 })
  if (grit) {
    // Sample the same aggregate as the race surface, independent of
    // the markings. The join to the entry and exit stays at road grade.
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.grit = { value: grit }
      shader.vertexShader =
        'varying vec2 pitPoint;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\n pitPoint=position.xz;',
        )
      shader.fragmentShader =
        'varying vec2 pitPoint; uniform sampler2D grit;\n' +
        shader.fragmentShader.replace(
          '#include <map_fragment>',
          `
        #include <map_fragment>
        float grain=texture2D(grit,pitPoint*.294).r;
        float wear=texture2D(grit,mat2(.071,.044,-.044,.071)*pitPoint).g;
        diffuseColor.rgb*=clamp(1.+4.7*(grain-.073)+2.1*(wear-.073),.55,1.52);
      `,
        )
    }
  }
  const mesh = batch.build(scene, mat, false)
  mesh.name = 'Pit lane tarmac and stopping marks'
}

function gates(scene) {
  const map = canvasTexture(1024, 512)
  const g = map.image.getContext('2d')
  g.fillStyle = '#f9f9f5'
  g.fillRect(0, 0, 1024, 512)
  for (let i = 0; i < 2; i++) {
    g.save()
    g.translate(256 + i * 512, 256)
    g.beginPath()
    g.arc(0, 0, 224, 0, Math.PI * 2)
    g.lineWidth = i ? 16 : 46
    g.strokeStyle = i ? '#252933' : '#e01028'
    g.stroke()
    g.fillStyle = i ? '#797f87' : '#14151b'
    g.font = '900 265px Arial, sans-serif'
    g.textAlign = 'center'
    g.fillText(String(Math.round(PIT_SPEED * 3.6)), 0, 94, 341)
    if (i) {
      g.clip()
      g.rotate(0.73)
      for (let k = -2; k <= 2; k++) {
        g.fillStyle = '#15161a'
        g.fillRect(k * 44 - 9, -244, 18, 488)
      }
    }
    g.restore()
  }
  // Reflected signs and the green pit release light share one draw.
  const batch = new Batch()
  for (const [z, h, u] of [
    [pitIn, 2.45, 0],
    [pitOut, 2.23, 0.5],
  ]) {
    const p = (x, y) => [gateX + x, h + y, z + 0.015]
    batch.quad(p(-0.5, -0.5), p(0.5, -0.5), p(0.5, 0.5), p(-0.5, 0.5), 0xffffff, [
      u + 0.002,
      0.002,
      u + 0.498,
      0.998,
    ])
  }
  for (let k = 0; k < 3; k++) {
    const p = (r, i) => [
      gateX + Math.cos((i * Math.PI) / 10) * r,
      3.03 + k * 0.46 + Math.sin((i * Math.PI) / 10) * r,
      pitOut + 0.027,
    ]
    for (let j = 0; j < 20; j++) {
      batch.quad(
        p(0.166, j),
        p(0.166, j + 1),
        p(0, j + 1),
        p(0, j),
        [0x16fa82, 0x382b1a, 0x360e11][k],
        [0.002, 0.002, 0.012, 0.012],
      )
    }
  }
  const mesh = batch.build(scene, new T.MeshBasicMaterial({ map, vertexColors: true }), false)
  mesh.name = 'Pit speed signs and exit lamp'
}

function serviceDisplay(scene) {
  const map = canvasTexture(768, 224)
  const g = map.image.getContext('2d')
  const batch = new Batch()
  for (const [x, y, z, w, h] of [
    [boxX, 2.96, boom + 0.16, 2.23, 0.621],
    [28.5, 1.55, boom + 0.126, 1.34, 0.435],
  ]) {
    const p = (a, b) => [x + a * w * 0.5, y + b * h * 0.5, z]
    batch.quad(p(-1, -1), p(1, -1), p(1, 1), p(-1, 1), 0xffffff)
  }
  // This long strip makes the selected box distinct from a distance.
  // It samples the illuminated bezel of the same display as the text.
  const bar = (x, y) => [boxX + x, y, boom + 0.199]
  batch.quad(
    bar(-2.31, 3.46),
    bar(2.31, 3.46),
    bar(2.31, 3.57),
    bar(-2.31, 3.57),
    0xffffff,
    [0.072, 0.96, 0.914, 0.977],
  )
  const mesh = batch.build(scene, new T.MeshBasicMaterial({ map, toneMapped: false }), false)
  mesh.name = 'Selected pit box stop and release lamps'
  mesh.visible = false
  const modes = [
    ['BOX', '#ffc320'],
    ['HOLD', '#ff231c'],
    ['GO', '#18ff7a'],
    ['WAIT', '#ff381f'],
  ]
  let lastDriver = -1,
    lastMode = -1
  return (car, busy = false) => {
    const driver = car?.driver
    mesh.visible = Number.isInteger(driver) && !!drivers[driver]
    if (!mesh.visible) return
    const mode = busy || car.pitWaiting ? 3 : car.pitService > 0 ? 1 : car.pitServed ? 2 : 0
    if (lastDriver === driver && lastMode === mode) return
    lastDriver = driver
    lastMode = mode
    mesh.position.z = boxZ(teamOf(car))
    const [text, col] = modes[mode]
    g.fillStyle = '#0c1116'
    g.fillRect(0, 0, 768, 224)
    g.fillStyle = col
    g.font = '900 161px Arial, sans-serif'
    g.textAlign = 'center'
    g.fillText(mode === 0 ? text + ' #' + drivers[driver].num : text, 384, 169, 557)
    for (const x of [45, 723]) {
      g.beginPath()
      g.arc(x, 111, 34, 0, Math.PI * 2)
      g.fill()
    }
    g.fillRect(4, 3, 760, 8)
    g.fillRect(4, 213, 760, 8)
    g.fillStyle = '#10182251'
    for (let y = 0; y < 224; y += 6) g.fillRect(0, y, 768, 0.84)
    map.needsUpdate = true
  }
}

export function pitVisuals(scene, grit) {
  paving(scene, grit)
  gates(scene)
  return serviceDisplay(scene)
}
