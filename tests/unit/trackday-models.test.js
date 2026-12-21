import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Box3, Raycaster, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { cars } from '../../src/trackday/roster.js'

const X = new Vector3(1, 0, 0)
const Y = new Vector3(0, 1, 0)
const Z = new Vector3(0, 0, 1)
const front = Z.clone().negate()
const bounds = (object) => new Box3().setFromObject(object, true)
const close = (a, b) => assert.ok(Math.abs(a - b) < 0.0001, `${a} should be near ${b}`)
const inRange = (x, lo, hi) => assert.ok(x >= lo && x <= hi, `${x} outside [${lo}, ${hi}]`)

for (const car of cars) {
  test(`Track Day ${car.id} fits the road rig after GLTFLoader conversion`, async () => {
    const bytes = await readFile(new URL('../../public' + car.model, import.meta.url))
    const { scene, parser } = await new GLTFLoader().parseAsync(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
      '',
    )
    scene.updateMatrixWorld(true)
    const names = parser.json.nodes.map(({ name }) => name)
    assert.equal(new Set(names).size, names.length)
    const part = (name, z = Z) => {
      const obj = scene.getObjectByName(name)
      assert.ok(obj, name)
      close(obj.matrixWorld.determinant(), 1)
      for (const [local, world] of [
        [X, z === front ? X.clone().negate() : X],
        [Y, Y],
        [Z, z],
      ]) {
        close(local.clone().applyMatrix4(obj.matrixWorld).sub(obj.position).distanceTo(world), 0)
      }
      return obj
    }
    const ray = (origin, dir) => new Raycaster(origin, dir.clone().normalize()).intersectObject(scene)
    const size = bounds(scene).getSize(new Vector3())
    inRange(size.x, 1.85, 2.2) // includes mirrors
    inRange(size.y, 1.46, 1.8)
    inRange(size.z, 3.9, 4.5)

    const fl = part('WheelFL')
    for (const [side, sign] of [
      ['L', -1],
      ['R', 1],
    ]) {
      for (const [axle, end] of [
        ['F', -1],
        ['R', 1],
      ]) {
        const hub = part('Wheel' + axle + side)
        const { x, y, z } = hub.position
        close(x * sign, -fl.position.x)
        close(z * end, -fl.position.z)
        inRange(x * sign, 0.68, 0.81)
        inRange(z * end, 1.2, 1.32)
        inRange(y, 0.29, 0.36)
        const tire = bounds(hub)
        close(tire.min.y, 0)
        close(tire.max.y, 2 * y)
        close(tire.min.z, z - y)
        close(tire.max.z, z + y)
        close(tire.getCenter(new Vector3()).x, x)
        // Rolling the tyre around X must still leave it on the road.
        hub.rotation.x = Math.PI / 2
        close(bounds(hub).min.y, 0)
        hub.rotation.x = 0
        hub.updateMatrixWorld(true)
      }
    }

    const eye = part('CameraCabin').position
    const chase = part('CameraChase').position
    const wheel = part('SteeringWheel')
    inRange(eye.x, 0.36, 0.48)
    inRange(eye.y, 1.15, 1.43)
    inRange(chase.y, 2, 4)
    inRange(chase.z, 5, 8)
    close(wheel.position.x, eye.x)
    inRange(eye.y - wheel.position.y, 0.25, 0.4)
    inRange(eye.z - wheel.position.z, 0.4, 0.65)
    inRange(bounds(wheel).getSize(new Vector3()).x, 0.34, 0.41)
    for (const x of [-0.23, 0, 0.23]) {
      for (const y of [-0.11, 0, 0.08])
        assert.equal(ray(eye, new Vector3(x, y, -1)).length, 0, 'clear windscreen')
    }
    assert.ok(ray(chase, new Vector3(0, 0.9, 0).sub(chase)).length, 'chase sees the car')
    for (const [suffix, normal, light] of [
      ['Front', front, 'Headlight'],
      ['Rear', Z, 'BrakeLight'],
    ]) {
      const plate = part('Plate' + suffix, normal)
      close(plate.position.x, 0)
      for (const x of [-0.249, 0, 0.249])
        for (const y of [-0.054, 0.054]) {
          const p = plate.position.clone().add(new Vector3(x, y, 0))
          assert.equal(ray(p, normal).length, 0)
          inRange(ray(p, normal.clone().negate())[0]?.distance, 0.001, 0.015)
        }
      for (const [side, sign] of [
        ['L', -1],
        ['R', 1],
      ]) {
        const p = part(light + side, normal).position
        inRange(p.x * sign, 0.52, 0.76)
        inRange(p.z * normal.z, 1.7, 2.2)
        assert.equal(ray(p, normal).length, 0)
        inRange(ray(p, normal.clone().negate())[0]?.distance, 0.001, 0.052)
      }
    }
    // No external textures, decoders or per-car copies of the rear wheel meshes.
    assert.equal(parser.json.images, undefined)
    assert.equal(parser.json.extensionsRequired, undefined)
    assert.equal(parser.json.buffers.length, 1)
    assert.equal(parser.json.buffers[0].uri, undefined)
    for (const side of ['L', 'R']) {
      const geometry = (axle) => part('Wheel' + axle + side).getObjectByProperty('isMesh', true).geometry
      assert.equal(geometry('F'), geometry('R'))
    }
    let calls = 0,
      triangles = 0,
      paint
    scene.traverse((mesh) => {
      if (!mesh.isMesh) return
      calls++
      triangles += mesh.geometry.index.count / 3
      if (mesh.material.name === 'Paint') paint = '#' + mesh.material.color.getHexString()
    })
    assert.equal(paint, car.color)
    assert.ok(bytes.length < 1024 * 1024 && calls <= 16 && triangles < 36000)
  })
}
