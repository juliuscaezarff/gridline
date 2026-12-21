import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { LENGTH, locate, sample } from '../../src/circuit/track.js'
import { place } from '../../src/trackday/vehicle.js'
import { driverView, garageView } from '../../src/trackday/views.js'

const V = T.Vector3

test('Garage keeps the whole car centred throughout an orbit and after resize', () => {
  const box = new T.Box3(new V(-1, 0, -2.18), new V(1, 1.74, 2.1))
  const camera = new T.PerspectiveCamera()
  const view = garageView(camera)
  for (const aspect of [390 / 844, 1, 16 / 9, 844 / 390]) {
    camera.aspect = aspect
    for (let i = 0; i < 36; i++) {
      view.orbit(Math.PI / 18, i % 2 ? -0.6 : 0.6)
      const frame = () => {
        view.position(box)
        assert.ok(camera.position.y > 0)
        const clip = new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
        const bounds = box.clone().applyMatrix4(clip)
        assert.ok(bounds.getCenter(new V()).setZ(0).length() < 1e-6)
        return bounds.getSize(new V()).multiplyScalar(0.5)
      }
      const { x, y } = frame()
      assert.ok(x <= 0.881 && y <= 0.681 && Math.max(x, y) > 0.67)
      view.zoom(0.12)
      assert.ok(frame().x < x)
      view.zoom(-0.12)
    }
  }
})

test('Station, right offset, heading and slope carry the right-hand eye across laps', () => {
  const rig = { root: new T.Group(), cabin: new V(0.38, 1.21, 0.06), chase: new V(0, 2.76, 6.6) }
  const camera = new T.PerspectiveCamera()
  const drive = driverView(camera)
  for (const s of [-26, 390, 2830, 3150, LENGTH + 390]) {
    const car = Object.freeze({ s, d: 1.75, hdg: 0.15, steer: 0.6 })
    const p = locate(s, car.d)
    place(rig.root, car)
    drive(rig, car, 'cabin', 1 / 60)
    assert.ok(rig.root.position.distanceTo(new V(p.x, p.y + 0.006, p.z)) < 1e-8)
    const forward = new V(0, 0, -1).applyQuaternion(rig.root.quaternion)
    const yaw = p.angle + car.hdg
    const vertical = (sample(s + 1.5).y - sample(s - 1.5).y) / 3
    assert.ok(forward.distanceTo(new V(Math.sin(yaw), vertical, -Math.cos(yaw)).normalize()) < 1e-8)
    assert.ok(camera.position.distanceTo(rig.root.localToWorld(rig.cabin.clone())) < 1e-8)
    assert.ok(camera.getWorldDirection(new V()).dot(forward) > 0.99)
  }
})

test('Chase follows a reset immediately, damps a turn, and clears both fences', () => {
  const rig = { root: new T.Group(), cabin: new V(0.38, 1.21, 0.06), chase: new V(0, 2.76, 6.6) }
  const camera = new T.PerspectiveCamera()
  const drive = driverView(camera)
  function chase(s, d, hdg) {
    const car = { s, d, hdg, steer: 0 }
    place(rig.root, car)
    drive(rig, car, 'chase', 1 / 60)
    assert.ok(camera.position.y > sample(s - 6.6).y + 2)
    assert.ok(camera.position.distanceTo(rig.root.position) > 3)
    const aim = new V(0, 1.08, -3.2).applyQuaternion(rig.root.quaternion).add(rig.root.position)
    camera.updateMatrixWorld()
    assert.ok(aim.project(camera).setZ(0).length() < 1e-6)
  }
  chase(0, 0, 0)
  chase(1, 0, 0.4)
  assert.ok(camera.position.x < 0 && camera.position.x > -Math.sin(0.4) * 6.6)
  chase(3086, 0, 0)
  assert.ok(camera.position.distanceTo(rig.root.localToWorld(rig.chase.clone())) < 1e-6)
  for (const sign of [-1, 1]) {
    chase(sign * 50, sign * 11.8, -sign * 0.45)
    const back = sample(sign * 50 - 6.6)
    assert.ok(camera.position.x > back.x - back.left + 0.9 && camera.position.x < back.x + back.right - 0.9)
  }
})

test('both views kick on contact, settle on held packets and respect reduced motion', () => {
  const rig = { root: new T.Group(), cabin: new V(0.38, 1.21, 0.06), chase: new V(0, 2.76, 6.6) }
  const car = { s: 14, d: 0, hdg: 0, steer: 0, hits: 0, impact: 0 }
  place(rig.root, car)
  for (const view of ['cabin', 'chase']) {
    const camera = new T.PerspectiveCamera()
    const drive = driverView(camera)
    drive(rig, car, view, 1 / 60)
    const rest = camera.position.clone()
    const orientation = camera.quaternion.clone()
    const hit = { ...car, impact: 1, hits: 1, hitEnd: 1, hitSide: 1 }
    assert.equal(drive(rig, hit, view, 1 / 60), 1)
    assert.ok(camera.position.distanceTo(rest) > 0.03)
    assert.ok(camera.quaternion.angleTo(orientation) > 0.025)
    assert.ok(drive(rig, hit, view, 1 / 60, true) > 0.9)
    assert.ok(camera.position.distanceTo(rest) < 1e-6)
    assert.ok(camera.quaternion.angleTo(orientation) < 1e-6)
    for (let i = 0; i < 30; i++) drive(rig, { ...hit }, view, 1 / 60)
    assert.ok(camera.position.distanceTo(rest) < 1e-6)
    assert.equal(drive(rig, { ...hit, hits: 2 }, view, 1 / 60), 1)
    assert.equal(drive(rig, { ...hit, repair: 1 }, view, 1 / 60), 0)
    assert.ok(camera.position.distanceTo(rest) < 1e-6)
  }
})
