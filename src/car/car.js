import * as THREE from 'three'
import { ARM, TYRE, flat, undamaged } from '../sim/damage.js'
import { wheelGeometry, wheelMaterial } from './car-tyres.js'
import { instruments, shiftLights } from './instruments.js'
import { fabricMaterial, helmetMaterial, sleeveGeometry, switchLegends } from './car-driver.js'
import { texture, livery } from './car-livery.js'
import { impactFinish } from './car-impact.js'
import { build } from './car-chassis.js'
import { paintFinish } from './team-paint.js'
import { fitBodywork } from './car-shape.js'
import { TAU } from './car-geometry.js'
import { defaultCircuit } from '../circuits/registry.js'
import { loadSteeringWheel, disposeSteeringWheel } from './steering-wheel.js'

// Each team's skins are formed from the same undamaged geometry. The four
// contact patches, steering column and driver position stay aligned.
const mat = (opts) => new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, ...opts })
const chassis = new Map()
let underMap

function contactTexture() {
  return texture(512, (c) => {
    function shadow(x, z, w, l, opacity) {
      c.save()
      c.translate(1024 + x * 700, 1024 + z * 320)
      c.scale(w * 700, l * 320)
      const grad = c.createRadialGradient(0, 0, 0.08, 0, 0, 1)
      grad.addColorStop(0, 'rgba(0,0,0,' + opacity + ')')
      grad.addColorStop(0.6, 'rgba(0,0,0,' + opacity * 0.6 + ')')
      grad.addColorStop(1, 'rgba(0,0,0,0)')
      c.fillStyle = grad
      c.fillRect(-1, -1, 2, 2)
      c.restore()
    }
    shadow(0, 0.5, 1.29, 2.45, 0.84)
    shadow(0, -1.39, 0.57, 1.5, 0.7)
    shadow(0, -2.46, 1.27, 0.51, 0.8)
    shadow(0, 2, 0.87, 0.87, 0.7)
    for (const x of [-0.82, 0.82])
      for (const z of [-1.78, 1.82]) {
        shadow(x, z, 0.52, 0.56, 0.72)
        shadow(x, z, 0.29, 0.26, 0.96)
      }
  })
}

export function createCar(color, number, detail = true, circuit = defaultCircuit) {
  if (!chassis.has(detail)) chassis.set(detail, { ...build(detail), wheels: wheelGeometry(detail) })
  const geo = chassis.get(detail)
  const car = new THREE.Group()
  car.name = 'Formula ' + number
  underMap ??= contactTexture()
  const mats = {
    paint: new THREE.MeshPhysicalMaterial({
      map: livery(color, number, detail),
      side: THREE.DoubleSide,
      ...paintFinish(color, detail),
      alphaTest: detail ? 0.34 : 0,
      vertexColors: true,
      envMapIntensity: 1.04,
    }),
    carbon: mat({ vertexColors: true, metalness: 0.34, roughness: 0.325, envMapIntensity: 0.75 }),
    wheels: wheelMaterial(detail, color),
    light: new THREE.MeshBasicMaterial({ color: 0x5d0805, vertexColors: true }),
  }
  if (detail) {
    mats.metal = mat({ vertexColors: true, metalness: 0.73, roughness: 0.245 })
    mats.pillar = mat({ vertexColors: true, metalness: 0.36, roughness: 0.32, envMapIntensity: 0.78 })
    mats.driver = helmetMaterial(mats.paint.map)
    mats.steering = mat({ map: switchLegends(color), vertexColors: true, metalness: 0.12, roughness: 0.59 })
    mats.visor = new THREE.MeshPhysicalMaterial({
      side: THREE.DoubleSide,
      vertexColors: true,
      metalness: 0.79,
      roughness: 0.11,
      iridescence: 0.76,
      iridescenceIOR: 1.72,
      envMapIntensity: 1.5,
    })
    // A fine carbon twill is visible from the onboard camera. Derivative
    // filtering removes the weave at a distance to avoid crawling moire.
    for (const material of [mats.carbon, mats.steering, mats.pillar]) {
      material.onBeforeCompile = (shader) => {
        shader.vertexShader =
          'varying vec3 partPoint;\n' +
          shader.vertexShader.replace(
            '#include <begin_vertex>',
            '#include <begin_vertex>\n partPoint = position;',
          )
        shader.fragmentShader =
          'varying vec3 partPoint;\n' +
          shader.fragmentShader.replace(
            '#include <roughnessmap_fragment>',
            `
          #include <roughnessmap_fragment>
          vec2 cell=vec2(partPoint.x+partPoint.z+partPoint.y,partPoint.z-partPoint.x+partPoint.y*1.2)*274.;
          float detailBand=1.-smoothstep(.23,.88,length(fwidth(cell)));
          float fibre=sin(cell.x*3.14159)*sin(3.14159*cell.y+1.56*floor(cell.x*0.5));
          diffuseColor.rgb *= 1.+fibre*.43*detailBand;
          roughnessFactor+=fibre*.092*detailBand;
          // Matte cooling ducts and vent cavities under the inlet lip.
          float inset=1.-smoothstep(.002,.011,max(max(diffuseColor.r,diffuseColor.g),diffuseColor.b));
          roughnessFactor=mix(roughnessFactor,.77,inset);
        `,
          )
      }
    }
  }
  car.userData.environment = (map) => {
    if (mats.paint.envMap === map) return
    for (const material of Object.values(mats)) if (material.isMeshStandardMaterial) material.envMap = map
  }
  if (detail) mats.fabric = fabricMaterial(color)
  const meshes = {},
    groups = {}
  const sprung = new THREE.Group()
  sprung.name = 'Suspended chassis'
  car.add(sprung)
  const hubs = [
    [-0.833, -1.78],
    [0.833, -1.78],
    [-0.804, 1.82],
    [0.804, 1.82],
  ]
  for (const [name, g] of Object.entries(geo)) {
    const [part, key] = name.includes(':') ? name.split(':') : ['', name]
    const m = key === 'wheels' ? new THREE.InstancedMesh(g, mats[key], 4) : new THREE.Mesh(g, mats[key])
    if (part) {
      if (!groups[part]) {
        const group = new THREE.Group()
        group.name = part
        if (part === 'rear') group.position.set(0, 0.26, 2.08)
        else if (part.startsWith('arm')) group.position.set(0, 0.33, hubs[+part[3]][1])
        else if (part.startsWith('knuckle')) group.position.set(hubs[+part[7]][0], 0.36, hubs[+part[7]][1])
        else if (part.startsWith('tether')) group.visible = false
        else group.position.set(0, 0.152, -2.53)
        groups[part] = group
        if (part.startsWith('knuckle')) car.add(group)
        else sprung.add(group)
      }
      const group = groups[part]
      m.position.copy(group.position).negate()
      group.add(m)
    } else if (key === 'wheels') car.add(m)
    else sprung.add(m)
    m.name = name
    m.castShadow = true
    m.receiveShadow = true
    meshes[name] = m
  }
  // Hold only the active shape for this car. Changing the number within a
  // team reuses every panel. Switching teams always starts with the mould.
  function shape(next) {
    for (const [name, base] of Object.entries(geo)) {
      const mesh = meshes[name]
      if (mesh.geometry !== base) mesh.geometry.dispose()
      mesh.geometry = next ? fitBodywork(base, name, next) : base
    }
  }
  shape(color)
  const aeroParts = [groups.left, groups.right, groups.rear]
  car.userData.parts = aeroParts
  const wheelRig = new THREE.Group()
  // Rotate in the tilted steering column's plane, including the grips,
  // gauntlets and display. A simple Z rotation leans the dash at full lock.
  const column = new THREE.Vector3(0, Math.sin(0.12), Math.cos(0.12))
  let dash,
    lamps,
    dashMap,
    dashboardTime = 0,
    lastService = 0,
    arms,
    importedWheel,
    wheelLoading = false,
    disposed = false
  const shoulder = new THREE.Vector3(),
    wrist = new THREE.Vector3(),
    up = new THREE.Vector3(0, 1, 0)
  if (detail) {
    arms = new THREE.InstancedMesh(sleeveGeometry(), mats.fabric, 2)
    arms.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    arms.name = 'sleeves'
    sprung.add(arms)
    wheelRig.position.set(0, 0.614, -0.267)
    sprung.add(wheelRig)
    wheelRig.add(meshes.steering, meshes.fabric)
    meshes.steering.position.set(0, -0.622, 0.27)
    meshes.fabric.position.copy(meshes.steering.position)
    const screen = document.createElement('canvas')
    screen.width = 512
    screen.height = 288
    dashMap = new THREE.CanvasTexture(screen)
    dashMap.colorSpace = THREE.SRGBColorSpace
    dashMap.generateMipmaps = false
    dashMap.minFilter = THREE.LinearFilter
    dashMap.anisotropy = 4
    dash = new THREE.Mesh(
      new THREE.PlaneGeometry(0.15, 0.086),
      new THREE.MeshBasicMaterial({ map: dashMap, toneMapped: false }),
    )
    dash.name = 'Steering display'
    dash.rotation.x = -0.245
    dash.position.set(0, 0.016, 0.026)
    dash.visible = false
    lamps = shiftLights()
    dash.add(lamps)
    wheelRig.add(dash)
  }
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2048 / 700, 6.4),
    new THREE.MeshBasicMaterial({
      map: underMap,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  )
  shadow.rotation.x = -Math.PI / 2
  shadow.position.y = 0.016
  shadow.name = 'contact'
  car.add(shadow)
  const scuffs = detail ? impactFinish(mats.paint, shadow) : null
  const wheels = meshes.wheels
  wheels.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  const pivot = new THREE.Object3D()
  const theta = [0, 0, 0, 0],
    pristine = undamaged()
  let t = 0
  car.userData.update = (state, dt, stop) => {
    wheels.visible = !stop?.hideWheels
    const {
      v: speed,
      steer,
      brake,
      damage: d = pristine,
      ax = 0,
      ay = 0,
      kerb = 0,
      impact = 0,
      hitSide = 0,
    } = state
    scuffs?.(d)
    t += dt
    const bounce = Math.sin((state.s || 0) * 6.2) * kerb
    const compression = (i) => (d[ARM + i] >= 1 ? 0.105 : d[TYRE + i] >= flat ? 0.067 : d[TYRE + i] * 0.026)
    const left = compression(0) + compression(2),
      right = compression(1) + compression(3)
    const dive = compression(0) + compression(1) - compression(2) - compression(3)
    sprung.position.y =
      -Math.min(0.035, (left + right) * 0.22) - Math.min(0.012, speed * speed * 0.000002) + bounce * 0.013
    sprung.rotation.set(
      Math.max(-0.017, 0.00044 * ax - dive * 0.103),
      0,
      0.00086 * ay + (left - right) * 0.28 + bounce * 0.013 + hitSide * impact * 0.022,
    )
    for (let i = 0; i < 3; i++) {
      const part = aeroParts[i]
      part.visible = d[i] < 1
      const flap = d[i] * (1 + 0.003 * speed * Math.sin(t * 58))
      if (i === 2) part.rotation.set(-flap * 0.37, flap * 0.14, flap * 0.16)
      else {
        const sign = i === 0 ? -1 : 1
        part.rotation.set(0.15 * flap, -sign * 0.16 * flap, -sign * 0.112 * flap)
      }
    }
    if (detail) {
      // The imported rim is wider and taller than the original. Limit only
      // its visual rotation so the rim and hands stay inside the cockpit;
      // steering physics and the front wheels still use the full input.
      const angle =
        -(importedWheel ? 0.78 : 1.28) * Math.atan(steer * 8.3) +
        (speed > 2 ? Math.sin(63 * t) * (left + right) * 0.44 + bounce * 0.03 : 0)
      wheelRig.quaternion.setFromAxisAngle(column, angle)
      for (const s of [-1, 1]) {
        wrist
          .set(s * 0.15, -0.031, 0.107)
          .applyQuaternion(wheelRig.quaternion)
          .add(wheelRig.position)
        shoulder.set(s * 0.186, 0.465 + 0.32 * (wrist.y - 0.574), -0.042)
        pivot.position.lerpVectors(shoulder, wrist, 0.5)
        pivot.scale.set(1, wrist.distanceTo(shoulder), 1)
        pivot.quaternion.setFromUnitVectors(up, wrist.sub(shoulder).normalize())
        pivot.updateMatrix()
        arms.setMatrixAt(s < 0 ? 0 : 1, pivot.matrix)
      }
      arms.instanceMatrix.needsUpdate = true
      pivot.scale.set(1, 1, 1)
    }
    if (dash?.visible && state.damage) {
      lamps.userData.read(state)
      if ((dashboardTime -= dt) <= 0 || state.pitService !== lastService) {
        lastService = state.pitService
        dashboardTime = 1 / 30
        instruments(dashMap.image, state, circuit)
        dashMap.needsUpdate = true
      }
    }
    if (detail) {
      const rubber = mats.wheels.userData.state
      rubber.heat.value = state.brakeHeat || 0
      if (state.tyreWear) rubber.wear.value.fromArray(state.tyreWear)
      else rubber.wear.value.setScalar(0)
    }
    const steeringTangent = Math.tan(steer)
    for (let i = 0; i < 4; i++) {
      const [x, z] = hubs[i],
        side = Math.sign(x),
        front = i < 2
      const failure = d[ARM + i],
        snapped = failure >= 1,
        puncture = d[TYRE + i] >= flat
      if (detail) mats.wheels.userData.state.failure.value.setComponent(i, puncture ? d[TYRE + i] : 0)
      const slip = state.wheelSlip?.[i] || 0
      const rotationRate = snapped ? 0.1 : Math.max(0, 1 + slip * (slip < 0 ? 1.055 : 0.8))
      theta[i] = (theta[i] - (dt * speed * rotationRate) / (0.36 - compression(i))) % TAU
      if (detail) {
        const rubber = mats.wheels.userData.state
        rubber.motion.value.setComponent(i, Math.min(1, (speed * rotationRate) / 39))
        if (state.repair || !state.tyreWear || !state.tyreWear[i]) rubber.burn.value.setComponent(i, 0)
        if (slip < -0.81 && speed > 3) {
          rubber.mark.value.setComponent(i, (theta[i] * side) / TAU - 0.25)
          const amount = rubber.burn.value.getComponent(i) + speed * dt * 0.109
          rubber.burn.value.setComponent(i, Math.min(1, amount))
        }
      }
      const chatter = puncture ? Math.sin(theta[i] * 2) * 0.01 : 0
      const ride = snapped ? -0.067 : -compression(i) + chatter
      const upright = groups['arm' + i]
      upright.visible = !snapped
      if (detail) groups['tether' + i].visible = snapped
      upright.rotation.set(0, -side * failure * 0.09, (side * (ride - sprung.position.y)) / 0.83)
      const rack = front ? Math.atan(steeringTangent / (1 - (x * steeringTangent) / 3.6)) : 0
      const camber = snapped ? 1.02 : 0.038 - failure * 0.44 + (0.012 * ay) / 25
      pivot.position.set(
        x + side * (snapped ? 0.072 : 0.04 * failure),
        0.36 + ride,
        z + (snapped ? 0.46 : 0.12 * failure),
      )
      if (detail && front) {
        const knuckle = groups['knuckle' + i]
        knuckle.visible = !snapped
        knuckle.position.copy(pivot.position)
        knuckle.rotation.set(0, -rack - side * failure * 0.18, side * camber, 'YZX')
      }
      pivot.position.x += side * 0.6 * (stop?.wheels || 0)
      pivot.scale.set((front ? 1 : 1.185) * (puncture ? 1.115 : 1), 1, 1)
      pivot.rotation.set(
        theta[i] * side,
        (side === 1 ? 0 : Math.PI) - rack - side * (snapped ? 0.8 : failure * 0.18),
        camber,
        'YZX',
      )
      pivot.updateMatrix()
      // Distant cars use a cheaper vertical compression for punctures.
      // Spin is applied before fixed camber, so the tyre never wobbles.
      const scale = snapped ? 0.96 : detail ? 1 : (0.36 + ride) / 0.36
      for (const k of [1, 5, 9]) pivot.matrix.elements[k] *= scale
      wheels.setMatrixAt(i, pivot.matrix)
    }
    wheels.instanceMatrix.needsUpdate = true
    mats.light.color.setRGB(0.146 + brake * 2.2, 0.003 + 0.021 * brake, 0.002 + 0.003 * brake)
  }
  car.userData.setLivery = (nextColor, nextNumber) => {
    if (nextColor !== color) {
      shape(nextColor)
      Object.assign(mats.paint, paintFinish(nextColor, detail))
      if (detail) {
        mats.steering.map.dispose()
        mats.steering.map = switchLegends(nextColor)
      }
      color = nextColor
    }
    mats.wheels.userData.setLivery(nextColor)
    if (detail) {
      mats.fabric.color.set(nextColor)
    }
    const old = mats.paint.map
    mats.paint.map = livery(nextColor, nextNumber, detail)
    if (detail) mats.driver.map = mats.paint.map
    old.dispose()
    car.name = 'Formula ' + nextNumber
  }
  car.userData.setCockpit = (enabled, pillar = 0) => {
    if (detail) {
      if (enabled && !importedWheel && !wheelLoading && !disposed) {
        wheelLoading = true
        loadSteeringWheel()
          .then((wheel) => {
            if (disposed) return disposeSteeringWheel(wheel)
            importedWheel = wheel
            wheelRig.add(wheel)
            // The larger rim needs more space above the cockpit edge and
            // closer to the driver than the original procedural wheel.
            wheelRig.position.set(0, 0.625, -0.3)
            meshes.steering.visible = false
            dash.position.set(0, 0.047, 0.065)
            dash.scale.set(0.8, 0.8, 1)
            lamps.scale.x = 0.7
            lamps.position.y = 0.02
          })
          .catch((error) => console.warn('Steering wheel unavailable; using original model.', error))
      }
      meshes.driver.visible = meshes.visor.visible = !enabled
      meshes.pillar.visible = !enabled || pillar >= 0
      const soft = enabled && pillar === 0
      mats.pillar.transparent = soft
      mats.pillar.side = soft ? THREE.FrontSide : THREE.DoubleSide
      mats.pillar.depthWrite = !soft
      mats.pillar.opacity = soft ? 0.28 : 1
      mats.pillar.needsUpdate = true
      dash.visible = enabled
      dashboardTime = 0
    }
  }
  car.userData.cancelModelLoads = () => {
    disposed = true
  }
  car.userData.dispose = () => {
    disposed = true
    if (importedWheel) disposeSteeringWheel(importedWheel)
    shape(null)
    arms?.geometry.dispose()
    arms?.dispose()
    lamps?.userData.release()
    dash?.geometry.dispose()
    dash?.material.dispose()
    dashMap?.dispose()
    mats.paint.map.dispose()
    mats.steering?.map.dispose()
    for (const m of Object.values(mats)) m.dispose()
    shadow.material.dispose()
    shadow.geometry.dispose()
    wheels.dispose()
  }
  car.userData.update({ v: 0, steer: 0, brake: 0 }, 0)
  return car
}
