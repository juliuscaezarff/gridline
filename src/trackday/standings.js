import { carById } from './roster.js'
import { driverMap } from './map.js'

export function clock(seconds) {
  const ms = Math.round(Math.max(0, seconds) * 1000)
  return `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`
}

export const classifiedTime = (car) => car.finish + (car.penalty || 0)

// Live packets contain unwrapped progress, not sector or interval times.
// Only compare seconds once both cars have crossed the finish line.
export function gap(car, leader) {
  if (car.dnf) return 'DNF'
  if (car.finish) {
    const total = classifiedTime(car)
    return car === leader ? clock(total) : '+' + (total - classifiedTime(leader)).toFixed(3) + ' s'
  }
  if (car === leader) return 'Leader'
  return '+' + Math.max(0, Math.round(leader.s - car.s)) + ' m'
}

export function write(el, value) {
  if (el.textContent !== String(value)) el.textContent = value
}

// Grid numbers stay with the seat, even for identical plates and models.
// A new dashboard (and field) is created on rematch.
export function standings(nodes, cars, you, circuit) {
  const field = new Map(cars.map((car, index) => [car.id, index + 1]))
  const drawMap = driverMap(nodes, field, you, circuit)
  const rows = new Map()
  for (const car of cars) {
    nodes.standings.insertAdjacentHTML(
      'beforeend',
      `<div class="timing-row">
      <b></b><i title="Time penalty"></i><span class="who"><bdi></bdi></span><small></small>
      <span class="number">${field.get(car.id)}</span></div>`,
    )
    const row = nodes.standings.lastElementChild
    const [rank, penalty, who, interval] = row.children
    penalty.style.setProperty('--paint', carById(car.carId).color)
    row.classList.toggle('highlight', car.id === you)
    rows.set(car.id, { row, rank, penalty, name: who.firstElementChild, interval })
  }
  let layout
  return (sorted, me, laps) => {
    drawMap(sorted, me)
    nodes.standings.toggleAttribute('hidden', !laps)
    if (!laps) return
    for (const [index, car] of sorted.entries()) {
      const { row, rank, penalty, name, interval } = rows.get(car.id)
      const current = nodes.standings.children[index]
      if (row !== current) nodes.standings.insertBefore(row, current)
      write(rank, index + 1)
      write(interval, gap(car, sorted[0]))
      row.classList.toggle('retired', !!car.dnf)
      const cost = car.penalty ? '+' + car.penalty + ' s' : ''
      if (cost !== penalty.textContent || name.textContent !== car.name) {
        write(penalty, cost)
        write(name, car.name)
        layout = null
      }
    }

    // Fit even 16 wide characters without reading dimensions on every tick.
    const size = [innerWidth, innerHeight, document.fonts.status].join('/')
    if (layout !== size) {
      const fits = Array.from(rows.values(), ({ name }) => ({
        name,
        scale: Math.min(1, name.parentElement.clientWidth / name.offsetWidth),
      }))
      layout = [innerWidth, innerHeight, document.fonts.status].join('/')
      for (const { name, scale } of fits) name.style.transform = `scaleX(${scale})`
    }
  }
}
