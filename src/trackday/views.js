import * as T from 'three'
import { defaultCircuit } from '../circuits/registry.js'

const { clamp, radToDeg } = T.MathUtils
const offset = new T.Vector3()
const target = new T.Vector3()

// Orbit within the workshop's clear radius. Fit the projected bounds rather
// than pulling the eye through a wall when the phone turns upright.
export function garageView(camera) {
  let yaw = -0.85,
    pitch = 0.19,
    distance = 1
  function position(bounds) {
    bounds.getCenter(target)
    camera.position.setFromSphericalCoords(6.3, Math.PI / 2 - pitch, Math.PI - yaw).add(target)
    camera.lookAt(target)
    camera.updateMatrixWorld()
    const { min, max } = bounds
    let x0 = Infinity,
      x1 = -Infinity,
      y0 = Infinity,
      y1 = -Infinity
    for (const x of [min.x, max.x])
      for (const y of [min.y, max.y])
        for (const z of [min.z, max.z]) {
          offset.set(x, y, z).applyMatrix4(camera.matrixWorldInverse)
          const u = -offset.x / offset.z,
            v = -offset.y / offset.z
          x0 = Math.min(x0, u)
          x1 = Math.max(x1, u)
          y0 = Math.min(y0, v)
          y1 = Math.max(y1, v)
        }
    const field = distance * Math.max((x1 - x0) / (camera.aspect * 0.88), (y1 - y0) / 0.68)
    camera.near = 0.1
    camera.fov = radToDeg(2 * Math.atan(field / 2))
    camera.setViewOffset(
      camera.aspect,
      1,
      (x0 + x1) / (2 * field),
      -(y0 + y1) / (2 * field),
      camera.aspect,
      1,
    )
  }
  return {
    position,
    orbit(dx, dy) {
      yaw += dx
      pitch = clamp(pitch + dy, 0.018, 1.48)
    },
    zoom(delta) {
      distance = clamp(distance * Math.exp(delta), 0.44, 1.55)
    },
  }
}

export function driverView(camera) {
  const follow = new T.Quaternion()
  let previous,
    lastS,
    lastHits,
    age = 0,
    lean = 0
  return function drive(rig, car, view, dt, reducedMotion = false, circuit = defaultCircuit) {
    const { sample } = circuit.track
    const { root, model, cabin, chase } = rig
    const cut = previous !== root.id || Math.abs(car.s - lastS) > 14 || !dt
    previous = root.id
    lastS = car.s
    // Keep shaking at display rate between packets, but let a held
    // snapshot decay to rest even if the driver pauses mid-impact.
    age = cut || lastHits !== car.hits ? 0 : age + dt
    lastHits = car.hits
    const hit = car.repair ? 0 : Math.min(car.impact || 0, Math.max(0, 1 - age * 2.45))
    camera.clearViewOffset()
    const narrow = Math.max(0, 1.35 - camera.aspect)
    if (view === 'chase') {
      // Damp rotation around the current car, avoiding speed-dependent lag
      // along the straight. Never smooth through the car on a camera cut.
      if (cut) follow.copy(root.quaternion)
      else follow.slerp(root.quaternion, 1 - Math.exp(-10 * dt))
      offset.copy(chase).applyQuaternion(follow)
      camera.position.copy(root.position).add(offset)
      // Account for bends and narrowing run-off behind the rear bumper.
      const back = sample(car.s - chase.z)
      const normalX = Math.cos(back.angle),
        normalZ = Math.sin(back.angle)
      const d = (camera.position.x - back.x) * normalX + (camera.position.z - back.z) * normalZ
      const correction = clamp(d, 1 - back.left, back.right - 1) - d
      camera.position.x += correction * normalX
      camera.position.z += correction * normalZ
      camera.position.y = Math.max(camera.position.y, back.y + 2.2)
      target.set(0, 1.08, -3.2).applyQuaternion(root.quaternion).add(root.position)
      camera.lookAt(target)
      camera.near = 0.12
      camera.fov = 56 + narrow * 31
    } else {
      follow.copy(root.quaternion)
      const gaze = reducedMotion ? 0 : car.steer * 0.1
      lean += (gaze - lean) * (cut ? 1 : 1 - Math.exp(-7 * dt))
      camera.position.copy(cabin)
      camera.quaternion.copy(root.quaternion)
      if (model) {
        camera.position.applyQuaternion(model.quaternion).add(model.position)
        camera.quaternion.multiply(model.quaternion)
      }
      camera.position.applyQuaternion(root.quaternion).add(root.position)
      camera.rotateY(-lean)
      camera.rotateX(-0.075)
      camera.near = 0.034
      camera.fov = 72 + narrow * 24
    }
    if (hit && !reducedMotion) {
      const kick = hit * Math.cos(age * 49)
      camera.position.y += kick * (view === 'chase' ? 0.095 : 0.036)
      camera.rotateX(-kick * car.hitEnd * 0.026)
      camera.rotateZ(kick * car.hitSide * 0.031)
    }
    camera.updateProjectionMatrix()
    return hit
  }
}
