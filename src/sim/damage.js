// Three aero surfaces, then tyres and uprights in FL, FR, RL, RR order.
// Damage is permanent until recovery. Copy on write keeps prediction from
// mutating a packet that still belongs to the authoritative server.
export const FLAP_L = 0,
  FLAP_R = 1,
  REAR_WING = 2,
  TYRE = 3,
  ARM = 7,
  FLOOR = 11
export const corners = ['FL', 'FR', 'RL', 'RR']
export const flat = 0.6
export const undamaged = () => new Array(12).fill(0)
const unit = (v) => Math.max(0, Math.min(1, v))
const energy = (speed, threshold, failure) =>
  Math.pow(unit((speed - threshold) / (failure - threshold)), 1.34)
export const broken = (c) => c.damage.slice(ARM, FLOOR).some((v) => v >= 1)
export function repairTime(c) {
  const d = c.damage
  if (!d.some(Boolean)) return 0
  const front = Math.max(d[0], d[1])
  const wheels = d.slice(TYRE, ARM).filter((v) => v >= flat).length
  const arms = Math.max(...d.slice(ARM, FLOOR))
  return Math.ceil(2 + front * 2.4 + d[2] * 3 + wheels * 1.3 + arms * 6.5 + d[FLOOR] * 2)
}

// Only closing speed along the collision normal causes a hard impact.
// end is +1 for the nose, -1 for the tail, 0 for a side strike.
// side is the side of the vehicle, not the side of the circuit.
export function strike(c, speed, side, end) {
  if (!(speed > 0.35)) return
  const strength = unit(speed / 12)
  if (strength >= c.impact || c.impact < 0.11) {
    c.hitSide = side
    c.hitEnd = end
    c.hits++
  }
  c.impact = Math.max(c.impact, strength)
  if (speed < 1.45) return
  const d = c.damage.slice()
  const add = (i, value) => {
    d[i] = unit(d[i] + value)
  }
  // A frontal impact reaches the tyres after the wing crushes. A broadside
  // contact goes straight into the upright, often leaving the wing intact.
  const atFront = end >= 0
  if (end < 0) add(REAR_WING, energy(speed, 2.6, 11.4))
  for (const sign of [-1, 1]) {
    const near = side === 0 || side === sign
    const velocity = near ? speed : Math.max(0, speed * 0.57 - 2.8)
    const index = sign > 0 ? 1 : 0
    if (atFront) add(index, energy(velocity * (end ? 1 : 0.57), 1.45, 7.2))
    for (const axle of [0, 2]) {
      const wheel = index + axle
      const direct = !end || atFront === (axle === 0)
      const load = velocity * (direct ? (end ? 1 : 0.86) : 0.28)
      add(TYRE + wheel, energy(load, end ? 3.5 : 2.5, end ? 11.2 : 9))
      add(ARM + wheel, energy(load, end ? 4.5 : 3.2, end ? 16.5 : 13))
    }
  }
  add(FLOOR, energy(speed, end ? 10 : 4.8, 25))
  c.damage = d
  c.wrecked = broken(c)
}

export function damageReport(c) {
  const d = c.damage
  const faults = []
  for (let i = 0; i < 4; i++) {
    const name = corners[i] + ' '
    if (d[ARM + i] >= 1) faults.push(name + 'suspension broken')
    else if (d[TYRE + i] >= flat) faults.push(name + 'puncture')
    else if (d[ARM + i] > 0.08) faults.push(name + 'suspension bent')
    else if (d[TYRE + i] > 0.12) faults.push(name + 'tyre damage')
  }
  if (d[0] >= 1 && d[1] >= 1) faults.push('Front wing lost')
  else
    for (const i of [0, 1])
      if (d[i] > 0)
        faults.push((i === 0 ? 'Left' : 'Right') + ' front wing ' + (d[i] >= 1 ? 'lost' : 'damaged'))
  if (d[REAR_WING] > 0) faults.push('Rear wing ' + (d[REAR_WING] >= 1 ? 'lost' : 'damaged'))
  if (d[FLOOR] > 0.08) faults.push('Floor damage')
  return faults
}
