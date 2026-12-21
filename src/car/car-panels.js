import { mark, lettering } from './brands.js'
import { aspect } from './team-paint.js'
import { paintPanel } from './car-atlas.js'

export const white = '#fffefa',
  black = '#070a10'
export function inkOn(color) {
  if (color.length !== 7) return color === 'white' ? black : white
  const n = parseInt(color.slice(1), 16)
  return (n >> 16) * 0.28 + ((n >> 8) & 255) * 0.61 + (n & 255) * 0.11 > 152 ? black : white
}
export function graphic(c, colour, d) {
  c.fillStyle = colour
  c.fill(new Path2D(d))
}
export function stripe(c, ink, d, width) {
  c.lineWidth = width
  c.strokeStyle = ink
  c.stroke(new Path2D(d))
}
export function badge(c, id, x, y, w, h, ink = white) {
  const scale = Math.min(w / aspect(id), h)
  mark(c, id, x, y, scale * aspect(id), scale, ink)
}

export function raceNo(c, number, x, y, width, h, ink = white, edge = black, stroke = 3) {
  const w = number < 10 ? width * 0.62 : width
  lettering(c, String(number), x - w / 2, y - h / 2, w, h, ink, {
    italic: 0.24,
    weight: 900,
    edge,
    stroke,
    tracking: -6,
  })
}

// Geometry follows the direction of travel. Mirror the paint mask about the
// centreline, then print names and numbers in the viewer's reading direction.
function sidePainter(c, side, width) {
  if (side > 0) {
    c.translate(width, 0)
    c.scale(-1, 1)
  }
  const pin = (x, y, tilt, draw) => {
    c.save()
    c.translate(x, y)
    c.rotate(tilt || 0)
    if (side > 0) c.scale(-1, 1)
    draw()
    c.restore()
  }
  return {
    logo: (id, x, y, w, h, ink = white, tilt = 0) => pin(x, y, tilt, () => badge(c, id, 0, 0, w, h, ink)),
    no: (n, x, y, w, h, ink, edge, tilt = 0) => pin(x, y, tilt, () => raceNo(c, n, 0, 0, w, h, ink, edge)),
    fill: (ink, d) => graphic(c, ink, d),
    line: (ink, d, width) => stripe(c, ink, d, width),
  }
}

function sidepod(c, t, side) {
  const { base, stripe: edge, dark, id } = t
  const { logo, fill, line } = sidePainter(c, side, 2283)
  // 1:1 design in millimetres. Datum follows the falling shoulder so
  // the artwork tilts gently down toward the rear wheels.
  switch (id) {
    case 'SF':
      fill('#ae0613', 'M0 335 Q1050 409 2283 108 V550 H0Z')
      fill('#830212', 'M0 444 Q1170 415 2283 236 V550 H0Z')
      line('#ff7567', 'M60 35 C620 -61 1261 133 1860 213', 4)
      line(white, 'M0 39 C750 -42 1300 194 2071 204', 8)
      fill('#db0c13', 'M0 484 Q1090 452 2100 285 L2283 550 H0Z')
      logo('Shell', 579, 210, 291, 257)
      logo('CEVA', 1102, 235, 428, 127)
      logo('puma', 1528, 237, 114, 64)
      logo('DXC', 348, 316, 118, 34)
      break
    case 'AMG':
      fill(dark, 'M0 0 H2283 V550 H0Z')
      fill('#00aaab', 'M0 0 H2283 C1630 28 1320 140 702 121 Q448 118 388 194 T102 133 L0 110Z')
      fill(edge, 'M0 0 H2283 C1350 75 830 115 704 92 Q485 49 404 147 L220 220 L0 80Z')
      fill(base, 'M0 0 H380 Q828 124 2114 0 Q1172 58 791 55 Q511 27 352 0')
      line('#7dfbf4', 'M0 56 Q190 353 440 128 C632 22 803 188 1611 49', 4)
      logo('PETRONAS', 870, 221, 925, 142, white, -0.045)
      logo('amd', 1550, 213, 177, 43)
      logo('adidas', 443, 377, 110, 63)
      break
    case 'MCL':
      fill(dark, 'M0 78 Q370 75 569 136 L1030 154 Q1370 182 1600 139 L2283 0 V550 H0Z')
      fill('#282c34', 'M344 534 L780 186 L1312 172 L2253 329 L1480 530Z')
      fill(base, 'M39 49 L1322 0 L2080 152 L1798 242 L1135 99 L647 121 L166 119Z')
      fill('#ff8b03', 'M376 431 Q815 450 1556 154 L1040 465 L704 494Z')
      fill('#101116', 'M396 479 Q1382 232 1527 192 L1330 410 L654 534Z')
      line('#ffac47', 'M236 495 Q946 397 1507 173', 5)
      logo('OKX', 565, 227, 307, 83)
      logo('Mastercard', 984, 229, 319, 189)
      logo('DP WORLD', 1340, 224, 217, 34)
      logo('mclaren', 531, 362, 204, 36)
      break
    case 'RBR':
      fill('#06174a', 'M0 38 Q390 183 935 159 L2283 54 V550 H0Z')
      fill('#0b236d', 'M0 64 Q545 105 941 81 L2283 0 Q1314 75 1056 128 T0 106Z')
      line('#4286f2', 'M0 68 Q266 77 568 104 T1600 60', 5)
      fill('#0b0d24', 'M60 519 Q1355 485 1876 235 L2283 214 V550 H0Z')
      logo('oracle', 845, 232, 997, 150, white, 0.04)
      logo('Ford', 1520, 242, 226, 82)
      logo('ROKT', 719, 380, 143, 39)
      break
    case 'AMR':
      fill('#062425', 'M0 130 Q498 105 878 138 T1857 139 L2283 85 V550 H0Z')
      line('#55b59b', 'M0 54 C835 110 1590 197 2283 0', 7)
      line(edge, 'M0 393 Q617 492 2050 318', 10)
      logo('BOSS', 386, 222, 179, 52)
      logo('aramco', 950, 214, 747, 145)
      logo('Honda', 1490, 242, 203, 46)
      break
    case 'FW':
      fill(dark, 'M0 0 H2283 V550 H0Z')
      fill('#61b5f3', 'M0 0 H2283 L483 289 L252 276Z')
      fill('#148cea', 'M0 0 H1952 L505 224 L175 186Z')
      fill('#f7fcff', 'M555 380 Q1009 45 1959 108 L2078 305 L1041 398Z')
      line('#31aefc', 'M520 384 Q1281 17 2095 132', 12)
      logo('Barclays', 559, 137, 501, 88)
      logo('KOMATSU', 1212, 244, 576, 94, '#092977', -0.101)
      logo('KEEPER', 423, 331, 212, 39)
      break
    case 'A':
      fill('#102879', 'M0 154 Q779 16 1516 104 L2283 199 V550 H0Z')
      fill('#0b1a42', 'M0 305 Q590 475 2170 294 V550 H0Z')
      line('#009df8', 'M0 384 Q860 479 2142 266', 7)
      logo('MSC', 420, 179, 252, 75)
      logo('BWT', 943, 207, 674, 214, edge)
      logo('Mercado Libre', 1507, 242, 257, 71)
      logo('Alpine', 634, 340, 130, 48)
      break
    case 'VCARB':
      fill('#172458', 'M0 305 C538 275 824 551 1587 335 L2283 161 V550 H0Z')
      line('#285aff', 'M0 303 C538 273 826 548 1587 333 L2283 157', 17)
      fill('#1d43be', 'M0 0 H2283 L1703 205 L1375 99 L995 54 L582 0Z')
      line('#3664ea', 'M0 312 L228 324 L555 50', 16)
      logo('visa', 896, 212, 747, 194, '#0b2984', 0.029)
      logo('Mobil1', 463, 361, 205, 49)
      break
    case 'R26':
      fill('#f71829', 'M1126 0 L2283 0 L2283 550 H1392Z')
      fill('#181818', 'M0 325 L604 447 L2283 303 V550 H0Z')
      fill('#ff2932', 'M115 47 L531 69 L457 85 Z')
      logo('Revolut', 779, 194, 672, 150, black, -0.039)
      logo('NinjaOne', 642, 327, 286, 55, black, 0.01)
      logo('revolut', 1510, 250, 89, 72)
      break
    case 'VF':
      fill(dark, 'M0 330 Q529 440 1090 412 L2283 255 V550 H0Z')
      fill(edge, 'M0 0 H2283 V92 C1202 -24 610 119 0 85Z')
      line('#8c8d93', 'M0 0 Q801 188 1781 83', 5)
      logo('HAAS', 967, 211, 918, 223, black, 0.035)
      logo('FIX', 392, 150, 155, 74, black)
      logo('ZOOMEX', 491, 313, 230, 43, black)
      break
    case 'CA': {
      const g = c.createLinearGradient(0, 25, 100, 525)
      g.addColorStop(0, '#f8fbff')
      g.addColorStop(0.5, '#b8bdc8')
      g.addColorStop(1, '#343944')
      fill(g, 'M0 0 H2283 V550 H0Z')
      fill(dark, 'M0 25 L770 499 L2283 325 V550 H0Z')
      for (let i = 0; i < 13; i++) {
        const x = 1230 + (i % 3) * 51,
          y = 62 + 17 * i
        fill('#222732', `M${x} ${y} L2280 ${y - 31} L2280 ${y + 42} L${x + 69} ${y + 8}Z`)
      }
      logo('TWG', 929, 188, 652, 156, '#0e1119', -0.06)
      logo('Claro', 441, 320, 196, 67)
      break
    }
  }
  // Flush quick releases, inspection seam and thermal decals in the undercut.
  line('#06080d6a', 'M276 17 Q220 139 263 320 L393 459', 2.8)
  line('#fff4', 'M280 17 Q224 139 267 320 L397 459', 1.9)
  for (let j = 0; j < 5; j++) {
    c.fillStyle = '#03080bc4'
    c.fillRect(256 + Math.abs(j - 2) * 6, 68 + j * 51, 6, 5)
  }
}

function cover(c, t, side, number) {
  const { id, base, stripe: edge, dark } = t
  const { logo, no, fill, line } = sidePainter(c, side, 1900)
  const coat = (color) => fill(color, 'M0 0H1900V800H0Z')
  let code = white,
    border = black
  switch (id) {
    case 'SF':
      fill(white, 'M0 0 H1093 C901 150 1010 411 597 407 L0 430Z')
      line('#fbfcfe', 'M0 445 L532 423 Q947 409 966 139', 7)
      logo('HP', 434, 171, 229, 229)
      logo('ibm', 192, 204, 151, 56, '#24222c')
      logo('UniCredit', 985, 479, 435, 87, white, -0.03)
      logo('puma', 679, 499, 98, 71)
      break
    case 'AMG':
      coat('#0a0b12')
      for (let j = 0; j < 5; j++)
        for (let i = 0; i < 6; i++) {
          const x = 750 + i * 111 + j * 14,
            y = 188 + 74 * j + i * 19
          if (x > 1150 && y < 433) continue
          c.save()
          c.translate(x, y)
          for (let k = 0; k < 3; k++) {
            c.rotate((Math.PI * 2) / 3)
            fill('#bec5cade', 'M0 -40 L5 -4 L0 2 L-5 -4Z')
          }
          c.restore()
        }
      for (let j = 0; j < 3; j++)
        fill(base, `M${-81 + 222 * j} 418 q116 -1 156 52 q100 116 253 169 h-189 q-105 -28 -173 -129Z`)
      logo('microsoft', 419, 156, 392, 83)
      logo('amd', 171, 286, 145, 39)
      logo('TeamViewer', 485, 321, 421, 74)
      code = edge
      border = '#062a2c'
      break
    case 'MCL':
      fill('#111318', 'M0 0 H1103 L579 483 H0Z')
      fill('#ff8000', 'M0 68 H323 L204 340 L0 384Z')
      fill('#181b21', 'M0 440 L1604 586 V800 H0Z')
      logo('Gemini', 578, 186, 471, 109, white, 0.102)
      logo('Dropbox', 521, 375, 284, 58, white)
      logo('chrome', 183, 179, 104, 104)
      code = black
      border = '#ff9f39'
      break
    case 'RBR':
    case 'VCARB': {
      const junior = id === 'VCARB'
      const gold = c.createRadialGradient(132, 151, 22, 170, 135, 390)
      gold.addColorStop(0, '#ffea16')
      gold.addColorStop(0.58, '#ffb200')
      gold.addColorStop(1, '#ff970000')
      fill(gold, 'M0 0 H763 V520 H0Z')
      if (junior) fill('#103290', 'M0 548 L1080 412 L1900 249 L1900 820 H0Z')
      else fill('#091a51', 'M0 558 L1703 450 V800 H0Z')
      mark(c, 'Bull', 565, 235, 804, 286)
      logo('Red Bull', 566, 427, 503, 105)
      logo('Ford', 1033, 435, 214, 67, junior ? black : white)
      if (junior) {
        code = '#f41a28'
        border = white
      } else {
        code = '#e30525'
        border = white
      }
      break
    }
    case 'AMR':
      fill('#005045', 'M0 326 C780 558 900 245 1900 598 V800H0Z')
      line(edge, 'M0 539 Q798 500 1235 579', 6)
      logo('MAADEN', 513, 206, 416, 78)
      logo('Honda', 500, 391, 475, 83)
      logo('Cognizant', 880, 478, 293, 58)
      code = edge
      border = '#15372f'
      break
    case 'FW':
      fill(dark, 'M0 0H1300L1429 158L228 280L0 235Z')
      fill('#083599', 'M0 413L1477 281L1900 458L1900 800H0Z')
      line('#43d5fc', 'M0 431 L1255 318', 7)
      logo('Williams', 593, 230, 327, 156)
      logo('Atlassian', 625, 395, 534, 76)
      logo('DURACELL', 315, 108, 269, 43)
      logo('Gulf', 1104, 511, 94, 94)
      break
    case 'A':
      coat('#073a90')
      fill('#173078', 'M0 70L980 141L423 566H0Z')
      fill(edge, 'M714 521L1167 112L1505 202L1025 555Z')
      logo('eni', 501, 214, 425, 138)
      logo('Mercado Libre', 361, 391, 243, 73)
      logo('Alpine', 948, 397, 277, 120)
      break
    case 'R26':
      fill(dark, 'M93 0H1900V800H955L528 331Z')
      fill(edge, 'M473 340 L1900 585 V800 H706Z')
      logo('audi', 479, 166, 341, 115, edge)
      logo('Castrol', 233, 286, 227, 61, black)
      logo('bp', 403, 341, 104, 91, black)
      code = edge
      break
    case 'VF':
      fill(dark, 'M0 0 H938L751 176L367 235H0Z')
      fill('#e0071c', 'M0 459 L532 351 L1738 531 L1900 629 L0 578Z')
      logo('TGR', 701, 258, 591, 215)
      logo('TOYOTA', 388, 426, 355, 64)
      logo('HAAS', 402, 112, 224, 77)
      code = black
      border = white
      break
    case 'CA':
      coat('#e8edf2')
      for (let j = 0; j < 18; j++) {
        const x = 438 + (j % 5) * 58 + j * 17,
          y = 34 + 23 * j
        fill(j < 5 ? '#919ba1' : '#484e58', `M${x} ${y} L1635 ${y + 48} V${y + 62} L${x + 88} ${y + 10}Z`)
      }
      fill('#14161c', 'M979 196H1900V800H0V583L1180 522Z')
      logo('cadillac', 371, 156, 280, 113, black)
      logo('TENNECO', 434, 344, 341, 54, black)
      break
  }
  no(number, 1257, 345, 260, 121, code, border, 0.045)
  line('#11151f55', 'M51 138L117 321L105 477M998 103L1118 339L1141 472L1295 535', 2.3)
  for (let i = 0; i < 5; i++) {
    c.fillStyle = '#10111496'
    c.fillRect(1103 + i * 8, 280 + i * 38, 6, 6)
  }
}
export function sidePanels(c, t, num) {
  for (const s of [-1, 1]) {
    paintPanel(c, s < 0 ? 'port' : 'starboard', t.base, 2283, 550, () => sidepod(c, t, s))
    paintPanel(c, s < 0 ? 'coverL' : 'coverR', t.base, 1900, 800, () => cover(c, t, s, num))
  }
}

// Paint each helmet as a pair of unwrapped curved halves. The two crown
// stripes meet at the centre and the numbers read forwards on both sides.
export function helmetPanels(c, t, n, [base, edge, band]) {
  for (const side of [-1, 1]) {
    paintPanel(c, side < 0 ? 'helmetL' : 'helmetR', base, 326, 400, () => {
      const { logo, no, fill, line } = sidePainter(c, side, 326)
      fill(band, 'M0 0H326V24Q219 75 115 45L0 25Z')
      fill(white, 'M0 0H326V16Q199 57 97 32L0 19Z')
      fill(base, 'M0 0H326V10Q202 37 107 20L0 10Z')
      fill(band, 'M0 151L95 95Q178 27 326 70V98L272 123Q184 36 0 195Z')
      line(edge, 'M8 142Q140 22 306 69', 6)
      fill('#111426', 'M-5 221Q103 247 217 194L326 133V260L0 316Z')
      line(white, 'M0 223Q108 243 229 184L327 131', 7)
      line(edge, 'M143 265Q213 238 335 184', 11)
      fill(band, 'M0 348L136 286L226 254L326 237V401H0Z')
      line(white, 'M0 325Q129 296 316 226', 5.5)
      line(base, 'M0 368L115 318L326 258', 9.5)
      no(n, 215, 131, 89, 62, inkOn(base), inkOn(base) === black ? white : black, -0.14)
      logo(t.trim, 140, 100, 66, 31, inkOn(base), -0.18)
      logo(t.centre, 230, 212, 86, 34, white, -0.41)
      logo(t.emblem, 89, 277, 84, 38, inkOn(base), -0.26)
      for (let i = 0; i < 3; i++) {
        const x = 116 + 14 * i
        fill('#10131a', `M${x} 45l12 1 5 10-12 1Z`)
      }
    })
  }
}
