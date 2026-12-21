import { TAU } from './car-geometry.js'
import { texture } from './car-livery.js'
const { sin, cos } = Math

// Draw the paint in polar coordinates. In particular the long P cap follows
// the mould, with the stems narrowing slightly towards the bead.
function tyreLetters(ctx, angle, zero) {
  ctx.save()
  ctx.rotate(angle)
  const width = zero ? 565 : 440
  const point = (x, y) => {
    const a = (x + (zero ? 0.33 * (30 - y) : 0) - width * 0.5) / (zero ? 478 : 422)
    const r = 432 - y * (zero ? 0.72 : 0.82)
    return [r * sin(a), -r * cos(a)]
  }
  function mark(...points) {
    ctx.beginPath()
    let last = points.at(-1)
    for (const p of points) {
      const steps = Math.max(1, Math.ceil(Math.abs(last[0] - p[0]) / 17))
      for (let i = 1; i <= steps; i++)
        ctx.lineTo(
          ...point(last[0] + ((p[0] - last[0]) * i) / steps, last[1] + ((p[1] - last[1]) * i) / steps),
        )
      last = p
    }
    ctx.closePath()
    ctx.fill()
  }
  const bar = (x, y, w, h) => mark([x, y], [x + w, y], [x + w, y + h], [x, y + h])
  const print = '#efeee7'
  const cut = '#202125'
  ctx.fillStyle = print
  if (!zero) {
    mark([5, 65], [5, 0], [415, 0], [427, 3], [433, 9], [433, 16], [428, 21], [414, 23], [54, 23], [54, 65])
    ctx.fillStyle = cut
    bar(54, 7, 325, 9)
    ctx.fillStyle = print
    bar(72, 29, 36, 36)
    mark(
      [125, 65],
      [125, 29],
      [190, 29],
      [202, 32],
      [207, 38],
      [205, 45],
      [194, 47],
      [210, 65],
      [169, 65],
      [160, 49],
      [160, 65],
    )
    ctx.fillStyle = cut
    bar(160, 35, 12, 8)
    ctx.fillStyle = print
    for (const y of [29, 43, 57]) bar(214, y, 60, 8)
    bar(214, 29, 33, 36)
    for (const x of [282, 341]) {
      bar(x, 29, 35, 36)
      bar(x, 57, 51, 8)
    }
    bar(399, 29, 34, 36)
  } else {
    mark([0, 65], [0, 0], [109, 0], [121, 4], [126, 13], [125, 31], [118, 40], [106, 43], [44, 43], [44, 65])
    ctx.fillStyle = cut
    bar(44, 12, 38, 18)
    ctx.fillStyle = print
    mark(
      [157, 0],
      [252, 0],
      [251, 13],
      [193, 52],
      [254, 52],
      [254, 65],
      [150, 65],
      [150, 51],
      [208, 13],
      [157, 13],
    )
    for (const y of [0, 26, 52]) bar(264, y, 80, 13)
    bar(264, 0, 31, 65)
    mark(
      [356, 65],
      [356, 0],
      [430, 0],
      [445, 4],
      [451, 12],
      [451, 28],
      [443, 35],
      [432, 37],
      [454, 65],
      [418, 65],
      [399, 40],
      [388, 40],
      [388, 65],
    )
    ctx.fillStyle = cut
    bar(388, 13, 31, 14)
    ctx.fillStyle = print
    mark(
      [475, 0],
      [548, 0],
      [560, 4],
      [565, 11],
      [565, 54],
      [559, 62],
      [548, 65],
      [475, 65],
      [465, 61],
      [461, 53],
      [461, 12],
      [466, 4],
    )
    ctx.fillStyle = cut
    bar(495, 13, 37, 39)
  }
  ctx.restore()
}

function sidewall(c, random) {
  c.save()
  c.translate(512, 512)
  function ring(r, w, ink, start = 0, end = TAU) {
    c.beginPath()
    c.arc(0, 0, r, start, end)
    c.strokeStyle = ink
    c.lineWidth = w
    c.stroke()
  }
  for (let r = 321; r < 480; r++) {
    const n = Math.round(30 + 2 * sin(r / 16) + random() * 6 + 6 * ((r - 410) / 96) ** 4)
    ring(r, 1.9, 'rgb(' + n + ',' + n + ',' + (n + 2) + ')')
  }
  // Direction marks, mould seams, bead ridges and barcode label.
  for (const [r, w, col] of [
    [457, 2, '#454546'],
    [454, 2, '#19191b'],
    [446, 1.6, '#101012'],
    [350, 1.7, '#414141'],
    [345, 3, '#121216'],
    [342, 3, '#4c4948'],
    [336, 4, '#222224'],
    [331, 3, '#464748'],
  ])
    ring(r, w, col)
  for (let i = 0; i < 216; i++) {
    const a = (i * TAU) / 216
    c.save()
    c.rotate(a)
    c.fillStyle = i % 9 === 0 ? '#898987' : '#101012'
    c.fillRect(-1, -458, 2, i % 9 === 0 ? 11 : 5)
    c.fillStyle = '#0c0e11'
    c.fillRect(-1.1, -344, 2.2, 8)
    if (i % 36 === 4) {
      c.fillStyle = '#c2b69c'
      c.fillRect(-3, -348, 6, 7)
    }
    c.restore()
  }
  tyreLetters(c, 0, false)
  for (const sign of [-1, 1]) {
    tyreLetters(c, sign * 2.072, true)
    c.save()
    c.rotate(sign * 1.026)
    ring(391, 6, '#d2d0c5', -1.82, -1.32)
    ring(400, 1.8, '#8c8981', -1.82, -1.32)
    c.font = 'bold 19px Arial,sans-serif'
    c.textAlign = 'center'
    const label = sign < 0 ? 'RADIAL   R18' : 'P ZERO   •   SL'
    for (let i = 0; i < label.length; i++) {
      c.save()
      c.rotate((i - 0.5 * (label.length - 1)) * 0.035)
      c.fillStyle = '#666564'
      c.fillText(label[i], 0, -410)
      c.restore()
    }
    c.fillStyle = '#e9e8dc'
    c.fillRect(-101, -398, 7, 15)
    c.fillRect(94, -398, 7, 15)
    c.restore()
  }
  c.save()
  c.rotate(Math.PI)
  c.fillStyle = '#b5b09c'
  c.fillRect(-42, -407, 84, 26)
  c.fillStyle = '#101214'
  for (let x = -40; x < 41; x += 4) c.fillRect(x, -405, 1 + random() * 2, 22)
  c.fillStyle = '#dbcb7c'
  c.beginPath()
  c.arc(73, -392, 7, 0, TAU)
  c.fill()
  c.restore()
  // Very fine flecks of grime break up the raised ink.
  for (let i = 0; i < 7300; i++) {
    const a = random() * TAU,
      r = 334 + random() * 127
    c.fillStyle = i % 3 ? '#0c0d1191' : '#ab9f831d'
    c.fillRect(r * cos(a), r * sin(a), 0.6 + random() ** 3 * 2.8, 0.6 + random() ** 4 * 4)
  }
  // Heat-streaked carbon rotor behind the spokes, including a drilled
  // perimeter and countersunk bobbins on the drive flange.
  for (let i = 0; i < 298; i++) {
    const n = Math.round(63 + 12 * random() + 7 * sin(i * 0.18) + 3 * sin(i * 0.71))
    ring(i + 1, 2, 'rgb(' + n + ',' + n + ',' + (n + 1) + ')')
  }
  for (const [r, w, color] of [
    [257, 4, '#181a1e'],
    [249, 5, '#8b8b8f'],
    [187, 4, '#36373c'],
    [161, 12, '#292c31'],
    [130, 50, '#16171c'],
  ])
    ring(r, w, color)
  for (let i = 0; i < 64; i++) {
    c.rotate(TAU / 64)
    for (let j = 0; j < 3; j++) {
      c.fillStyle = '#16181d'
      c.beginPath()
      c.arc(j * 4, -242 + 19 * j, 3.4, 0, TAU)
      c.fill()
    }
    if (i % 4 === 0) {
      c.fillStyle = '#969696'
      c.fillRect(-8, -164, 16, 16)
      c.fillStyle = '#14161b'
      c.fillRect(-6, -161, 12, 10)
    }
  }
  c.restore()
}

function rimBands(c) {
  // Opaque swatches for metal, a prismatic rim and the striped finish.
  c.fillStyle = '#fff'
  c.fillRect(0, 1024, 1024, 1024)
  const prism = c.createLinearGradient(0, 0, 1024, 0)
  for (const [k, colour] of [
    [0, '#1656b5'],
    [0.22, '#3188ea'],
    [0.41, '#083578'],
    [0.57, '#1c9353'],
    [0.683, '#169a62'],
    [0.745, '#f9d842'],
    [0.831, '#ec643a'],
    [0.92, '#2089cb'],
    [1, '#1656b5'],
  ])
    prism.addColorStop(k, colour)
  c.fillStyle = prism
  c.fillRect(0, 1360, 1024, 272)
  for (let i = 0; i < 36; i++) {
    c.fillStyle = i % 2 ? '#ece4ff' : '#7f4cbd'
    c.fillRect((i * 1024) / 36, 1710, 30, 338)
  }
}

// Circumferential wear bands, small pick-up marks and shallow wear holes
// continue across both shoulders. Most of the contact patch stays smooth.
function slick(c, random) {
  c.save()
  c.beginPath()
  c.rect(1024, 0, 1024, 2048)
  c.clip()
  for (let x = 1024; x < 2048; x++) {
    const edge = (x - 1536) / 512
    const n = Math.round(46 + random() * 9 + 2 * sin(x * 0.07) - 14 * edge ** 4 + 3 * sin(0.014 * x))
    c.fillStyle = 'rgb(' + n + ',' + n + ',' + (n + 2) + ')'
    c.fillRect(x, 0, 1, 2048)
  }
  for (let i = 0; i < 44000; i++) {
    const x = 1024 + random() * 1024,
      y = random() * 2048
    c.fillStyle = i % 2 ? '#0d0e126d' : '#b4ae9f1c'
    c.fillRect(x, y, 0.6 + random() * 4, 1 + random() ** 4 * 50)
  }
  for (let i = 0; i < 4300; i++) {
    const x = 1024 + random() * 1024,
      y = random() * 2048,
      w = 0.7 + random() ** 3 * 4
    c.fillStyle = '#1315199e'
    c.fillRect(x, y, w, w * 1.5)
    c.fillStyle = '#e8dfc02f'
    c.fillRect(x, y, w, 1.5)
  }
  // Rubber marbles concentrate near the edges. The light rim of each
  // speck sits alongside its contact shadow even under diffuse lighting.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 175; i++) {
      const x = 1536 + side * (113 + random() ** 0.39 * 300)
      const y = random() * 2048
      const n = 1 + random() ** 3 * 4
      for (const k of [0, 1]) {
        c.beginPath()
        c.ellipse(x + k * 0.8, y + k * 1.4, n, n * (1.2 + random() * 1.5), 0.25 * side, 0, TAU)
        c.fillStyle = k ? '#0d0d10ad' : '#867e697f'
        c.fill()
      }
    }
  }
  for (const x of [1090, 1160, 1536, 1908, 1982]) {
    c.fillStyle = '#0b0b0d65'
    c.fillRect(x, 0, x === 1536 ? 3 : 2, 2048)
    c.fillStyle = '#a799821f'
    c.fillRect(x - 2, 0, 2, 2048)
  }
  for (let i = 0; i < 6; i++)
    for (const x of [1264, 1736]) {
      const y = 74 + (2048 * i) / 6
      c.beginPath()
      c.ellipse(x, y, 10, 4.9, 0, 0, TAU)
      c.fillStyle = '#96908277'
      c.fill()
      c.beginPath()
      c.ellipse(x, y - 1.1, 9.7, 4.7, 0, 0, TAU)
      c.fillStyle = '#0c0e10'
      c.fill()
    }
  c.restore()
}

export function rubberMap() {
  return texture(1536, (c) => {
    let seed = 13241
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    c.fillStyle = '#1c1c20'
    c.fillRect(0, 0, 2048, 2048)
    sidewall(c, random)
    rimBands(c)
    slick(c, random)
  })
}
