// Run with node tests/support/overtaking.mjs. For a historical comparison
// run this file at the same relative path with the older sources.
import { TURNS, locate, sample } from '../../src/circuit/track.js'
import { DT, play, race } from '../../src/race/race.js'
import { entry } from '../../src/race/roster.js'
import { gearInfo, lock, step } from '../../src/sim/sim.js'
import { steeringAxis } from '../../src/ui/controls.js'

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(v, lo))
const gaps = [6, 8, 10, 12, 14, 16]
// Sustained turn-in stations measured in beginner.test.js.
const turns = [
  { ...TURNS[0], at: 305 },
  { ...TURNS[14], at: 4813 },
]

// Both levels aim 3.8 m inside the centreline. This is a scripted
// comparison driver, independent of the AI and its speed plan.
function aim(c, dir) {
  const look = 6.25 + c.v * 0.47
  const a = locate(c.s, c.d),
    b = locate(c.s + look, dir * 3.8)
  const dx = b.x - a.x,
    dz = b.z - a.z
  const error = Math.atan2(dx, -dz) - a.angle - c.hdg - c.slip
  return clamp((2 * Math.sin(error) * (3.6 + 0.0008 * c.v ** 2)) / Math.hypot(dx, dz) / lock(c.v), -1, 1)
}

function attempt({ at, end, dir }, gap, move, mark) {
  const difficulty = mark ? 'intermediate' : 'beginner'
  const r = race([entry('you'), { ...entry('rival', { driver: 3 }), bot: true }], 3, { difficulty })
  const [c, bot] = r.cars
  const v = move ? 55 : 60
  r.tick = 200
  for (const x of r.cars)
    Object.assign(x, {
      start: 'away',
      lap: 1,
      s: at - (move ? 225 : 185) + (x.bot ? gap : 0),
      d: move || x.bot ? 0 : dir * 3.8,
      v,
      gear: gearInfo(v).gear,
      throttle: 1,
    })

  let steer = 0,
    gas = 1,
    brake = 0,
    crossed,
    turnIn,
    first,
    other
  const every = move ? 6 : 1
  for (let i = 0; i < 20 / DT && c.s < end; i++) {
    if (move && i < 66) {
      // Move, centre and straighten. Then update the stick and
      // (Intermediate only) pedals at 100 ms intervals.
      const key = i < 3 ? 0 : i < 27 ? 1 : i < 45 ? 0 : -1
      steer = steeringAxis(key * dir * 0.6)
    } else if (i % every === 0) {
      steer = aim(c, dir)
      if (mark && at - c.s <= mark) {
        // A firm manual stop, then feed power back in on the exit.
        const target = 19.5 + Math.max(0, c.s - end + (move ? 48 : 35)) * 0.2
        brake = clamp((c.v - target) * 0.4, 0, 0.93)
        gas = clamp((target - c.v) * 0.5 + 0.08)
      }
    }
    const input = { steer, gas, brake }
    // Slot zero steps first. Even a gentle contact that adds no hit
    // will move it away from the pose before collision resolution.
    const expected = structuredClone(c)
    step(expected, input, DT, r)
    play(r, { you: input })
    if (c.hits || bot.hits || c.s !== expected.s || c.d !== expected.d) return { status: 'touch' }
    if (
      r.cars.some(
        (x) =>
          x.off || x.invalid || x.penalty || x.repair || x.ghost || Math.abs(x.d) > sample(x.s).width - 1.025,
      )
    )
      return { status: 'wide' }
    if (c.brake > 0.1) first ??= at - c.s
    if (bot.brake > 0.1) other ??= at - bot.s
    if (c.s >= at) turnIn ??= c.v * 3.6
    if (c.s >= bot.s) crossed ??= (c.d - bot.d) * dir
  }
  const lead = c.s - bot.s
  const status = c.s < end ? 'timeout' : lead > 5.2 && crossed > 0 ? 'pass' : lead > 0 ? 'side' : 'behind'
  return { status, first, other, turnIn, lead }
}

const fixed = (v) => v?.toFixed(1) ?? '–'
console.log('Gaps 6/8/10/12/14/16 m. p = pass, s = side, b = behind, t = touch or timeout, w = wide.')
console.log(
  'The 10 m columns show player and AI brake distances (m), turn-in speed (km/h) and exit lead (m).',
)
for (const move of [false, true])
  for (const turn of turns)
    for (const mark of [0, 90, 88, 86, 84, 82]) {
      const attempts = gaps.map((gap) => attempt(turn, gap, move, mark))
      const { first, other, turnIn, lead } = attempts[2]
      console.log(
        move ? 'move' : 'set ',
        'T' + turn.n,
        mark ? 'Intermediate ' + mark + ' m' : 'Beginner auto',
        attempts.map((x) => x.status[0]).join(''),
        [first, other, turnIn, lead].map(fixed).join(' '),
      )
    }
