import { defaultCircuit } from '../circuits/registry.js'
import { ARM, damageReport, flat, FLOOR, repairTime, TYRE } from '../sim/damage.js'

export function pitCue(car, cars, hard, circuit = defaultCircuit) {
  const { boxDistance, ENTRY, EXIT, HAND_BACK, occupied, PIT_IN, PIT_OUT, PIT_SPEED, pitStation } =
    circuit.pitlane
  if (car.wrecked || car.repair || car.finish || car.dnf) return ''
  const s = pitStation(car.s)
  const metres = (distance) => Math.max(0, Math.round(distance)) + ' m'
  if (car.pitHandover) return 'You drive · Steer + use pedals'
  if (!car.inPits) {
    // Match the entry and merge tapers in sim/guidance without loading its driver data.
    if (s >= ENTRY && s < PIT_IN && car.d > 8.9)
      return (!hard && car.v > PIT_SPEED ? 'Brake · ' : '') + 'Pit in ' + metres(PIT_IN - s) + ' · 80 km/h'
    if (s >= PIT_OUT && s < EXIT && car.d > 9.5) return 'Merge · ' + metres(EXIT - s)
    return ''
  }
  if (car.pitSpeeding && s < PIT_IN + 75) return 'Pit speeding · +5 s'
  if (car.pitService) return 'Auto pit · Service ' + car.pitService.toFixed(2) + ' s'
  if (car.pitWaiting || (s > PIT_OUT && car.v < 1)) return 'Auto pit · Waiting for traffic'
  if (car.pitApproach)
    return 'Auto stop · ' + (car.damage[0] || car.damage[1] ? 'Tyres + front' : 'Fresh tyres')
  if (car.pitServed) return (HAND_BACK - s <= 65 ? 'Take over in ' : 'Auto exit · ') + metres(HAND_BACK - s)
  if (occupied(car, cars)) return 'Auto pit · Crew busy'
  return 'Auto pit · Box in ' + metres(boxDistance(car))
}

export function gripCue(car, hit) {
  if (car.repair || car.finish || car.dnf) return ''
  if (car.ghost) return 'Rejoining · ' + seconds(car.ghost)
  if (hit) {
    const end = car.hitEnd > 0 ? 'Front' : car.hitEnd < 0 ? 'Rear' : ''
    const side = car.hitSide > 0 ? 'right' : car.hitSide < 0 ? 'left' : ''
    return [end, side, 'impact'].filter(Boolean).join(' ')
  }
  if (car.wrecked || car.inPits) return ''
  if (car.off) return 'Off track'
  if (car.rough > 0.1 && ['grass', 'gravel'].includes(car.surface)) return car.surface
  if (car.lockup > 0.5) return 'Lock-up'
  if (car.spin > 0.34) return 'Wheelspin'
  if (car.heat > 0.79) return 'Tyres hot'
  if (car.wear > 0.72) return 'Tyres worn'
  return ''
}

export function aids(car, difficulty) {
  if (car.finish || car.dnf || car.wrecked || car.repair || car.inPits) return ''
  if (difficulty === 'beginner') return car.autoBrake ? 'Auto brake' : 'Brake + steer assist'
  return difficulty === 'hard' ? 'Aids off' : 'Traction + stability'
}

const seconds = (value) => (Math.ceil(value * 10) / 10).toFixed(1) + ' s'

// GP models lost downforce at either end. Describe what the road driver
// will feel without claiming a Formula wing is fitted to their car.
export function faults(car, practice) {
  if (car.finish || car.dnf || car.pitService || car.pitApproach) return null
  const damaged = car.damage?.some(Boolean)
  if (!damaged && !car.wrecked && !car.repair) return null
  const list = damaged ? damageReport(car) : []
  const broken = list.find((t) => t.endsWith('broken'))
  const puncture = list.find((t) => t.endsWith('puncture'))
  const fault = broken || puncture || list[0] || ''
  let title = fault.replace(/wing lost|wing damaged/, 'damage')
  let effect = 'Reduced grip'
  if (car.wrecked) {
    title = car.repair ? 'Wrecked' : 'Wrecked · Stop'
    effect = broken || 'Suspension broken'
  } else if (fault.includes('suspension')) effect = 'Steering pull'
  else if (fault.includes('wing')) effect = fault.startsWith('Rear') ? 'Less rear grip' : 'Less front grip'
  else if (fault.includes('Floor')) effect = 'More drag'
  else if (!fault) {
    title = damaged ? 'Minor damage' : ''
    effect = ''
  }
  let action
  if (car.repair) action = 'Repairs · ' + seconds(car.repair)
  else if (car.inPits && !car.wrecked) action = 'Auto pit'
  else {
    const duration = practice ? 0.75 : Math.max(1.5, repairTime(car))
    action = 'Recover · ' + duration + ' s'
  }
  return { title, effect, action }
}

// Index the body, suspension and tyre colours by the shared damage array.
export const diagram = `<svg viewBox="0 0 42 74" aria-hidden="true">
  <path data-part="0" d="M7 6Q10 3 21 3"/><path data-part="1" d="M21 3Q32 3 35 6"/>
  <path data-part="2" d="M8 69Q21 73 34 69"/>
  ${[0, 1, 2, 3]
    .map((i) => {
      const x = i % 2 ? 37 : 5,
        y = i < 2 ? 17 : 57
      return `<path data-part="${ARM + i}" d="M${x} ${y}H21"/>
      <path data-part="${TYRE + i}" stroke-width="8" d="M${x} ${y - 5}v10"/>`
    })
    .join('')}
  <path data-part="${FLOOR}" d="M13 10H29L32 28V62H10V28Z" fill="#263544" stroke-width="3"/>
  <path d="M15 21H27L26 30H16ZM16 49H26L28 55H14Z" fill="#9eb3c5" stroke="none"/>
</svg>`

export function condition(value, index) {
  const failed = index >= TYRE && index < ARM ? flat : 1
  return value >= failed ? '#ff4638' : value > 0 ? '#ffc349' : '#82949f'
}
