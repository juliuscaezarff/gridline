// The decals are rasterised into the car's own material at selection time.
// No image requests, DOM overlays, or draw calls per logo during a lap.
// Vector sources and credits are in docs/LIVERIES.md.
import paths from './brand-paths.json' with { type: 'json' }

const cache = new Map()
const white = '#ffffff',
  black = '#080a10'
function vector(c, id, x, y, w, h, ink, stroke, width = 0) {
  if (!cache.has(id)) {
    const [left, top, sx, sy, ...layers] = paths[id]
    cache.set(id, { left, top, sx, sy, layers: layers.map(([fill, d]) => [fill, new Path2D(d)]) })
  }
  const g = cache.get(id)
  c.save()
  c.translate(x, y)
  c.scale(w / g.sx, h / g.sy)
  c.translate(-g.left, -g.top)
  for (const [fixed, path] of g.layers) {
    if (stroke) {
      c.lineJoin = 'round'
      c.strokeStyle = stroke
      c.lineWidth = (width * g.sy) / h
      c.stroke(path)
    }
    c.fillStyle = fixed || ink
    c.fill(path)
  }
  c.restore()
}
function polygon(c, fill, points) {
  c.beginPath()
  for (let i = 0; i < points.length; i += 2) c.lineTo(points[i], points[i + 1])
  c.closePath()
  c.fillStyle = fill
  c.fill()
}
function disc(c, fill, x, y, r) {
  c.beginPath()
  c.arc(x, y, r, 0, 2 * Math.PI)
  c.fillStyle = fill
  c.fill()
}
function paint(c, d, fill, border, stroke = 1) {
  const path = new Path2D(d)
  if (border) {
    c.strokeStyle = border
    c.lineJoin = 'round'
    c.lineWidth = stroke
    c.stroke(path)
  }
  c.fillStyle = fill
  c.fill(path)
}

// A design-space bounding box, independent of font metrics and screen DPI.
export function lettering(
  c,
  text,
  x,
  y,
  w,
  h,
  fill,
  { italic = 0, weight = 700, face = 'Arial, sans-serif', edge, stroke = 5, tracking = 0 } = {},
) {
  c.save()
  c.textAlign = 'left'
  c.textBaseline = 'alphabetic'
  c.font = weight + ' 100px ' + face
  if ('letterSpacing' in c) c.letterSpacing = tracking + 'px'
  const m = c.measureText(text)
  const left = m.actualBoundingBoxLeft || 0
  const ascent = m.actualBoundingBoxAscent || 72
  const descent = m.actualBoundingBoxDescent || 0
  const height = ascent + descent
  c.translate(x + w / 2, y + h / 2)
  c.scale(w / ((left + m.actualBoundingBoxRight || m.width) + Math.abs(italic) * height), h / height)
  c.transform(1, 0, -italic, 1, 0, 0)
  const tx = (left - (m.actualBoundingBoxRight || m.width)) / 2
  const ty = (ascent - descent) / 2
  if (edge) {
    c.lineWidth = stroke
    c.strokeStyle = edge
    c.lineJoin = 'round'
    c.strokeText(text, tx, ty)
  }
  c.fillStyle = fill
  c.fillText(text, tx, ty)
  c.restore()
}

// Each symbol occupies its own 100 x 100 box. The caller chooses its aspect
// for the surface (inclined flaps need different foreshortening than a pod).
const badges = {
  Scuderia(c) {
    const shield = 'M3 4 Q50 -1 97 4 L95 51 C92 75 71 89 50 98 C29 89 8 75 5 51Z'
    paint(c, shield, '#ffda14', white, 6)
    paint(c, shield, '#ffdd1a', '#191416', 3.5)
    for (const [i, color] of ['#008852', white, '#e22430'].entries()) {
      c.fillStyle = color
      c.fillRect(6 + i * 29.3, 5, 29.5, 7)
    }
    vector(c, 'ferrari', 21, 15, 56, 69, black)
    for (const [letter, x] of [
      ['S', 17],
      ['F', 69],
    ])
      lettering(c, letter, x, 61, 14, 12, black, { face: 'Georgia, serif', italic: 0.12 })
  },
  HP(c) {
    disc(c, white, 50, 50, 50)
    vector(c, 'hp', 3, 3, 94, 94, '#0085cb')
  },
  Shell(c) {
    // Use the same silhouette for the white key line, yellow field
    // and red scallop, so the colours meet at every scale.
    const [x, y, w, h, layer] = paths.shell
    c.save()
    c.translate(4, 5)
    c.scale(92 / w, 90 / h)
    c.translate(-x, -y)
    paint(c, layer[1].split('z')[0] + 'Z', '#ffd500', white, 1.95)
    c.restore()
    vector(c, 'shell', 4, 5, 92, 90, '#e30c1a')
  },
  'V-Power'(c, ink) {
    c.save()
    c.scale(0.173, 0.88)
    c.translate(0, 7)
    badges.Shell(c)
    c.restore()
    lettering(c, 'V-Power', 21, 17, 78, 68, ink, { italic: 0.1 })
  },
  UniCredit(c, ink) {
    c.save()
    c.scale(0.2, 1)
    disc(c, white, 50, 50, 50)
    disc(c, '#e20b20', 50, 50, 47)
    paint(c, 'M7 75 L79 12 Q94 4 86 19 L52 88 L35 88 L55 42 L10 82Z', white)
    c.restore()
    lettering(c, 'UniCredit', 23, 10, 76, 79, ink)
  },
  'Ray-Ban'(c, ink) {
    lettering(c, 'Ray-Ban', 0, 0, 100, 100, ink, {
      italic: 0.18,
      face: '"Brush Script MT", "Apple Chancery", cursive',
    })
  },
  CEVA(c, ink) {
    lettering(c, 'CEVA', 0, 1, 100, 68, ink, { tracking: 9, weight: 500 })
    lettering(c, 'LOGISTICS', 12, 80, 76, 20, ink, { tracking: 34 })
  },
  DXC(c, ink) {
    lettering(c, 'DXC', 0, 0, 100, 100, ink, { weight: 500, tracking: -4 })
  },
  Mercedes(c, ink) {
    c.strokeStyle = ink
    c.lineWidth = 5
    c.beginPath()
    c.arc(50, 50, 46, 0, Math.PI * 2)
    c.stroke()
    polygon(c, ink, [50, 2, 57, 46, 91, 74, 50, 58, 9, 74, 43, 46])
  },
  PETRONAS(c, ink) {
    lettering(c, 'PETRONAS', 0, 0, 100, 100, ink, { italic: 0.135, weight: 900, tracking: 1.7 })
  },
  TeamViewer(c, ink) {
    vector(c, 'teamviewer', 0, 0, 15, 100, ink)
    lettering(c, 'TeamViewer', 18, 9, 82, 78, ink)
  },
  CrowdStrike(c, ink) {
    polygon(c, ink, [0, 2, 10, 26, 14, 99, 8, 49])
    polygon(c, ink, [0.5, 31, 8, 55, 11.5, 100])
    lettering(c, 'CROWDSTRIKE', 16, 13, 84, 69, ink, { italic: 0.18, weight: 900 })
  },
  Snapdragon(c, ink) {
    vector(c, 'snapdragon', 0, 0, 17, 100, ink)
    lettering(c, 'Snapdragon', 20, 20, 80, 66, ink, { weight: 500 })
  },
  IWC(c, ink) {
    lettering(c, 'IWC', 0, 1, 100, 66, ink, { face: 'Times New Roman, serif', tracking: 3 })
    lettering(c, 'SCHAFFHAUSEN', 8, 79, 84, 18, ink, { tracking: 11 })
  },
  Mastercard(c) {
    c.scale(0.617, 1)
    disc(c, '#ed001b', 50, 50, 50)
    disc(c, '#ff9700', 112, 50, 50)
    paint(c, 'M81 10.77 A50 50 0 0 1 81 89.23 A50 50 0 0 1 81 10.77', '#ff5f00')
  },
  Gemini(c, ink) {
    const g = c.createLinearGradient(0, 45, 20, 15)
    g.addColorStop(0, '#28dba6')
    g.addColorStop(0.35, '#4c9fff')
    g.addColorStop(0.65, '#904ee8')
    g.addColorStop(1, '#ff6058')
    vector(c, 'googlegemini', 0, 0, 21, 100, g)
    lettering(c, 'Gemini', 24, 10, 76, 80, ink, { weight: 500 })
  },
  Dropbox(c, ink) {
    vector(c, 'dropbox', 0, 3, 21, 94, ink)
    lettering(c, 'Dropbox', 24, 10, 76, 79, ink, { tracking: -3 })
  },
  'Dell Technologies'(c, ink) {
    lettering(c, 'DELL', 0, 0, 100, 60, ink, { tracking: -5, weight: 900 })
    lettering(c, 'Technologies', 1, 68, 98, 32, ink, { weight: 500 })
  },
  Ford(c) {
    c.fillStyle = white
    c.beginPath()
    c.ellipse(50, 50, 50, 50, 0, 0, 7)
    c.fill()
    vector(c, 'ford', 1, 1, 98, 98, '#063275')
  },
  Mobil1(c, ink) {
    lettering(c, 'M', 0, 8, 21, 84, ink, { weight: 900 })
    lettering(c, 'o', 23, 27, 16, 65, '#fe1732', { weight: 900 })
    lettering(c, 'bil', 41, 8, 29, 84, ink, { weight: 900 })
    c.fillStyle = ink
    c.fillRect(74, 0, 26, 100)
    lettering(c, '1', 80, 9, 12, 82, ink === black ? 'white' : '#070911', { weight: 900 })
  },
  'Red Bull'(c) {
    lettering(c, 'Red Bull', 1, 6, 98, 88, '#ef092d', {
      edge: '#fefdf6',
      stroke: 8,
      tracking: -4,
      weight: 900,
    })
  },
  // The solitary charging bull is a painted silhouette. Its head points
  // toward the air inlet on both sides of the car.
  Bull(c) {
    const red = '#e60928'
    c.scale(1 / 3, 1 / 1.08)
    // Rear hocks stretch back while the forelegs fold below the chest.
    paint(
      c,
      'M177 29 Q201 22 222 53 L236 67 L263 75 L274 83 L292 85 L282 93 L265 93 L258 88 L232 85 Q214 85 201 65 L182 62Z',
      red,
      white,
      4,
    )
    paint(c, 'M93 54 L128 57 Q143 75 127 85 L103 91 L99 80 L113 78 L119 73 L99 69Z', red, white, 4)
    paint(
      c,
      'M14 67 Q28 56 33 47 L47 34 L36 29 L50 28 L55 29 L63 23 Q71 7 98 8 Q119 6 139 16 Q156 21 176 22 Q207 19 223 37 L244 59 L256 62 L273 72 L294 79 L298 85 L283 84 Q266 74 246 72 L230 70 Q217 68 209 58 L197 54 Q180 68 160 65 L142 63 L124 60 L110 59 Q116 71 111 79 Q100 93 82 93 L74 95 L69 91 L62 91 L59 79 L72 79 L75 83 L90 79 L95 75 L84 66 L76 62 L68 67 L57 69 L41 75 L32 80 L21 80 L20 75 L14 73 L7 74 L2 69Z',
      red,
      white,
      4,
    )
    paint(
      c,
      'M45 44 Q26 61 8 61 Q28 59 37 43 L44 37Z M48 51 L61 46 L54 54 L43 57Z M78 26 Q91 42 80 53 L79 43 L74 35 L75 47 L69 43Z M113 54 Q136 45 144 28 Q139 48 123 56Z M126 19 L119 30 L121 17Z M185 57 Q202 44 214 53 L207 48 Q194 45 185 57Z M34 68 L43 64 L38 71Z',
      white,
    )
    paint(c, 'M14 69 L20 68 L19 72 L14 72Z M30 75 L43 70 L38 75Z M260 71 L269 76 L272 75Z', '#92142a')
  },
  'TAG Heuer'(c) {
    paint(c, 'M1 1 H99 V72 L50 99 L1 72Z', '#007250', white, 3)
    c.fillStyle = '#e92430'
    c.fillRect(3, 3, 94, 39)
    lettering(c, 'TAG', 8, 7, 84, 32, white)
    lettering(c, 'HEUER', 6, 48, 88, 24, white)
  },
  Honda(c, ink) {
    lettering(c, 'HONDA', 0, 0, 100, 100, ink, { face: 'Georgia,serif', weight: 900 })
  },
  aramco(c, ink) {
    lettering(c, 'aramco', 0, 0, 100, 100, ink, { weight: 700, tracking: -4 })
  },
  Atlassian(c, ink) {
    vector(c, 'atlassian', 0, 0, 15, 97, ink)
    lettering(c, 'ATLASSIAN', 18, 12, 82, 76, ink, { tracking: 2 })
  },
  Barclays(c, ink) {
    vector(c, 'barclays', 0, 0, 15, 100, ink)
    lettering(c, 'BARCLAYS', 17, 16, 83, 68, ink, { face: 'Georgia,serif' })
  },
  Gulf(c) {
    disc(c, white, 50, 50, 50)
    disc(c, '#ff6500', 50, 50, 45)
    c.fillStyle = white
    c.fillRect(0, 31, 100, 38)
    lettering(c, 'Gulf', 5, 33, 90, 34, '#003268')
  },
  Williams(c, ink) {
    paint(c, 'M0 4H23L27 57L49 4H66L68 49L83 4H100L63 96H45L43 57L24 96H6Z', ink)
  },
  BWT(c, ink) {
    lettering(c, 'BWT', 2, 9, 96, 81, ink, { edge: '#092965', weight: 900, stroke: 12, tracking: -1.6 })
  },
  Alpine(c, ink) {
    polygon(
      c,
      ink,
      [
        0, 97, 58, 2, 74, 2, 94, 91, 100, 97, 70, 97, 60, 20, 30, 81, 40, 81, 44, 67, 100, 67, 97, 75, 27, 75,
        14, 97,
      ],
    )
  },
  MSC(c, ink) {
    c.save()
    c.translate(14, 50)
    c.scale(0.145, 0.5)
    for (let i = 0; i < 16; i++) {
      c.rotate(Math.PI / 8)
      polygon(c, ink, [0, -96, 15, 2, -15, 2])
    }
    disc(c, '#142045', 0, 0, 41)
    disc(c, ink, 0, 0, 24)
    c.restore()
    lettering(c, 'MSC', 31, 5, 69, 90, ink, { face: 'Georgia,serif', weight: 500 })
  },
  eni(c, ink) {
    lettering(c, 'eni', 0, 6, 63, 94, ink, { weight: 700, tracking: -4 })
    c.translate(66, 5)
    c.scale(0.331, 0.89)
    paint(
      c,
      'M16 42 L22 13 L32 19 L40 10 L40 23 L37 27 L46 37 L52 35 L52 42 L66 43 L75 52 L87 52 L96 42 Q91 60 78 61 L69 63 L54 57 L40 64 L30 55 L24 65 L9 63 L18 51Z',
      ink,
    )
    for (const x of [5, 17, 30, 49, 63, 75])
      polygon(c, ink, [x + 7, 57, x + 15, 55, x + 8, 71, x + 6, 89, x - 2, 92, x + 2, 69])
    paint(c, 'M6 5 L18 19 L16 29 L12 38 L4 32 L0 24 L7 29 L3 18 L10 21Z', '#f31c33')
  },
  'Mercado Libre'(c, ink) {
    vector(c, 'mercadopago', 0, 10, 29, 78, ink)
    lettering(c, 'mercado', 33, 0, 67, 46, ink)
    lettering(c, 'libre', 34, 53, 38, 46, ink)
  },
  'Cash App'(c, ink) {
    c.fillStyle = white
    c.fillRect(3, 12, 15, 78)
    vector(c, 'cashapp', 0, 0, 21, 100, '#00ce43')
    lettering(c, 'Cash App', 25, 12, 75, 79, ink)
  },
  Revolut(c, ink) {
    vector(c, 'revolut', 0, 0, 16, 99, ink)
    lettering(c, 'evolut', 17, 0, 83, 99, ink, { tracking: -3 })
  },
  Castrol(c, ink) {
    c.fillStyle = '#13aa54'
    c.fillRect(0, 0, 24, 100)
    paint(c, 'M0 88 L24 5 L24 51 L0 100Z', '#ef3241')
    lettering(c, 'Castrol', 25, 12, 75, 72, ink, { italic: 0.18 })
  },
  bp(c, ink) {
    c.save()
    c.translate(39, 55)
    c.scale(0.41, 0.44)
    for (const [r, color] of [
      [99, '#007b39'],
      [73, '#8ac640'],
      [53, '#ffdc13'],
    ]) {
      for (let i = 0; i < 18; i++) {
        c.rotate(Math.PI / 9)
        polygon(c, color, [0, -r, r * 0.26, -r * 0.33, -r * 0.26, -r * 0.33])
      }
    }
    disc(c, white, 0, 0, 26)
    c.restore()
    lettering(c, 'bp', 76, 0, 24, 26, ink, { weight: 500 })
  },
  TGR(c) {
    c.fillStyle = '#08090b'
    c.fillRect(0, 0, 100, 100)
    polygon(c, '#ed1226', [56, 0, 100, 0, 100, 100, 42, 100])
    lettering(c, 'GR', 3, 11, 95, 77, white, { weight: 900, italic: 0.23, tracking: -4 })
  },
  HAAS(c, ink) {
    lettering(c, 'HAAS', 8, 7, 92, 86, ink, { weight: 900, italic: 0.45, tracking: -4 })
    polygon(c, ink, [0, 39, 86, 46, 8, 53])
  },
  TWG(c, ink) {
    lettering(c, 'TWG', 0, 6, 76, 88, ink, { face: 'Georgia,serif', weight: 900, tracking: -4 })
    polygon(c, ink, [77, 7, 100, 7, 86, 96, 84, 81, 95, 18, 81, 18, 88, 36, 83, 61])
  },
  Cadillac(c, ink) {
    lettering(c, 'Cadillac', 0, 0, 100, 100, ink, {
      italic: 0.26,
      face: '"Brush Script MT", "Apple Chancery", cursive',
    })
  },
  Claro(c, ink) {
    lettering(c, 'Claro', 0, 19, 90, 79, ink, { tracking: -5 })
    polygon(c, ink, [76, 0, 80, 0, 80, 19, 76, 19])
    polygon(c, ink, [96, 1, 99, 5, 88, 25, 84, 20])
    polygon(c, ink, [91, 37, 100, 31, 100, 37, 91, 43])
  },
}

export function mark(c, id, x, y, w, h, ink = white) {
  c.save()
  c.translate(x - w / 2, y - h / 2)
  if (id === 'OKX') id = 'okx'
  if (Object.hasOwn(badges, id)) {
    c.scale(w / 100, h / 100)
    badges[id](c, ink)
  } else if (Object.hasOwn(paths, id)) vector(c, id, 0, 0, w, h, ink)
  else lettering(c, id, 0, 0, w, h, ink)
  c.restore()
}
