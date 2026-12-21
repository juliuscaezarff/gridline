// Run against local Vite with L5 models in public/models/trackday or set
// RIGS to a folder containing temporary GLBs with the same node contract.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const base = process.env.URL || 'http://localhost:5173'
const out = process.env.OUT || 'test-results/trackday-scene'
// Software WebGL runners can split the captures into two shorter jobs.
const views = process.env.ROAD_VIEW ? [process.env.ROAD_VIEW] : ['cabin', 'chase']
assert.ok(views.every((view) => view === 'cabin' || view === 'chase'))
fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch({
  channel: process.env.CHANNEL || 'chrome',
  args: process.env.MESA
    ? [
        '--ignore-gpu-blocklist',
        '--use-gl=angle',
        '--use-angle=gl',
        '--disable-vulkan',
        '--ozone-platform=x11',
      ]
    : ['--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
})
try {
  const page = await browser.newPage({ viewport: { width: 1080, height: 620 }, hasTouch: true })
  page.setDefaultTimeout(45000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' || m.text().includes('GL_INVALID')) errors.push(m.text())
  })
  // Isolate the frame API from the game's UI, sockets and animation loop.
  await page.route('**/__scene', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<style>body{margin:0}canvas{width:100%;height:100%;display:block}</style><canvas></canvas>',
    }),
  )
  await page.route('**/src/trackday/renderer.js*', async (route) => {
    const response = await route.fetch()
    const body = (await response.text()).replace(
      'function resize(',
      `
      window.probe = { T, camera, renderer, assets, seats, resize, get bay(){return bay}, get track(){return track} }
      function resize(`,
    )
    await route.fulfill({ response, body })
  })
  const downloads = {}
  let release
  const held = new Promise((resolve) => {
    release = resolve
  })
  await page.route('**/models/trackday/*.glb', async (route) => {
    const file = path.basename(route.request().url())
    downloads[file] = (downloads[file] || 0) + 1
    if (file === 'venue.glb' && downloads[file] === 1) {
      return route.fulfill({ contentType: 'model/gltf-binary', body: 'invalid' })
    }
    if (file === 'i20.glb') await held
    if (process.env.RIGS) await route.fulfill({ path: path.join(process.env.RIGS, file) })
    else await route.continue()
  })
  await page.goto(base + '/__scene')
  await page.evaluate(async () => {
    const { createRenderer } = await import('/src/trackday/renderer.js')
    const { makeCar } = await import('/src/sim/sim.js')
    window.canvas = document.querySelector('canvas')
    window.api = createRenderer(canvas)
    window.show = (carId) => api.garage(Object.freeze({ carId, name: 'Touring' }), 1 / 60)
    window.state = Object.freeze({
      tick: 25,
      cars: Object.freeze(
        [
          ['two', 'i20', 'Bravo', -11, -1],
          ['one', 'i20', 'Touring', -19, 0],
          ['three', 'vitara', 'River', -8, 2.1],
          ['four', 'xcent', 'Delta', -9, -4],
          ['five', 'venue', 'Ocean', -14, 4],
        ].map(([id, carId, name, s, d], index) =>
          Object.freeze({
            ...makeCar(index),
            start: 'away',
            id,
            carId,
            name,
            s,
            d,
            hdg: 0,
            v: id === 'one' ? 15 : 0,
            steer: id === 'one' ? 0.19 : 0,
            brake: id === 'two' ? 1 : 0,
            headlights: id === 'one',
            dnf: false,
          }),
        ),
      ),
    })
    show('venue')
  })
  await page.waitForFunction(() => Number.isFinite(probe.assets.get('venue')?.retry))
  await page.evaluate(() => {
    show('venue')
    if (probe.seats.size) throw Error('Failed model attached')
    const clock = performance.now.bind(performance)
    performance.now = () => clock() + 31000
    show('i20')
    show('xcent')
  })
  const loaded = (...ids) =>
    page.waitForFunction((ids) => ids.every((id) => probe.assets.get(id)?.model), ids)
  await loaded('xcent')
  await page.waitForFunction(() => probe.bay.scene.environment)
  release()
  await loaded('i20')
  const capture = async (label, action) => {
    const { image, metrics } = await page.evaluate(
      ({ label, action }) => {
        const { T, camera, renderer, seats, assets } = probe
        if (action === 'cabin' || action === 'chase') api.render(state, 'one', action, 1 / 60)
        else show(action)
        const metrics = { ...renderer.info.render, width: canvas.width, height: canvas.height }
        if (!seats.has('one')) {
          const [rig] = seats.values()
          if (rig.source !== assets.get(action).model) throw Error('Stale model in ' + label)
          const box = assets
            .get(action)
            .bounds.clone()
            .applyMatrix4(
              new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
            )
          const size = box.getSize(new T.Vector3()).multiplyScalar(0.5)
          metrics.fit = [size.x, size.y]
          if (box.getCenter(new T.Vector3()).setZ(0).length() > 0.001) throw Error('Off-centre garage')
        }
        const gl = renderer.getContext()
        if (gl.getError()) throw Error('WebGL error in ' + label)
        return { image: canvas.toDataURL(), metrics }
      },
      { label, action },
    )
    assert.ok(metrics.triangles > 38000)
    if (metrics.fit && label !== 'rear') {
      assert.ok(Math.max(...metrics.fit) >= 0.65)
      assert.ok(Math.max(...metrics.fit) <= 0.9)
    }
    fs.writeFileSync(path.join(out, label + '.png'), Buffer.from(image.split(',')[1], 'base64'))
    console.log(label, metrics)
    return metrics
  }
  await capture('garage', 'xcent')
  await page.setViewportSize({ width: 390, height: 844 })
  await capture('phone', 'i20')
  await page.evaluate(() => {
    api.orbit(Math.PI + 0.48, 0.09)
    api.zoom(-0.17)
  })
  const rear = await capture('rear', 'i20')
  assert.ok(rear.fit[0] > 0.9)
  await page.setViewportSize({ width: 960, height: 540 })
  await page.evaluate(() => api.render(state, 'one', 'cabin', 1 / 60))
  await loaded('vitara', 'venue')
  await page.waitForFunction(
    () => probe.track.scene.environment && probe.track.scene.getObjectByName('Start light 5'),
  )
  await capture('cabin', 'cabin')
  const visible = await page.evaluate(() => {
    const { seats, camera, T } = probe
    const node = (id, name) => seats.get(id).root.getObjectByName(name)
    for (const { id } of state.cars) {
      const { root } = seats.get(id)
      const eye = node(id, 'CameraCabin')?.getWorldPosition(new T.Vector3())
      const ahead = new T.Vector3(0, 0, -1).applyQuaternion(root.quaternion)
      const ray = new T.Raycaster(eye, ahead, 0.035, 3)
      const opaque = []
      root.traverseVisible((part) => {
        if (part.isMesh && !part.material.transparent && !part.material.transmission) opaque.push(part)
      })
      if (ray.intersectObjects(opaque, false).length) throw Error('Cabin obstructed for ' + id)
      for (const marker of ['PlateFront', 'PlateRear']) {
        const direction = node(id, marker).getWorldDirection(new T.Vector3())
        const outward = direction.dot(ahead) * (marker === 'PlateFront' ? 1 : -1)
        if (outward < 0.9) throw Error('Inward plate on ' + id)
      }
      for (const name of [
        'CameraCabin',
        'CameraChase',
        'WheelFL',
        'WheelFR',
        'WheelRL',
        'WheelRR',
        'HeadlightL',
        'HeadlightR',
        'BrakeLightL',
        'BrakeLightR',
        'PlateFront',
        'PlateRear',
        'SteeringWheel',
      ]) {
        if (!node(id, name)) throw Error('Missing ' + id + ' ' + name)
      }
    }
    const at = (name) => node('one', name).getWorldPosition(new T.Vector3())
    const plate = (id, name) => node(id, name).children.at(-1).material.map
    const left = node('one', 'WheelFL'),
      right = node('one', 'WheelFR')
    const rack = (wheel) =>
      Math.atan(Math.tan(0.19) / (1 - (wheel.position.x * Math.tan(0.19)) / (-2 * wheel.position.z)))
    return {
      seats: seats.size,
      mounted: at('CameraCabin').distanceTo(camera.position) < 1e-5,
      steered:
        right.rotation.y < left.rotation.y &&
        [left, right].every((w) => Math.abs(w.rotation.y + rack(w)) < 1e-6) &&
        node('one', 'WheelRL').rotation.y === 0 &&
        Math.abs(node('one', 'SteeringWheel').rotation.z + 1.28 * Math.atan(0.19 * 8.3)) < 1e-6,
      rolling: node('one', 'WheelRR').rotation.x < 0 && node('two', 'WheelRR').rotation.x === 0,
      lit:
        node('one', 'HeadlightR').children.at(-1).material.visible &&
        !node('two', 'HeadlightR').children.at(-1).material.visible &&
        node('two', 'BrakeLightL').children.at(-1).material.opacity === 1,
      plates:
        plate('one', 'PlateFront') === plate('one', 'PlateRear') &&
        plate('one', 'PlateRear') !== plate('two', 'PlateRear'),
    }
  })
  assert.deepEqual(visible, {
    seats: 5,
    mounted: true,
    steered: true,
    rolling: true,
    lit: true,
    plates: true,
  })
  await capture('chase', 'chase')
  const behind = await page.evaluate(() => probe.camera.position.z - probe.seats.get('one').root.position.z)
  assert.ok(behind > 3)
  await roadChecks(page)
  await page.setViewportSize({ width: 844, height: 390 })
  await page.evaluate(() => {
    // Feed the same resolution controller a run of slow phone frames
    // without making software WebGL draw them all.
    for (let i = 0; i < 42; i++) probe.resize(0.04)
    window.state = {
      tick: 3100,
      cars: state.cars.map((car) => ({ ...car, s: car.s + 1324, v: 19, headlights: false, brake: 1 })),
    }
  })
  const bend = await capture('bend', 'chase')
  assert.ok(bend.width < 844 && bend.height < 390)
  const back = await page.evaluate(() => {
    const { seats, track, bay } = probe
    const guide = track.scene.getObjectByName('Racing line')
    let disposed = 0
    for (const resource of [guide.geometry, guide.material])
      resource.addEventListener('dispose', () => disposed++)
    show('venue')
    if (guide.visible || bay.scene.getObjectByName('Racing line')) throw Error('Guide in garage')
    const onlyDisplay = seats.size === 1
    api.render(state, 'one', 'cabin', 1 / 60)
    if (!guide.visible || track.scene.children.filter((c) => c.name === guide.name).length !== 1)
      throw Error('Restart lost or duplicated the line')
    api.dispose()
    api.dispose()
    return { onlyDisplay, remaining: seats.size, disposed }
  })
  assert.ok(back.onlyDisplay && !back.remaining)
  assert.equal(back.disposed, 2)
  assert.deepEqual(downloads, { 'i20.glb': 1, 'xcent.glb': 1, 'vitara.glb': 1, 'venue.glb': 2 })
  assert.deepEqual(errors, [])
  console.log(visible, behind, back, downloads)
} finally {
  await browser.close()
}

// Compare matched WebGL frames with the real racing line hidden and visible.
// Only count changed colours, excluding kerbs, lights and paint.
async function roadChecks(page) {
  await page.evaluate(async () => {
    const { race, play, DT } = await import('/src/race/race.js')
    const { locate, sample } = await import('/src/circuit/track.js')
    const { racingLine } = await import('/src/circuit/line.js')
    const { lineUse, assistPace, condition, engineSpeed, gearInfo } = await import('/src/sim/sim.js')
    const { createRacingLine } = await import('/src/scene/racing-line.js')
    const { strike } = await import('/src/sim/damage.js')
    const { snapshots } = await import('/src/trackday/motion.js')
    const { track, renderer, T } = probe
    const line = track.scene.getObjectByName('Racing line')
    const reference = new T.Scene()
    const preview = createRacingLine(reference, new T.PerspectiveCamera())
    const expected = reference.getObjectByName('Racing line')
    const d = (s) => racingLine(s) * lineUse
    const entry = (carId, id = 'one') => ({ id, carId, name: 'Touring' })
    const gl = renderer.getContext()
    const pixels = () => {
      const buf = new Uint8Array(canvas.width * canvas.height * 4)
      gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, buf)
      return buf
    }
    function pose(carId, s, v, difficulty = 'intermediate') {
      const state = race([entry(carId)], Infinity, { difficulty })
      const a = locate(s - 1, d(s - 1))
      const b = locate(s + 1, d(s + 1))
      const hdg = Math.atan2(b.x - a.x, a.z - b.z) - sample(s).angle
      Object.assign(state.cars[0], { s, d: d(s), hdg, v, ...gearInfo(v) })
      return state
    }
    window.guide = ({ carId, view, s, v, difficulty, damaged, autoBrake }) => {
      const state = pose(carId, s, v, difficulty)
      const [car] = state.cars
      if (damaged) {
        strike(car, 5, 1, 1)
        Object.assign(car, { impact: 0, wear: 0.6, heat: 0.7 })
      }
      car.autoBrake = autoBrake
      api.render(state, 'one', view, 0, { showLine: false })
      if (line.visible) throw Error('Ignored Off')
      const clean = pixels()
      const { calls, triangles } = renderer.info.render
      api.render(state, 'one', view, 0)
      const guided = pixels()
      if (difficulty === 'hard') {
        api.render(state, 'one', view, 0, { showLine: true })
        if (line.visible || clean.some((v, i) => guided[i] !== v)) throw Error('Hard drew a guide')
        return
      }
      if (
        !line.visible ||
        renderer.info.render.calls !== calls + 1 ||
        renderer.info.render.triangles !== triangles + 100
      )
        throw Error('Unexpected ribbon cost')
      preview(car, true, difficulty === 'beginner' ? assistPace * condition(car) : null)
      const { start, count } = expected.geometry.drawRange
      if (start !== line.geometry.drawRange.start || count !== line.geometry.drawRange.count)
        throw Error('Wrong road section')
      for (let i = start / 3; i <= (start + count) / 3; i++) {
        const demand = (mesh) => mesh.geometry.attributes.demand.getX(i)
        if (demand(line) !== demand(expected)) throw Error('Different GP braking demand at ' + i)
      }
      const result = { green: 0, amber: 0, red: 0 }
      for (let i = 0; i < clean.length; i += 4) {
        const r = guided[i],
          g = guided[i + 1],
          b = guided[i + 2]
        if (Math.max(Math.abs(r - clean[i]), Math.abs(g - clean[i + 1]), Math.abs(b - clean[i + 2])) < 32)
          continue
        if (g > r + 40 && g > b + 20) result.green++
        if (r > g + 12 && g > b + 45) result.amber++
        if (r > g + 70 && r > b + 65) result.red++
      }
      return { result, image: canvas.toDataURL() }
    }

    // One real GP tick generates either a barrier hit or a rear-end
    // collision. Keep the struck driver in the chosen view through service.
    window.contact = ({ carId, view, wall }) => {
      const state = race(wall ? [entry(carId)] : [entry(carId), entry(carId, 'two')], Infinity, {
        difficulty: 'intermediate',
      })
      const [car, other] = state.cars
      if (wall) Object.assign(car, { s: 0, v: 48, d: 11.9, hdg: 0.44 })
      else {
        Object.assign(car, { s: 3, v: 18, d: 0 })
        Object.assign(other, { s: -2, v: 50, d: 0 })
      }
      function draw() {
        for (const c of state.cars) c.rpm = engineSpeed(c)
        api.render(structuredClone(state), 'one', view, DT)
      }
      draw()
      const rig = probe.seats.get('one')
      const wheel = rig.root.getObjectByName(wall ? 'WheelFR' : 'WheelRR')
      const rest = wheel.position.clone()
      const sparks = track.scene.children.find(
        (c) => c.isLineSegments && c.material.blending === T.AdditiveBlending,
      )
      play(state, {})
      draw()
      const hit = canvas.toDataURL()
      if (view === 'cabin') {
        const eye = rig.root.getObjectByName('CameraCabin').getWorldPosition(new T.Vector3())
        const still = eye.distanceTo(probe.camera.position) < 1e-5
        if (still !== matchMedia('(prefers-reduced-motion: reduce)').matches)
          throw Error('Wrong camera shake')
      }
      if (
        !car.wrecked ||
        car.hits !== 1 ||
        line.visible ||
        !sparks?.visible ||
        wheel.position.distanceTo(rest) < 0.2
      )
        throw Error('Missing collision or suspension response')
      const damaged = wheel.position.clone()
      const count = sparks.geometry.drawRange.count
      draw()
      if (sparks.geometry.drawRange.count > count) throw Error('Repeat burst on held packet')
      play(state, { one: { reset: true } })
      draw()
      if (!car.repair || !wheel.position.equals(damaged) || line.visible) throw Error('Early repair')
      const repair = canvas.toDataURL()
      while (car.repair && state.tick < 120) play(state, {})
      draw()
      if (
        car.repair ||
        !car.ghost ||
        !line.visible ||
        !rest.equals(wheel.position) ||
        wheel.rotation.z ||
        wheel.scale.x !== 1 ||
        sparks.visible ||
        rig.model.rotation.z
      )
        throw Error('Damage persisted after service')
      return { hit, repair, restored: canvas.toDataURL(), count }
    }
    window.benchmark = async () => {
      const state = race(
        ['i20', 'vitara', 'venue', 'xcent'].map((id, i) => entry(id, String(i))),
        Infinity,
        { difficulty: 'intermediate' },
      )
      const motion = snapshots(DT)
      const packet = () => {
        for (const car of state.cars) car.rpm = engineSpeed(car)
        motion.push(structuredClone({ ...state, frame: state.tick }))
      }
      for (const [j, car] of state.cars.entries()) Object.assign(car, { s: 165 + j * 7, v: 69, gear: 5 })
      packet()
      const timed = []
      const debug = gl.getExtension('WEBGL_debug_renderer_info')
      let previous = 165
      for (let i = 0; i < 16; i++) {
        if (i % 3 === 0) {
          for (let j = 0; j < 3; j++) play(state, {})
          packet()
        }
        await new Promise(requestAnimationFrame)
        const start = performance.now()
        const pose = motion.sample(DT)
        api.render(pose, '0', 'chase', DT, { showLine: !!(i % 2) })
        const submit = performance.now() - start
        const delta = pose.cars[0].s - previous
        if (delta < 1 || delta > 1.2) throw Error('Stepped 20 Hz pose')
        previous = pose.cars[0].s
        const wheel = probe.seats.get('0').root.getObjectByName('WheelFL')
        if (i === 0 && Math.abs(wheel.rotation.x + (DT * pose.cars[0].v) / wheel.position.y) > 1e-5)
          throw Error('Wrong hub speed')
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
        if (i >= 4)
          timed.push({
            submit,
            total: performance.now() - start,
            calls: renderer.info.render.calls,
            triangles: renderer.info.render.triangles,
          })
      }
      return { adapter: debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL), timed }
    }
  })
  const write = (label, image) =>
    fs.writeFileSync(path.join(out, label + '.png'), Buffer.from(image.split(',')[1], 'base64'))
  for (const view of views) {
    const cases = [
      ['green', 198, 40],
      ['amber', 198, 63],
      ['red', 198, 74],
      ['seam', -14, 78],
      ['bend', 385, 20],
      ['worn', 198, 53, 'intermediate', true],
      ['assist', 198, 53, 'beginner', true],
      ['override', 412.64, 18.6, 'beginner', false, true],
      ['release', 412.64, 18.6, 'beginner'],
      ['hard', 198, 74, 'hard'],
    ]
    for (const carId of ['i20', 'vitara', 'xcent', 'venue']) {
      for (const [label, s, v, difficulty, damaged, autoBrake] of cases) {
        if (carId !== 'i20' && label !== 'red') continue
        const data = await page.evaluate((p) => guide(p), {
          carId,
          view,
          s,
          v,
          difficulty,
          damaged,
          autoBrake,
        })
        if (difficulty === 'hard') continue
        const name = [carId, view, label].join('-')
        write(name, data.image)
        console.log(name, data.result)
        assert.ok(Math.max(...Object.values(data.result)) > 50, name)
        const color = { seam: 'green', override: 'red', release: 'green' }[label] ?? label
        if (color in data.result) assert.ok(data.result[color] > 50, name)
      }
      const wall = (carId === 'i20' || carId === 'vitara') === (view === 'cabin')
      await page.emulateMedia({ reducedMotion: carId === 'vitara' ? 'reduce' : 'no-preference' })
      const images = await page.evaluate((p) => contact(p), { carId, view, wall })
      console.log(carId, view, wall ? 'wall' : 'car', images.count / 2, 'sparks')
      for (const phase of ['hit', 'repair', 'restored']) write([carId, view, phase].join('-'), images[phase])
    }
  }
  if (!views.includes('chase')) return
  const { adapter, timed } = await page.evaluate(() => benchmark())
  console.log(adapter)
  for (const enabled of [false, true]) {
    const rows = timed.filter((_, i) => !!(i % 2) === enabled)
    const median = (key) => {
      const values = rows.map((r) => r[key]).sort((a, b) => a - b)
      return (values[2] + values[3]) / 2
    }
    console.log({
      enabled,
      calls: median('calls'),
      triangles: median('triangles'),
      submitMs: median('submit'),
      readbackMs: median('total'),
    })
  }
}
