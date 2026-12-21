import * as T from 'three'
import { defaultCircuit } from '../circuits/registry.js'
import { gearInfo, engineSpeed, revLightOn } from '../sim/transmission.js'
import { flat, TYRE, ARM } from '../sim/damage.js'

// Raised lenses sit above the LCD on the steering wheel. The outer two
// pairs warn about slip at each axle on their corresponding side.
const lampOff = new T.Color('#26313b')
const green = new T.Color().setRGB(0.022, 1.27, 0.22)
const red = new T.Color().setRGB(1.63, 0.014, 0.01)
const blue = new T.Color().setRGB(0.06, 0.32, 2.2)
const amber = new T.Color().setRGB(1.86, 0.56, 0.015)
const warning = new T.Color().setRGB(1.56, 0.053, 0.013)
export function shiftLights() {
  const lens = document.createElement('canvas')
  lens.width = lens.height = 128
  const ctx = lens.getContext('2d')
  const halo = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  halo.addColorStop(0, '#ffffff')
  halo.addColorStop(0.37, '#fafcff')
  halo.addColorStop(0.49, '#c7cbd0')
  halo.addColorStop(0.54, '#a1a2a7')
  halo.addColorStop(0.56, '#ffffff5c')
  halo.addColorStop(1, '#ffffff00')
  ctx.fillStyle = halo
  ctx.fillRect(0, 0, 128, 128)
  const map = new T.CanvasTexture(lens)
  map.colorSpace = T.SRGBColorSpace
  const material = new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false })
  const mesh = new T.InstancedMesh(new T.PlaneGeometry(0.0115, 0.0115), material, 19)
  const transform = new T.Matrix4()
  for (let i = 0; i < 19; i++) {
    const x = i < 15 ? (i - 7) * 0.0098 : (i < 17 ? -1 : 1) * (0.083 + (i % 2 === 0 ? 0.011 : 0))
    mesh.setMatrixAt(i, transform.makeTranslation(x, 0.05, 0.002))
    mesh.setColorAt(i, lampOff)
  }
  mesh.instanceColor.setUsage(T.DynamicDrawUsage)
  mesh.name = 'Shift and slip lights'
  mesh.userData.read = (car) => {
    const rpm = engineSpeed(car)
    for (let i = 0; i < 15; i++) {
      const colour = i < 5 ? green : i < 10 ? red : blue
      const pitLight =
        car.pitService || car.pitWaiting ? red : car.pitServed ? green : car.limiting ? blue : amber
      mesh.setColorAt(i, car.inPits ? (i % 3 ? pitLight : lampOff) : revLightOn(rpm, i) ? colour : lampOff)
    }
    for (let i = 0; i < 4; i++) {
      const slip = Math.abs(car.wheelSlip?.[i] || 0)
      const failure = car.damage[TYRE + i] >= flat || car.damage[ARM + i] > 0.1
      mesh.setColorAt(
        15 + (i % 2) * 2 + Math.floor(i / 2),
        failure ? warning : slip > 0.55 ? red : slip > 0.16 ? amber : lampOff,
      )
    }
    mesh.instanceColor.needsUpdate = true
  }
  mesh.userData.release = () => {
    mesh.dispose()
    mesh.geometry.dispose()
    material.dispose()
    map.dispose()
  }
  return mesh
}

// The dash and HUD use the same telemetry, including pre-start revs.
export function instruments(screen, car, circuit = defaultCircuit) {
  const { boxDistance, HAND_BACK, pitStation } = circuit.pitlane
  const ctx = screen.getContext('2d')
  const rpm = engineSpeed(car)
  const gear = car.start === 'grid' ? 'N' : car.gear || gearInfo(car.v).gear
  const speed = Math.round(car.v * 3.6)
  const flatTyre = car.damage.slice(TYRE, TYRE + 4).some((v) => v >= flat)
  const warning = car.wrecked
    ? 'STOP'
    : flatTyre
      ? 'FLAT'
      : car.lockup > 0.5
        ? 'LOCK'
        : car.spin > 0.38
          ? 'SLIP'
          : car.limiter
            ? 'LIMIT'
            : null
  const mode =
    (car.inPits && !car.wrecked
      ? car.pitService
        ? 'HOLD'
        : car.pitWaiting
          ? 'WAIT'
          : 'AUTO PIT'
      : warning) || (car.start === 'clutch' ? 'CLUTCH' : car.manual ? 'MAN' : 'AUTO')
  const text = (value, x, y, size, colour = '#f3f9ff', align = 'center', limit = 512) => {
    ctx.font = 'bold ' + size + 'px "Barlow Condensed",Arial,sans-serif'
    ctx.fillStyle = colour
    ctx.textAlign = align
    ctx.fillText(value, x, y, limit)
  }
  const bar = (x, y, w, h, color) => {
    ctx.fillStyle = color
    ctx.fillRect(x, y, w, h)
  }
  const cyan = '#91cbdf',
    frame = '#395060',
    gold = '#ffda54'
  bar(0, 0, 512, 288, '#060d13')
  bar(5, 4, 502, 280, frame)
  bar(7, 6, 137, 276, '#09131d')
  bar(147, 6, 162, 276, '#11202b')
  bar(312, 6, 193, 276, '#09131d')
  bar(7, 83, 137, 2, frame)
  bar(7, 180, 137, 2, frame)
  bar(312, 124, 194, 2, frame)
  bar(312, 199, 194, 2, frame)
  text('LAP', 16, 58, 32, cyan, 'left')
  text(car.lap || 1, 129, 66, 65, '#6affb0', 'right')
  if (car.inPits) {
    const gap = boxDistance(car)
    const exit = car.pitServed
    text(car.pitService ? 'STOP' : exit ? 'EXIT' : 'BOX', 76, 117, 29, cyan)
    text(
      car.pitService
        ? car.pitService.toFixed(2)
        : Math.round(Math.max(0, exit ? HAND_BACK - pitStation(car.s) : gap)) + 'm',
      76,
      166,
      53,
      gold,
      'center',
      130,
    )
  } else {
    text('BB', 76, 117, 29, cyan)
    text(car.bias.toFixed(1), 76, 166, 54, gold)
  }
  text('TYRE', 76, 218, 28, cyan)
  text(
    flatTyre ? 'FLAT' : Math.round(100 * (1 - car.wear)) + '%',
    76,
    266,
    47,
    flatTyre ? '#ff392e' : '#86ffbd',
  )
  if (rpm >= 12500) bar(147, 6, 162, 218, '#be1721')
  text(gear, 228, 196, 232)
  bar(147, 224, 162, 58, warning || car.pitService ? '#c12417' : car.inPits ? '#12517a' : '#153c48')
  text(mode, 228, 267, 42, warning ? 'white' : gold, 'center', 152)
  text(speed, 408, 82, 100)
  text('KM/H', 408, 116, 29, cyan)
  text(rpm, 321, 180, 47, '#eff7ff', 'left', 118)
  text('RPM', 495, 177, 25, cyan, 'right')
  for (let i = 0; i < 2; i++) {
    const y = 211 + 36 * i,
      val = i ? car.brake : car.throttle
    text(i ? 'B' : 'T', 335, y + 23, 29, i ? '#ff614d' : '#41efa1')
    bar(353, y, 137, 23, '#203441')
    bar(353, y, 137 * val, 23, i ? '#ff3925' : '#20f795')
    for (let j = 1; j < 10; j++) bar(353 + 13.7 * j, y, 1.75, 23, '#071523')
  }
}
