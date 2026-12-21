import * as T from 'three'
import { SunLight } from 'three/addons/lights/SunLight.js'
import { defaultCircuit } from '../circuits/registry.js'

// The sun's two shadow cascades follow the view. Their overlap softens the
// transition from tyre-scale shadows to buildings up the road.
export const daylightDirection = new T.Vector3(0.62, 0.87, -0.48).normalize()
export function daylight(renderer, scene, skyShell, mobile, circuit = defaultCircuit) {
  const { locate, wrap, LENGTH } = circuit.track
  const positions = circuit.reflections
  const targets = []
  const sun = new SunLight(0xffedd6, 4.16)
  sun.position.copy(daylightDirection)
  sun.castShadow = true
  sun.shadow.mapSize.setScalar(mobile ? 1024 : 2048)
  sun.shadow.camera.far = 139
  sun.shadow.normalBias = 0.022
  sun.shadow.bias = -0.000135
  sun.shadow.radius = 1.66
  const hemi = new T.HemisphereLight(0xdbecff, 0xb8a895, 1.21)
  scene.add(sun, hemi)

  // Capture the physical circuit itself before the cars are added. The
  // clear coat should reflect the buildings, gantries, railings and trees
  // around it. Reuse the environment maps instead of rendering six new
  // cameras each frame. Standard materials prefilter these on first use.
  function capture(s) {
    const target = new T.WebGLCubeRenderTarget(mobile ? 64 : 128, {
      type: renderer.extensions.has('EXT_color_buffer_float') ? T.HalfFloatType : T.UnsignedByteType,
    })
    targets.push(target)
    const probe = new T.CubeCamera(0.18, 1260, target)
    const p = locate(s, 0, 1.1)
    probe.position.set(p.x, p.y, p.z)
    skyShell.position.copy(probe.position)
    probe.update(renderer, scene)
    return target.texture
  }
  renderer.shadowMap.enabled = false
  const paddock = capture(positions.paddock)
  const back = mobile ? paddock : capture(positions.back)
  const park = capture(positions.park)
  const stadium = mobile ? park : capture(positions.stadium)
  renderer.shadowMap.enabled = true
  scene.traverse((object) => {
    if (object.material) object.material.needsUpdate = true
  })
  function update(car, menu) {
    const s = menu ? LENGTH - 100 : wrap(car.s)
    sun.shadow.camera.far = menu ? 67 : 171
    if (s > positions.paddockStart || s < positions.paddockEnd) return paddock
    if (s > positions.backStart) return back
    return s > positions.stadiumStart && s < positions.stadiumEnd ? stadium : park
  }
  update.dispose = () => targets.forEach((target) => target.dispose())
  return update
}
