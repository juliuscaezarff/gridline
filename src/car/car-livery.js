import * as THREE from 'three'
import { teamPaint } from './team-paint.js'
import { drivers } from '../race/roster.js'
import { mark } from './brands.js'
import {
  badge,
  inkOn,
  graphic,
  stripe,
  raceNo,
  sidePanels,
  helmetPanels,
  black,
  white,
} from './car-panels.js'
import { paintPanel } from './car-atlas.js'

export function helmetColours(color, number) {
  const { base, stripe, dark, accent } = teamPaint(color)
  const main = {
    16: '#f20423',
    44: '#ffdd00',
    63: '#00cfdf',
    12: '#81e5fa',
    1: '#e6ff01',
    81: '#f36a21',
    3: '#f2f3fa',
    14: '#22b3fd',
    55: '#ffda0d',
    11: '#ffed23',
    6: '#fd2339',
    18: '#e9efca',
    23: '#346ef4',
    10: '#419cef',
    43: '#f9f6ee',
    30: '#ffffff',
    41: '#0a409f',
    27: '#e4ff2a',
    5: '#00835e',
    31: '#eb2633',
    87: '#efe9ce',
    77: '#54add6',
  }
  return [main[number] || base, number % 2 ? stripe : accent, number % 3 ? dark : stripe]
}
export function tyreAccent(color) {
  const { base, stripe, id } = teamPaint(color)
  return ['SF', 'MCL', 'FW', 'A'].includes(id) ? base : stripe
}
export function texture(size, draw, color = true) {
  const el = document.createElement('canvas')
  el.width = el.height = size
  const c = el.getContext('2d')
  c.scale(size / 2048, size / 2048)
  draw(c)
  const t = new THREE.CanvasTexture(el)
  t.anisotropy = 8
  if (color) t.colorSpace = THREE.SRGBColorSpace
  return t
}

// Paint and sponsorship are independent of the driver. Labels are designed
// for their viewing angles, including the inner rail visible from the seat.
const graphics = {
  // Nose stack, front flap, front end, rear end, mirror, shoulder, cockpit flank
  SF: [
    ['HP', 'Scuderia', 'Shell', 'ibm', 'UniCredit', 'Scuderia'],
    'V-Power',
    'UniCredit',
    'V-Power',
    'DXC',
    'Ray-Ban',
    'RICHARD MILLE',
  ],
  AMG: [
    ['Mercedes', 'amg', 'PETRONAS', 'microsoft', 'TeamViewer', 'Mercedes'],
    'PETRONAS',
    'microsoft',
    'Snapdragon',
    'PETRONAS',
    'adidas',
    'amg',
  ],
  MCL: [
    ['mclaren', 'Mastercard', 'Gemini', 'OKX', 'DP WORLD', 'mclaren'],
    'OKX',
    'Mastercard',
    'Dropbox',
    'mclaren',
    'chrome',
    'DP WORLD',
  ],
  RBR: [
    ['Ford', 'Red Bull', 'oracle', 'Mobil1', 'ROKT', 'redbull'],
    'oracle',
    'Mobil1',
    'Mobil1',
    'Ford',
    'TAG Heuer',
    '1Password',
  ],
  AMR: [
    ['astonmartin', 'aramco', 'Honda', 'Cognizant', 'MAADEN', 'astonmartin'],
    'aramco',
    'BOSS',
    'coinbase',
    'BOSS',
    'Honda',
    'astonmartin',
  ],
  FW: [
    ['Williams', 'Atlassian', 'Barclays', 'KOMATSU', 'Stephens', 'Williams'],
    'Atlassian',
    'Stephens',
    'KOMATSU',
    'Gulf',
    'Barclays',
    'Stephens',
  ],
  A: [
    ['Alpine', 'BWT', 'eni', 'MSC', 'Mercado Libre', 'Alpine'],
    'BWT',
    'MSC',
    'eni',
    'BWT',
    'Mercado Libre',
    'MSC',
  ],
  VCARB: [
    ['redbull', 'Cash App', 'visa', 'HUGO', 'Mobil1', 'Ford'],
    'Cash App',
    'Cash App',
    'visa',
    'HUGO',
    'visa',
    'HUGO',
  ],
  R26: [
    ['audi', 'Revolut', 'Castrol', 'adidas', 'NinjaOne', 'audi'],
    'Revolut',
    'QATAR AIRWAYS',
    'audi',
    'Castrol',
    'adidas',
    'adidas',
  ],
  VF: [['TGR', 'HAAS', 'TOYOTA', 'FIX', 'ZOOMEX', 'HAAS'], 'HAAS', 'TGR', 'HAAS', 'HAAS', 'TGR', 'TOYOTA'],
  CA: [
    ['cadillac', 'TWG', 'Claro', 'IFS', 'TENNECO', 'cadillac'],
    'Cadillac',
    'Claro',
    'IFS',
    'IFS',
    'cadillac',
    'Cadillac',
  ],
}

function halo(c, t, number) {
  const { id, centre, emblem, flank, partner, halo, base, stripe: trim } = t
  const text = inkOn(halo)
  paintPanel(c, 'halo', halo, 1000, 50, () => {
    const finish = c.createLinearGradient(0, 0, 0, 50)
    finish.addColorStop(0, '#ced4eb3f')
    finish.addColorStop(0.31, '#63778b13')
    finish.addColorStop(0.77, '#00000009')
    finish.addColorStop(1, '#09060c77')
    c.fillStyle = finish
    c.fillRect(0, 0, 1000, 50)
    for (const x of [89, 411, 589, 911]) {
      c.fillStyle = '#11131a'
      c.fillRect(x, 1, 1, 48)
      c.fillStyle = '#dbe7fa44'
      c.fillRect(x + 1, 1, 0.7, 48)
      for (const y of [7, 41]) {
        c.fillStyle = '#a7aab7'
        c.fillRect(x - 5, y, 2, 2)
      }
    }
    c.fillStyle = id === 'SF' ? base : trim
    c.fillRect(0, 46, 1000, 2)
    c.fillStyle = base
    c.fillRect(0, 0, 1000, 1.6)
    const mid = {
      SF: 'HP',
      AMG: 'Mercedes',
      MCL: 'Mastercard',
      RBR: 'oracle',
      AMR: 'aramco',
      FW: 'Williams',
      A: 'BWT',
      VCARB: 'visa',
      R26: 'audi',
      VF: 'TGR',
      CA: 'cadillac',
    }
    badge(c, mid[id], 500, 25, 157, 39, text)
    for (const s of [-1, 1]) {
      const inner = 500 + s * 159,
        outer = 500 + s * 342
      badge(c, id === 'AMG' ? 'PETRONAS' : flank, inner, 24.5, 128, id === 'SF' ? 21 : 23, text)
      badge(
        c,
        id === 'SF' ? 'RICHARD MILLE' : id === 'AMG' ? 'CrowdStrike' : partner,
        outer,
        25,
        126,
        22,
        text,
      )
      if (id === 'SF') badge(c, 'Shell', 500 + s * 69, 25, 25, 23)
      else if (mid[id] !== emblem && id !== 'AMG') badge(c, emblem, 500 + s * 454, 25, 70, 23, text)
      raceNo(c, number, 500 + s * 249, 24, 23, 16, text, halo)
    }
  })
}

function nose(c, t, n) {
  const { base, stripe: edge, dark, id } = t
  const logos = graphics[id][0]
  const colour = id === 'RBR' ? '#112c88' : id === 'CA' ? '#15161c' : base
  // The top of the tub opens up around the base of the halo. The pilot
  // looks down the number strip from the opposite end of the nose.
  paintPanel(c, 'nose', colour, 1740, 2400, () => {
    c.translate(870, 0)
    const ink = inkOn(colour)
    for (const s of [-1, 1]) {
      c.save()
      c.scale(s, 1)
      graphic(c, id === 'SF' ? '#dc0012' : dark, 'M126 2400 L201 1842 L313 934 L441 0 H875 V2400Z')
      if (id !== 'SF')
        graphic(c, edge, 'M122 2400 L171 1585 L315 772 L397 0 H498 L332 841 L191 1690 L139 2400Z')
      if (id === 'AMG') {
        graphic(c, dark, 'M72 2400 Q79 1393 153 990 L237 0 H885 V2400Z')
        stripe(c, edge, 'M61 2400 Q75 1450 146 991 L222 0', 17)
      }
      if (id === 'MCL') graphic(c, dark, 'M167 2211 L157 1700 L275 774 L472 481 L233 1549Z')
      if (id === 'VCARB') graphic(c, '#1744be', 'M132 2126 L151 1660 L271 931 L555 0 H868 V2411Z')
      if (id === 'FW') graphic(c, '#091431', 'M54 2390 L133 1370 L376 0 H873 V2400Z')
      if (id === 'A') graphic(c, edge, 'M0 2405 L0 1767 L127 1415 L238 2398Z')
      if (id === 'VF') graphic(c, edge, 'M4 2410 L0 1645 L247 1054 L239 2410Z')
      c.restore()
    }
    if (id === 'SF') {
      graphic(c, white, 'M-870 0H870V381L297 572Q157 625 0 620Q-170 626 -297 572L-870 381Z')
      stripe(c, white, 'M-683 469 L-232 613 Q0 674 232 613L683 469', 9)
      stripe(c, '#282632', 'M-242 1 L-172 480 Q-100 555 0 548 Q100 555 172 480 L242 1', 3.8)
    }
    if (id === 'RBR') {
      graphic(c, '#ffc400', 'M0 1308 Q146 1508 262 2389L0 2400L-262 2389Q-146 1508 0 1308Z')
      for (const s of [-1, 1]) {
        c.save()
        c.translate(s * 179, 1570)
        c.rotate(-s * 1.53)
        c.scale(1, s)
        mark(c, 'Bull', 0, 0, 327, 115)
        c.restore()
      }
    }
    if (id === 'CA') {
      graphic(c, '#e8ecf0', 'M-793 0H0V2400H-692Z')
      stripe(c, '#6d6e74', 'M0 0V2383', 3)
    }
    // Reverse the type on Cadillac's white half, keeping one continuous
    // centreline on the real surface, even across a two-digit race number.
    function stack(ink) {
      const mid = id === 'SF' ? black : ink
      badge(c, logos[0], 0, 355, 320, 146, mid)
      badge(c, logos[1], 0, 777, 270, 134, ink)
      raceNo(
        c,
        n,
        0,
        1080,
        309,
        287,
        id === 'AMG' ? edge : id === 'RBR' ? '#ed1235' : ink,
        id === 'VCARB' || id === 'RBR' ? white : ink === black ? white : dark,
        3.7,
      )
      const alt = id === 'RBR' || id === 'A' ? black : id === 'VF' ? white : ink
      badge(c, logos[2], 0, 1440, 242, 230, ink)
      badge(c, logos[3], 0, 1691, 197, 111, alt)
      badge(c, logos[4], 0, 1870, 181, 100, alt)
      badge(c, logos[5], 0, 2190, 119, 120, alt)
    }
    stack(ink)
    if (id === 'CA') {
      c.save()
      c.beginPath()
      c.rect(-870, 0, 870, 2400)
      c.clip()
      stack(black)
      c.restore()
    }
    for (const y of [655, 900, 1284, 1601, 2010]) {
      const x = 227 - y * 0.049
      stripe(c, '#0809166a', `M${-x} ${y}Q0 ${y + 14} ${x} ${y}`, 2.7)
      stripe(c, '#fff7', `M${-x} ${y + 4}Q0 ${y + 18} ${x} ${y + 4}`, 1.6)
      for (const s of [-1, 1]) {
        c.fillStyle = '#101218c4'
        c.fillRect(s * (x - 10), y - 14, 5, 5)
      }
    }
    // Exposed carbon where the lower monocoque meets the floor.
    for (const s of [-1, 1]) {
      c.save()
      c.scale(s, 1)
      graphic(c, '#11141b', 'M411 0 Q680 246 545 675 Q503 870 339 1250 L173 2137 L870 2329 V0Z')
      stripe(c, '#393d44', 'M411 0 Q680 246 545 675 Q503 870 339 1250 L173 2137', 4)
      c.restore()
    }
    // Side marks on the curved flanks of the front bulkhead.
    for (const s of [-1, 1]) {
      c.save()
      c.translate(386 * s, 890)
      c.rotate(-s * (Math.PI * 0.5 - 0.27))
      badge(c, graphics[id][6], 0, 0, 376, 64, id === 'CA' && s < 0 ? black : white)
      c.restore()
      if (id === 'SF') {
        c.save()
        c.translate(446 * s, 607)
        c.rotate(-s * 1.31)
        badge(c, 'Scuderia', 0, 0, 73, 88)
        c.restore()
      }
    }
  })
}

function smallPanels(c, t) {
  const [, front, tip, back, mirror, deck] = graphics[t.id]
  const { id, base, dark, stripe: trim, wing, partner } = t
  const bright = id === 'SF' || id === 'AMG' || id === 'R26'
  const blackWing = bright || id === 'RBR' || id === 'CA' || id === 'VCARB'
  const flapColor = blackWing ? dark : base
  paintPanel(c, 'flap', flapColor, 920, 127, () => {
    c.fillStyle = trim
    c.fillRect(0, 0, 920, 4)
    badge(c, front, 446, 65, 562, 91, inkOn(flapColor))
    if (id === 'SF') badge(c, 'HP', 803, 65, 80, 80)
    if (id === 'MCL') badge(c, 'Mastercard', 778, 65, 118, 83)
  })
  paintPanel(c, 'blade', dark, 920, 100, () => {
    badge(c, id === 'SF' ? 'Ray-Ban' : id === 'AMG' ? 'INEOS' : t.flank, 500, 54, 395, 84)
    if (id !== 'SF') badge(c, partner, 193, 54, 137, 58)
  })
  const frontBG = id === 'SF' || id === 'AMG' || id === 'R26' ? dark : base
  paintPanel(c, 'frontPlate', frontBG, 483, 205, () => {
    graphic(c, trim, 'M0 199 L483 186 V205 H0Z')
    badge(c, tip, 241, 116, 326, 72, inkOn(frontBG))
    if (id === 'AMG') badge(c, 'IWC', 273, 50, 112, 46)
  })
  const rearBG = id === 'A' ? trim : id === 'VCARB' ? dark : id === 'R26' ? dark : frontBG
  paintPanel(c, 'rearPlate', rearBG, 488, 534, () => {
    stripe(c, '#fff5', 'M0 38L488 13', 2)
    graphic(c, dark, 'M0 412 Q338 457 491 253 V534H0Z')
    badge(c, back, 244, 179, 382, 110, inkOn(rearBG))
    const small =
      id === 'SF' ? 'CEVA' : id === 'AMG' ? 'CrowdStrike' : back === t.emblem ? t.centre : t.emblem
    badge(c, small, 248, 298, 182, 72, inkOn(rearBG))
  })
  const rearUpper = id === 'FW' ? base : id === 'A' ? trim : id === 'VF' ? white : dark
  paintPanel(c, 'rear', rearUpper, 1182, 210, () => {
    c.fillStyle = trim
    c.fillRect(0, 0, 1182, 6)
    const ink = inkOn(rearUpper)
    if (id === 'SF') {
      // Two HP discs separated by the wing's central actuator.
      for (const x of [202, 980]) badge(c, 'HP', x, 103, 163, 163)
      badge(c, 'ferrarinv', 591, 105, 385, 82)
    } else {
      badge(c, wing, 591, 107, 885, 148, ink)
      for (const x of [90, 1092]) {
        if (id === 'MCL') badge(c, 'Mastercard', x, 95, 128, 91)
        else if (id === 'AMG') badge(c, 'Mercedes', x, 103, 92, 94)
        else if (id === 'RBR') badge(c, 'Ford', x, 100, 111, 52)
        else if (id === 'FW') badge(c, 'Gulf', x, 101, 89, 89)
        else if (id === 'VCARB') badge(c, 'cashapp', x, 103, 70, 70, '#03f16a')
        else stripe(c, base, `M${x - 29} 205L${x + 28} 3`, 24)
      }
    }
    for (const x of [39, 1143])
      for (const y of [38, 87, 137]) {
        c.fillStyle = '#08080b'
        c.fillRect(x, y, 6, 6)
      }
  })
  const mirrorBG = id === 'AMG' ? dark : id === 'SF' ? base : id === 'CA' ? dark : base
  paintPanel(c, 'mirror', mirrorBG, 250, 80, () => badge(c, mirror, 125, 40, 180, 49, inkOn(mirrorBG)))
  const cockpitBadge = {
    SF: 'ferrarinv',
    AMG: 'CrowdStrike',
    MCL: 'Dell Technologies',
    RBR: 'ROKT',
    AMR: 'honda',
    FW: 'Gulf',
    A: 'Alpine',
    VCARB: 'Cash App',
    R26: 'Revolut',
    VF: 'toyota',
    CA: 'IFS',
  }
  paintPanel(c, 'cheek', t.cockpit, 574, 90, () =>
    badge(c, cockpitBadge[id], 319, 42, 319, 47, inkOn(t.cockpit)),
  )
  paintPanel(c, 'brow', dark, 382, 20, () => {
    badge(c, t.centre, 191, 10, 120, 17)
    for (const x of [74, 308]) badge(c, t.flank, x, 10, 88, 14)
  })
  paintPanel(c, 'shoulder', 'transparent', 321, 159, () => {
    const undercoat = id === 'AMG' || id === 'VF' ? trim : base
    badge(c, deck, 160, 79, 263, 96, inkOn(undercoat))
  })
}
export function livery(color, number, detail) {
  const t = teamPaint(color)
  return texture(detail ? 2048 : 768, (c) => {
    // Distinguish two cars in the same team even from the back of the grid.
    const cameraBand = drivers.findIndex((d) => d.num === number) & 1 ? '#e3ff1a' : '#181920'
    const palette = [t.base, t.stripe, t.dark, cameraBand, t.cockpit, t.halo, black, white]
    paintPanel(c, 'palette', t.base, 8, 1, () =>
      palette.forEach((fill, i) => {
        c.fillStyle = fill
        c.fillRect(i, 0, 1, 1)
      }),
    )
    halo(c, t, number)
    sidePanels(c, t, number)
    nose(c, t, number)
    smallPanels(c, t)
    helmetPanels(c, t, number, helmetColours(color, number))
  })
}
