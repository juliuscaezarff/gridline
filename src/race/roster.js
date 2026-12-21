import { cleanName } from '../net/driver-name.js'
// Text-only season-opening entries. Numbers and names from the 2026 entry list.
const lineup = [
  ['Ferrari', '#ed171b', 'Charles Leclerc', 16, 'Lewis Hamilton', 44],
  ['Mercedes', '#92a6af', 'George Russell', 63, 'Kimi Antonelli', 12],
  ['McLaren', '#ff8000', 'Lando Norris', 1, 'Oscar Piastri', 81],
  ['Red Bull Racing', '#182962', 'Max Verstappen', 3, 'Isack Hadjar', 6],
  ['Aston Martin', '#006f62', 'Fernando Alonso', 14, 'Lance Stroll', 18],
  ['Williams', '#1154dc', 'Carlos Sainz', 55, 'Alex Albon', 23],
  ['Alpine', '#129bda', 'Pierre Gasly', 10, 'Franco Colapinto', 43],
  ['Racing Bulls', '#f4f6ff', 'Liam Lawson', 30, 'Arvid Lindblad', 41],
  ['Audi', '#a29f9a', 'Nico Hülkenberg', 27, 'Gabriel Bortoleto', 5],
  ['Haas', '#e4e4e4', 'Esteban Ocon', 31, 'Oliver Bearman', 87],
  ['Cadillac', '#393b44', 'Sergio Pérez', 11, 'Valtteri Bottas', 77],
]
export const drivers = lineup.flatMap(([team, color, a, n, b, m]) =>
  [
    [a, n],
    [b, m],
  ].map(([name, num]) => ({ team, color, name, num, tag: name.split(' ').at(-1).slice(0, 3).toUpperCase() })),
)
export const setups = ['Balanced', 'High downforce', 'Low drag']
// Percent of brake pressure sent to the front axle.
export const biases = [53, 54.5, 56.3, 58, 59.5]
export const defaultBias = biases[2]
export const validBias = (value) => (biases.includes(value) ? value : defaultBias)
export const gridSize = 8
// A missing, invalid or filtered name is left out, never an error, so the
// seat shows its roster driver. Old clients that send no name keep working.
export function entry(id, choice, others = []) {
  let driver = Number.isInteger(choice?.driver) && drivers[choice.driver] ? choice.driver : 0
  while (others.some((o) => o.driver === driver)) driver = (driver + 1) % drivers.length
  const setup = [0, 1, 2].includes(choice?.setup) ? choice.setup : 0
  const seat = {
    id,
    driver,
    setup,
    bias: validBias(choice?.bias),
    manual: choice?.manual === true,
    bot: false,
  }
  const name = cleanName(choice?.name)
  if (name) seat.name = name
  return seat
}
// The name other people see: the chosen driver name, or the roster
// driver's name for bots, old clients and rejected names.
export const displayName = (player) => player?.name || drivers[player?.driver]?.name || 'Driver'
export function grid(humans, fill) {
  const result = humans.map((h) => ({ ...h }))
  for (let i = 0; fill && result.length < gridSize; i++) {
    const driver = (i * 2 + 2) % drivers.length
    if (!result.some((r) => r.driver === driver)) result.push({ id: 'bot' + i, driver, setup: 0, bot: true })
  }
  return result
}
