// Wheel speed in m/s at the shift light for each sequential ratio.
// Leave a short stretch above the light for the driver to pull the paddle.
const shiftSpeeds = [31, 42, 52, 62, 71, 80, 88, 96]
const shiftRPM = 12700,
  idleRPM = 4200,
  limitRPM = 13600
const upTime = 0.1,
  downTime = 0.12
const unit = (x) => Math.max(0, Math.min(1, x))
const revs = (v, gear) => (v * shiftRPM) / shiftSpeeds[gear - 1]
const valid = (gear) => Number.isInteger(gear) && gear >= 1 && gear <= shiftSpeeds.length

export const revLightOn = (rpm, index) => rpm >= 5700 + 500 * index

// Omitting the ratio gives the recommended gear for a rolling car. The
// actual gear can differ on lift-off and when the driver selects a ratio.
export function gearInfo(v, gear) {
  if (!valid(gear)) {
    gear = 1
    while (gear < shiftSpeeds.length && v >= shiftSpeeds[gear - 1]) gear++
  }
  return { gear, rpm: Math.round(Math.min(14400, Math.max(idleRPM, revs(v, gear)))) }
}

export function engineSpeed(c) {
  if (c.start && c.start !== 'away') return Math.round(idleRPM + c.rev * 8600)
  const { gear, rpm } = gearInfo(c.v, c.gear)
  // Below clutch engagement speed the engine can free-rev without stalling.
  const launch = Math.max((c.rev || 0) * 8000, (c.throttle || 0) * 3300 * unit(1 - c.v / 15))
  let engine = rpm + launch + (c.spin || 0) * 1900
  if (c.shiftTime > 0) {
    // Engine inertia carries some revs into the taller gear.
    engine += (gearInfo(c.v, gear - 1).rpm - rpm) * (c.shiftTime / upTime) ** 3
  } else if (c.shiftTime < 0) {
    // A throttle blip matches input-shaft speed as the shorter gear engages.
    const phase = 1 + c.shiftTime / downTime
    const change = rpm - gearInfo(c.v, gear + 1).rpm
    engine += change * (0.29 * Math.sin(Math.PI * phase) - (1 - phase) ** 6)
  }
  return Math.round(Math.min(limitRPM, engine))
}

// Advance a single sequential selection. input.shift is a one-frame edge.
// A positive timer indicates an upshift and a negative one a downshift.
export function transmission(c, shift, dt) {
  const automatic = !c.manual || c.bot
  const v = c.v
  // Seed rolling starts from road speed, including freshly created cars
  // inserted at speed for practice, prediction or a physics replay.
  if (!valid(c.gear) || (automatic && revs(v, c.gear) > limitRPM)) c.gear = gearInfo(v).gear
  const time = c.shiftTime || 0
  c.shiftTime = Math.abs(time) <= dt + 1e-6 ? 0 : time - Math.sign(time) * dt
  if (!c.wrecked && !c.shiftTime) {
    let request = shift
    if (automatic) {
      // Hold the taller ratio between upshift and downshift thresholds.
      // Under braking select the next ratio a little sooner.
      const down = (0.89 + 0.05 * c.brake) * shiftRPM
      request = revs(v, c.gear) >= shiftRPM ? 1 : c.gear > 1 && revs(v, c.gear - 1) < down ? -1 : 0
    }
    if (request === 1 && c.gear < shiftSpeeds.length) {
      c.gear++
      c.shiftTime = upTime
    } else if (request === -1 && c.gear > 1 && revs(v, c.gear - 1) <= limitRPM - 250) {
      c.gear--
      c.shiftTime = -downTime
    }
  }
  const rpm = revs(v, c.gear)
  c.limiter = rpm >= limitRPM - (c.limiter ? 180 : 0)
  // First uses the launch clutch. In a taller gear below the power band,
  // lack of shaft speed and mechanical leverage reduce rear axle torque.
  const band = unit(rpm / 9000)
  const pull = c.gear === 1 ? 1 : 1 / c.gear + (1 - 1 / c.gear) * band ** 1.6
  const phase = c.shiftTime > 0 ? c.shiftTime / upTime : -c.shiftTime / downTime
  const torque = c.limiter ? 0 : pull * (1 - (c.shiftTime > 0 ? 0.46 : 0.27) * phase ** 4)
  const overrun = 0.44 + 0.56 * unit(rpm / shiftRPM)
  return { torque, overrun }
}
