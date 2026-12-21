import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { LENGTH, TURNS, locate, sample, wrap } from '../../src/circuit/track.js'
import { racingLine } from '../../src/circuit/line.js'
import { DT } from '../../src/race/race.js'
import { assistedInput, assistPace, condition, lineUse, makeCar, plannedSpeed } from '../../src/sim/sim.js'
import { conditionFactor, lineDemand, pitRoute } from '../../src/sim/guidance.js'
import { createRacingLine } from '../../src/scene/racing-line.js'
import { FLOOR } from '../../src/sim/damage.js'

function fixture() {
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera()
  const update = createRacingLine(scene, camera)
  const mesh = scene.getObjectByName('Racing line')
  const car = { ...makeCar(0), start: 'away', s: 216, v: 65 }
  return { camera, mesh, update, car }
}

test('both edges follow the planned path, road width and grade through every bend', () => {
  const { mesh } = fixture()
  const { position, uv } = mesh.geometry.attributes
  const inside = new Set()
  let previous
  for (let i = 0; i < position.count; i += 2) {
    const s = uv.getY(i)
    const p = sample(s)
    const path = racingLine(s) * lineUse
    const turn = TURNS.find((t) => t.s < s && s < t.end)
    if (turn && path * turn.dir > 0.5) inside.add(turn.n)
    for (const j of [i, i + 1]) {
      const x = position.getX(j) - p.x
      const z = position.getZ(j) - p.z
      const d = x * Math.cos(p.angle) + z * Math.sin(p.angle)
      assert.ok(Math.abs(d - path - uv.getX(j) * 0.84) < 0.001)
      assert.ok(Math.abs(d) < p.width - 0.5)
      const h = position.getY(j) - p.y
      assert.ok(h > 0.02 && h < 0.04)
    }
    const centre = locate(s, path)
    if (previous) {
      const distance = Math.hypot(centre.x - previous.x, centre.z - previous.z)
      assert.ok(distance > 0.6 && distance < 3, 'continuous strip at ' + s)
    }
    previous = centre
  }
  assert.equal(inside.size, 15)
})

test('the same asphalt changes from acceleration to lift to braking with speed and grip', () => {
  const { car } = fixture()
  const s = 225
  assert.equal(lineDemand(s, 34, 1), 0)
  assert.ok(Math.abs(lineDemand(s, 58, 1) - 1) < 0.3)
  assert.equal(lineDemand(s, 72, 1), 2)
  const fresh = conditionFactor(car)
  car.wear = 0.84
  car.heat = 0.75
  car.damage[0] = 0.7
  car.damage[FLOOR] = 0.4
  const worn = conditionFactor(car)
  assert.ok(lineDemand(s, 51, worn) > lineDemand(s, 51, fresh) + 0.9)
  assert.equal(lineDemand(4400, 100, worn), 0, 'a long straight has no corner speed limit')
  for (const turn of TURNS) {
    const approach = turn.s - 25
    assert.equal(lineDemand(approach, 10, fresh), 0)
    // Some long sweepers (particularly T13) tighten after turn-in.
    const ahead = Array.from({ length: 9 }, (_, i) => lineDemand(approach + i * 10, 90, fresh))
    assert.ok(Math.max(...ahead) > 1.8, 'braking markers approaching turn ' + turn.n)
  }
})

test('braking moves up the straight, clears with deceleration and returns for the linked left', () => {
  const demand = (s, v) => lineDemand(s, v, 1)
  assert.equal(demand(180, 65), 0)
  assert.equal(demand(180, 84), 2)
  assert.equal(demand(320, 45), 2)
  assert.equal(demand(320, 20), 0)
  assert.ok(demand(385, 20) > 0.5)
  assert.equal(demand(420, 21), 0)
  assert.equal(demand(478, 21), 2)
  assert.equal(demand(515, 20), 0)
  assert.equal(demand(4710, 85), 2)
  assert.equal(demand(4930, 29), 0)
  for (const s of [-400, -5, -Number.EPSILON, 0, 180, 2278, 4858]) {
    assert.ok(Math.abs(demand(s, 78) - demand(s + LENGTH, 78)) < 1e-6)
    assert.ok(Math.abs(plannedSpeed(s) - plannedSpeed(s + LENGTH)) < 1e-6)
  }
})

test('one bounded draw wraps the seam, reuses buffers and only reads local state', () => {
  const { camera, mesh, update, car } = fixture()
  assert.ok(camera.layers.test(mesh.layers))
  assert.ok(!new T.PerspectiveCamera().layers.test(mesh.layers))
  assert.ok(mesh.material.depthTest && !mesh.material.depthWrite)
  const { geometry } = mesh
  const { position, uv, demand } = geometry.attributes
  for (const s of [-5, -0.001, 0, 0.001, 225, 4880, LENGTH * 5 - 15]) {
    const pose = Object.freeze({ ...car, s, damage: Object.freeze(car.damage) })
    update(pose, true)
    assert.ok(mesh.visible)
    const { start, count } = geometry.drawRange
    const a = start / 3
    const b = a + count / 3
    assert.ok(start + count <= geometry.index.count)
    assert.ok(wrap(s) - uv.getY(a) >= -0.001 && wrap(s) - uv.getY(a) < 2.01)
    assert.ok(uv.getY(b) - wrap(s) >= 96 && uv.getY(b) - wrap(s) <= 101)
    assert.deepEqual(demand.updateRanges, [{ start: a, count: b - a + 2 }])
    for (let j = a; j <= b; j += 2) {
      const expected = lineDemand(uv.getY(j), car.v, 1)
      assert.ok(Math.abs(demand.getX(j) - expected) < 0.001)
      assert.equal(demand.getX(j), demand.getX(j + 1))
    }
    assert.equal(mesh.geometry.attributes.position, position)
    assert.equal(mesh.geometry.attributes.demand, demand)
  }
})

test('Beginner road markers preview the actual clear-lane pedals at speed and on worn tyres', () => {
  const { mesh, update, car } = fixture()
  const { geometry } = mesh
  const { uv, demand } = geometry.attributes
  for (const wear of [0, 0.8]) {
    const damage = car.damage.slice()
    if (wear) damage[FLOOR] = 0.35
    const pose = Object.freeze({ ...car, s: 160, v: 60, wear, damage })
    update(pose, true, assistPace * condition(pose))
    const start = geometry.drawRange.start / 3
    const cues = new Set()
    for (let i = start; i < start + geometry.drawRange.count / 3; i += 2) {
      // The assist looks ahead one step. Compare at that same road station.
      const c = { ...pose, s: uv.getY(i) - pose.v * DT }
      const out = assistedInput(c, { gas: 1 }, DT, { phase: 'practice', cars: [c] })
      const cue = demand.getX(i)
      assert.ok(Math.abs(cue - (1 - out.gas + out.brake)) < 0.001, 'marker at ' + uv.getY(i))
      cues.add(Math.round(cue))
    }
    assert.deepEqual([...cues], [0, 1, 2])
  }
})

test('an explicit assist pace and live braking override reach the interpolated road markers', () => {
  const { mesh, update, car } = fixture()
  const { geometry } = mesh
  const { uv, demand } = geometry.attributes
  // The shader interpolates these equal left/right pairs along the strip.
  function at(ahead) {
    const s = mesh.material.uniforms.station.value + ahead
    let i = geometry.drawRange.start / 3
    while (uv.getY(i + 2) < s) i += 2
    const t = (s - uv.getY(i)) / (uv.getY(i + 2) - uv.getY(i))
    return demand.getX(i) * (1 - t) + demand.getX(i + 2) * t
  }

  // First braking point for an assisted, balanced car on a clear road.
  Object.assign(car, { s: 195.21, v: 230.71 / 3.6, autoBrake: true })
  update(car, true)
  assert.ok(at(4) < 1, 'a stale brake flag alone cannot enable assistance')
  update(car, true, 0.85)
  assert.equal(at(4), 2)

  // Even an otherwise green section of track stays red during braking.
  for (const s of [340.16, 412.64, -12.3]) {
    Object.assign(car, { s, v: (s === 340.16 ? 65.21 : 67.02) / 3.6, autoBrake: true })
    update(car, true, 0.85)
    for (let d = 4; d <= 16; d += 0.25) assert.ok(at(d) >= 1.85, 'fully red through ' + d)
    const preview = at(30)
    car.autoBrake = false
    update(car, true, 0.85)
    assert.equal(at(30), preview, 'braking preserves the preview beyond the taper')
    if (s === 340.16) assert.ok(at(8) > 0.5 && at(8) < 1.12, 'lift on release')
    else assert.ok(at(8) < 0.12, 'green on exit')
  }
  car.pitEntry = true
  update(car, true, 0.85)
  assert.ok(!mesh.visible)
})

test('the local guide yields to grid, pits, recovery, finish, menus and the display setting', () => {
  const { mesh, update, car } = fixture()
  for (const [pose, route] of [
    [{ s: -510, d: 9 }, 'entry'],
    [{ inPits: true, s: -70, d: 18.7 }, 'lane'],
    [{ inPits: true, pitService: 2, s: 36, d: 25.5 }, 'lane'],
    [{ s: LENGTH + 175, d: 14 }, 'merge'],
    [{ start: 'grid' }, null],
    [{ start: 'clutch' }, null],
    [{ repair: 1 }, null],
    [{ finish: 110 }, null],
    [{ wrecked: true }, null],
  ]) {
    update(car, true)
    assert.ok(mesh.visible)
    const c = { ...car, ...pose }
    assert.equal(pitRoute(c), route)
    update(c, true)
    assert.ok(!mesh.visible)
  }
  update(car, false)
  assert.ok(!mesh.visible)
  update(null, true)
  assert.ok(!mesh.visible)
  update({ ...car, s: 198, d: 8.8 }, true)
  assert.ok(mesh.visible)
})
