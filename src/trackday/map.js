import { LENGTH, sample } from '../circuit/track.js'

// The rotation, scale and 490 samples match the GP overview in ui/interface.
// That module also loads the Formula roster, menus and garage.
export function point(s, hdg = 0) {
  const { x, z, angle } = sample(s)
  return {
    x: Math.round((x * 0.58 + z * 0.815) * 0.178),
    y: Math.round((z * 0.58 - x * 0.815) * 0.178),
    heading: Math.round(((angle + hdg - Math.atan2(0.815, 0.58)) * 180) / Math.PI),
  }
}
const trace = Array.from({ length: 490 }, (_, i) => point((i * LENGTH) / 490))
const path = 'M' + trace.map(({ x, y }) => [x, y]).join('L') + 'Z'
const xs = trace.map((p) => p.x)
const ys = trace.map((p) => p.y)
const left = Math.min(...xs) - 14
const top = Math.min(...ys) - 14
const width = Math.max(...xs) + 14 - left
const height = Math.max(...ys) + 14 - top
const pose = ({ x, y, heading }) => `translate(${x} ${y}) rotate(${heading})`
const chevron = (s) =>
  `<path transform="${pose(point(s))}" d="M-5 4L0 -3 5 4" stroke="#111923" stroke-width="3"/>`

export const circuit = `<svg id="map" class="map" role="group" aria-label="Sepang · Grid numbers" viewBox="${left} ${top} ${width} ${height}">
  <path d="${path}" stroke="#03080ecf" stroke-width="9"/>
  <path d="${path}" stroke="white" stroke-width="5"/>
  ${chevron(1000)}${chevron(2900)}${chevron(4400)}
  <path transform="${pose(point(0))}" d="M-7 0H7" stroke="#ff372c" stroke-width="4"/>
  <g id="stations" aria-hidden="true"></g><g id="dots"></g>
  <path id="self" role="img" aria-label="You" d="M0 -13 10 10 0 6 -10 10Z" fill="#ff372c" stroke="white" stroke-width="3"/>
</svg>`

// Keep a point at the true station. Offset just the number when several
// drivers share a few pixels, especially on the grid or at the lap seam.
const offsets = []
for (let x = -3; x <= 3; x++)
  for (let y = -3; y <= 3; y++) offsets.push({ x: x * 24, y: y * 24, cost: x * x + y * y })
offsets.sort((a, b) => a.cost - b.cost)

export function labelPoint(p, placed) {
  for (const delta of offsets) {
    const x = p.x + delta.x
    const y = p.y + delta.y
    if (x < left + 11 || x > left + width - 11 || y < top + 11 || y > top + height - 11) continue
    if (!placed.some((q) => (q.x - x) ** 2 + (q.y - y) ** 2 < 23 ** 2)) return { x, y }
  }
  return p
}

function attribute(el, key, value) {
  if (el.getAttribute(key) !== value) el.setAttribute(key, value)
}

export function driverMap({ self, stations, dots }, field, you) {
  const rivals = new Map()
  for (const [id, number] of field) {
    if (id === you) continue
    // Put every connector behind all the numbers, even in a tight pack.
    stations.insertAdjacentHTML(
      'beforeend',
      '<g><path stroke="#9de2ff"/><circle r="3" fill="#9de2ff" stroke="#07101b"/></g>',
    )
    dots.insertAdjacentHTML(
      'beforeend',
      `<g role="img"><circle r="11" fill="#9de2ff" stroke="#07101b"/>
        <text y="6" text-anchor="middle">${number}</text></g>`,
    )
    rivals.set(id, { station: stations.lastElementChild, label: dots.lastElementChild })
  }
  return (cars, me) => {
    const local = point(me.s, me.hdg)
    attribute(self, 'transform', pose(local))
    attribute(self, 'display', me.dnf ? 'none' : 'inline')
    const placed = [local]
    for (const car of cars) {
      if (car === me) continue
      const { station, label } = rivals.get(car.id)
      const out = car.finish || car.dnf
      attribute(label, 'display', out ? 'none' : 'inline')
      attribute(station, 'display', out ? 'none' : 'inline')
      if (out) continue
      const p = point(car.s)
      const tag = labelPoint(p, placed)
      placed.push(tag)
      attribute(label, 'aria-label', `${field.get(car.id)} · ${car.name}`)
      attribute(station, 'transform', `translate(${p.x} ${p.y})`)
      attribute(station.firstElementChild, 'd', `M0 0L${tag.x - p.x} ${tag.y - p.y}`)
      attribute(label, 'transform', `translate(${tag.x} ${tag.y})`)
    }
  }
}
