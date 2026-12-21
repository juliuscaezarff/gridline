// Local development server. Use the real app first, then the same cockpit
// at fixed stations. Only the intercepted test page exposes Three.js objects.
import { returningDriver } from '../support/returning-driver.mjs'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { frameStats, replay } from '../support/frame-timing.mjs'

const base = process.env.URL || 'http://localhost:5173'
const out = process.env.OUT || 'test-results/racing-line'
const allLevels = process.env.FULL === '1'
const browser = await chromium.launch({
  channel: process.env.CHANNEL || 'chrome',
  args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-renderer-backgrounding'],
})
const errors = []
const shot = (page, name) => page.screenshot({ path: out + '/' + name + '.png' })

// Count actual submissions to the main camera from the first frame of the
// session. A hidden menu, grid, pit overlay or stale last frame cannot pass.
async function driving(page, level, phase, saved = true, manual = false) {
  await page.waitForFunction(() => window.lastView?.car?.start === 'away')
  const view = await page.evaluate(() => {
    const { car, showLine } = window.lastView
    return {
      active:
        !car.finish && !car.wrecked && !car.repair && !car.inPits && !document.querySelector('#overlay > *'),
      visible: window.line.visible,
      draws: window.guideDraws,
      showLine,
      assisted: window.lastView.assistPace != null,
      aligned: Math.abs(window.line.material.uniforms.station.value - window.track.wrap(car.s)) < 0.01,
      saved: localStorage.getItem('rgp1-racing-line'),
      manual: car.manual,
      gearbox: document.querySelector('#gearbox').textContent,
      minimal: document.querySelector('#hud').classList.contains('minimal'),
      lap: car.lap,
    }
  })
  const expected = level !== 'hard' && saved
  console.log(level, phase, view.gearbox, 'guide draws', view.draws)
  assert.ok(view.active && !view.minimal)
  assert.equal(view.gearbox, manual ? 'MAN' : 'AUTO')
  assert.equal(view.manual, manual)
  assert.equal(view.assisted, level === 'beginner')
  assert.equal(view.saved, saved ? '1' : '0')
  assert.equal(view.showLine, expected)
  assert.equal(view.visible, expected)
  assert.equal(view.draws > 0, expected)
  if (expected) assert.ok(view.aligned)
  if (phase === 'rolling') assert.equal(view.lap, 0)
  if (phase === 'timed') assert.equal(view.lap, 1)
}

async function sessions(page, phone) {
  const select = async (a) => {
    const button = page.locator('[data-a="' + a + '"]').first()
    return phone ? button.tap() : button.press('Enter')
  }
  async function check(active, pit = false) {
    await page.waitForFunction((visible) => window.line?.visible === visible, active)
    assert.equal(await page.locator('#routecue').isVisible(), pit)
    if (!pit && (await page.locator('#hud').count()))
      assert.equal(await page.locator('#routecue').textContent(), '')
    if (active) {
      assert.ok(
        await page.evaluate(() => {
          const { car } = window.lastView
          const { station } = window.line.material.uniforms
          return Math.abs(station.value - window.track.wrap(car.s)) < 0.01
        }),
      )
    }
  }
  async function launch(level, saved = true, manual = false) {
    await page.locator('.lamps').waitFor()
    await page.keyboard.down('Shift')
    await page.keyboard.down('w')
    await check(false)
    await page.getByLabel('5 red lights').waitFor()
    await page.locator('#signal b').waitFor()
    await page.keyboard.up('Shift')
    await page.waitForFunction(() => Number(document.querySelector('#speed')?.textContent) > 30)
    await page.keyboard.up('w')
    await driving(page, level, 'launch', saved, manual)
    await check(level !== 'hard' && saved)
    assert.equal(await page.locator('.penalty,#board .highlight strong').count(), 0)
  }
  async function exit() {
    await select('pause')
    await select('exit')
    await page.locator('.home').waitFor()
    await page.waitForFunction(() => !window.lastView.car)
    await check(false)
  }

  async function hardSettings(saved, manual = false) {
    await select('pause')
    await select('cockpit')
    const toggle = page.getByRole('button', { name: 'Racing line', exact: true })
    assert.ok(await toggle.isDisabled())
    assert.equal(await toggle.getAttribute('aria-pressed'), 'false')
    assert.match(await toggle.innerText(), /Unavailable on Hard\s+Off/i)
    await toggle.scrollIntoViewIfNeeded()
    if (saved) await shot(page, phone ? 'phone-hard-settings' : 'hard-settings')
    // Exercise the delegated action guard as well as native disabled input.
    await toggle.dispatchEvent('click')
    assert.equal(await page.evaluate(() => localStorage.getItem('rgp1-racing-line')), saved ? '1' : '0')
    await select('hud')
    assert.match(await toggle.innerText(), /Unavailable on Hard/i)
    await select('hud')
    if (phone && saved) {
      const fit = async (selector) => {
        for (const [width, height] of [
          [320, 568],
          [740, 360],
        ]) {
          await page.setViewportSize({ width, height })
          await page.evaluate(() => document.fonts.ready)
          const panel = page.locator(selector)
          await panel.waitFor()
          assert.ok(
            await panel.evaluate(
              (el) => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth,
            ),
            selector + ' at ' + width,
          )
        }
      }
      await fit('.cockpit-panel:not(.controls-panel)')
      await select('pause-menu')
      await select('controls')
      await fit('.controls-panel')
      await select('input-next')
      await select('steering-next')
      await page.locator('.controls-panel').getByText('Quick', { exact: true }).waitFor()
      await select('steering-prev')
      await select('input-prev')
      await page.setViewportSize({ width: 844, height: 390 })
      await page
        .locator('.controls-panel')
        .getByText(/Auto · /)
        .waitFor()
    }
    if (!phone) {
      await page.locator('[data-a="performance"]').focus()
      await page.keyboard.press('Tab')
      assert.equal(await page.evaluate(() => document.activeElement.dataset.a), 'resume')
    }
    await select('resume')
    await driving(page, 'hard', 'resumed', saved, manual)
  }

  await check(false)
  await select('garage')
  await select('inspect')
  await page.locator('.inspect-view').waitFor()
  await check(false)
  await select('back')
  await select('back')
  await select('single')
  await select('practice')
  await check(true)
  await page.keyboard.press('h')
  await check(false)
  await page.keyboard.press('h')
  await check(true)
  await select('pause')
  await select('cockpit')
  await check(false)
  await select('racing-line')
  await select('resume')
  await check(false)
  await shot(page, phone ? 'phone-off' : 'desktop-off')
  await exit()
  await select('garage')
  await select('transmission-manual')
  await select('save')
  await select('single')
  await select('difficulty-hard')
  await select('practice')
  await driving(page, 'hard', 'practice', false, true)
  await hardSettings(false, true)
  if (phone) {
    await page.locator('[data-key="upshift"]').tap()
    await page.locator('#gear').filter({ hasText: /^2$/ }).waitFor()
    await page.waitForFunction(() => !window.lastView.car.shiftTime)
    await page.locator('[data-key="downshift"]').tap()
    await page.locator('#gear').filter({ hasText: /^1$/ }).waitFor()
  } else {
    await page.keyboard.down('w')
    await page.waitForFunction(() => window.lastView.car.limiter)
    assert.equal(await page.locator('#gear').textContent(), '1')
    assert.doesNotMatch(await page.locator('#grip').textContent(), /shift up/i)
    await page.keyboard.press('e')
    await page.locator('#gear').filter({ hasText: /^2$/ }).waitFor()
    await page.keyboard.up('w')
    await driving(page, 'hard', 'moving', false, true)
  }
  await exit()
  if (!phone && allLevels) await weekend('hard', false, true)
  await select('single')
  await select('difficulty-beginner')
  await select('practice')
  await driving(page, 'beginner', 'restored', false, true)
  await select('pause')
  await select('cockpit')
  await select('racing-line')
  await select('resume')
  await check(true)
  await exit()
  await select('garage')
  await select('transmission-auto')
  await select('save')
  await select('single')
  await select('difficulty-hard')
  await select('practice')
  await driving(page, 'hard', 'practice')
  await hardSettings(true)
  assert.ok(await page.locator('#paddles').isHidden())
  await page.keyboard.press('e')
  assert.equal(await page.locator('#gear').textContent(), '1')
  await page.keyboard.down('w')
  await page.locator('#gear').filter({ hasText: /^3$/ }).waitFor()
  await page.keyboard.up('w')
  await page.keyboard.down('s')
  await page.locator('#gear').filter({ hasText: /^1$/ }).waitFor()
  await page.keyboard.up('s')
  await driving(page, 'hard', 'moving')
  await exit()
  await select('single')
  await select('difficulty-hard')
  await select('pit-drill')
  await page
    .locator('#routecue')
    .filter({ hasText: /65 m.*80 km\/h/ })
    .waitFor()
  assert.doesNotMatch(await page.locator('#hud').textContent(), /under 30|steer|brake to|pit limiter/i)
  await check(false, true)
  await exit()
  await select('single')
  await page.locator('[data-a="difficulty-intermediate"][aria-pressed="true"]').waitFor()
  await select('practice')
  await driving(page, 'intermediate', 'restored')
  assert.equal(await page.evaluate(() => localStorage.getItem('rgp1-manual')), '0')
  await exit()
  await select('single')
  await select('pit-drill')
  await page.locator('#routecue').filter({ hasText: /65 m/ }).waitFor()
  await page.keyboard.press('h')
  await page.locator('#board').waitFor({ state: 'hidden' })
  await check(false, true)
  await shot(page, phone ? 'phone-pit-minimal' : 'desktop-pit-minimal')
  await page.keyboard.press('h')
  await exit()
  if (phone) return

  const levels = ['beginner', 'intermediate', 'hard']
  for (const difficulty of levels) await weekend(difficulty)
  async function weekend(difficulty, saved = true, manual = false) {
    async function setup() {
      await select('single')
      await select('difficulty-' + difficulty)
    }
    await setup()
    if (allLevels && saved) {
      await select('practice')
      await driving(page, difficulty, 'practice')
      await check(difficulty !== 'hard')
      await exit()
      await setup()
    }
    await select('qualifying-one')
    await select('go')
    await page
      .locator('#signal')
      .filter({ hasText: /Take over at GO/ })
      .waitFor()
    await driving(page, difficulty, 'rolling', saved, manual)
    await check(difficulty !== 'hard' && saved)
    assert.equal(await page.locator('#dots circle').count(), 1)
    if (difficulty === 'intermediate') await shot(page, 'qualifying')
    await page
      .locator('#board')
      .filter({ hasText: /Flying lap/ })
      .waitFor()
    await driving(page, difficulty, 'timed', saved, manual)
    if (difficulty === 'hard' && saved) await shot(page, 'hard-flying-lap')
    await exit()
    if (allLevels || difficulty === 'hard') {
      await setup()
      await select('qualifying-off')
      await select('go')
      await launch(difficulty, saved, manual)
      if (saved) await shot(page, allLevels ? 'solo-' + difficulty : 'solo-race')
      await exit()
    }
  }

  for (const difficulty of allLevels ? levels : ['beginner', 'hard']) await online(difficulty)
  if (allLevels) await online('hard', false)
  async function online(difficulty, saved = true) {
    const solo = difficulty === 'hard' ? 'beginner' : 'hard'
    await select('single')
    await select('difficulty-' + solo)
    if (!saved) {
      await select('practice')
      await driving(page, solo, 'before room')
      await select('pause')
      await select('cockpit')
      await select('racing-line')
      await select('resume')
      await check(false)
      await exit()
      await select('single')
    }
    await select('back')
    await select('multi')
    await select('create')
    const code = await page.locator('.invite b').textContent()
    const guestManual = difficulty === 'hard'
    const guest = await open(false, solo, saved, guestManual)
    try {
      await guest.locator('[data-a="multi"]').click()
      await guest.locator('#code').fill(code)
      await guest.locator('[data-a="join"]').click()
      await page.locator('.roster div:nth-child(2)').waitFor()
      await select('difficulty-' + difficulty)
      await page.locator(`[data-a="difficulty-${difficulty}"][aria-pressed="true"]`).waitFor()
      await select('fill')
      await page.getByText('AI field · Off').waitFor()
      await guest
        .locator('.difficulty b')
        .filter({ hasText: new RegExp(difficulty, 'i') })
        .waitFor()
      await select('start')
      // First leave the peer on the grid. Only a moving driver's path can draw.
      await launch(difficulty, saved)
      assert.equal(await page.locator('#dots circle').count(), 2)
      assert.ok(
        await page.evaluate(
          (expected) => {
            const { car, cars } = window.lastView
            return (
              cars.find((c) => c !== car).s < car.s &&
              window.testWorld.scene.scene.children.filter((m) => m.name === 'Racing line' && m.visible)
                .length === expected
            )
          },
          difficulty === 'hard' ? 0 : 1,
        ),
      )
      await shot(page, allLevels ? 'online-' + difficulty : 'online-race')
      await guest.locator('#signal b').waitFor()
      await guest.keyboard.down('w')
      await guest.keyboard.press('Shift')
      await guest.waitForFunction(() => Number(document.querySelector('#speed')?.textContent) > 30)
      await guest.keyboard.up('w')
      await driving(guest, difficulty, 'guest', saved, guestManual)
      if (difficulty === 'hard') {
        await guest.evaluate(() => window.raceSocket.close(4001))
        await guest.getByText('Reconnected · Controls live', { exact: true }).waitFor()
        await driving(guest, difficulty, 'reconnected guest', saved, guestManual)
        await guest.keyboard.press('e')
        await guest.locator('#gear').filter({ hasText: /^2$/ }).waitFor()
        await guest.keyboard.press('Escape')
        await guest.waitForFunction(() => window.lastControl?.cancel)
        const { brake, gas, steer } = await guest.evaluate(() => window.lastControl)
        assert.deepEqual([brake, gas, steer], [0, 0, 0])
        await guest.locator('[data-a="cockpit"]').click()
        const toggle = guest.getByRole('button', { name: 'Racing line', exact: true })
        assert.ok(await toggle.isDisabled())
        await toggle.dispatchEvent('click')
        await guest.locator('[data-a="resume"]').click()
        await hardSettings(saved)
      }
      for (const driver of [page, guest]) {
        // Only the guest arrived with a legacy preference. Neither client writes one.
        assert.equal(
          await driver.evaluate(() => localStorage.getItem('rgp1-difficulty')),
          driver === guest ? solo : null,
        )
        await driving(driver, difficulty, 'online', saved, driver === guest && guestManual)
      }
      if (difficulty === 'hard') {
        await guest.keyboard.press('Escape')
        await guest.locator('[data-a="exit"]').click()
        await guest.waitForFunction(() => !window.lastView.car)
        await guest.locator('[data-a="single"]').click()
        await guest.locator('[data-a="difficulty-intermediate"][aria-pressed="true"]').waitFor()
        await guest.locator('[data-a="practice"]').click()
        await driving(guest, 'intermediate', 'guest restored', saved, guestManual)
        assert.equal(await guest.evaluate(() => localStorage.getItem('rgp1-manual')), '1')
      }
      await exit()
    } finally {
      await guest.close()
    }
  }
}

// Draw the box display and crew while a teammate clears a shared bay.
function sharedBox() {
  const { race, entry, play, scene, DT } = window.testWorld
  const state = race([entry('local'), entry('other', { driver: 1 })], Infinity, { difficulty: 'hard' })
  const [car, other] = state.cars
  Object.assign(car, { s: 36, d: 25.5, inPits: true })
  Object.assign(other, { s: 41, d: 25.5, inPits: true, pitServed: true })
  const draw = () =>
    scene.draw({ driver: 0, car, cars: state.cars, dt: DT, time: 0, hard: true, showLine: false })
  const text = CanvasRenderingContext2D.prototype.fillText
  const board = []
  CanvasRenderingContext2D.prototype.fillText = function (value, ...args) {
    if (this.canvas.width === 768 && this.canvas.height === 224) board.push(value)
    text.call(this, value, ...args)
  }
  try {
    draw()
    other.s = 43 // 7 m past the mark. The bay is now clear.
    play(state, {})
    draw()
    other.s = 41 // A stale remote position cannot override active local service.
    draw()
    const crews = scene.scene.children.filter((m) => m.name === 'Pit service' && m.visible)
    return {
      board,
      service: car.pitService,
      crews: crews.map((m) => [m.position.x, m.position.z, m.rotation.y]),
    }
  } finally {
    CanvasRenderingContext2D.prototype.fillText = text
  }
}

// Render the same pose with and without the guide. Count only changed
// pixels, excluding livery, kerbs, start lamps and other coloured scenery.
function renderPose({ s, v, offset = 0, rival, fast, mirror, pit, driven, assistPace, autoBrake }) {
  const { scene, race, entry, hud, telemetry, gearInfo } = window.testWorld
  const { locate, sample, racingLine, lineUse } = window.track
  const state = race([entry('you')], Infinity, { difficulty: 'intermediate' })
  const car = state.cars[0]
  const d = (s) => racingLine(s) * lineUse
  const a = locate(s - 1, d(s - 1))
  const b = locate(s + 1, d(s + 1))
  const hdg = Math.atan2(b.x - a.x, a.z - b.z) - sample(s).angle
  Object.assign(car, { s, v, d: d(s) + offset, hdg, gear: gearInfo(v).gear, lap: 1 })
  if (assistPace) car.autoBrake = autoBrake
  if (driven) {
    Object.assign(car, driven.car)
    state.tick = driven.tick
  }
  if (pit) Object.assign(car, { d: 18.7, inPits: true })
  if (rival) state.cars.push({ ...car, id: 'rival', i: 1, driver: 2, s: s + 11, d: d(s + 11) })
  document.querySelector('#app').innerHTML = hud(true)
  document.querySelector('#hud').classList.toggle('reflect', !!mirror)
  telemetry(state, car, true, false)
  const virtualMirror = mirror ? document.querySelector('#mirror').getBoundingClientRect() : null
  const canvas = scene.renderer.domElement
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  function draw(showLine) {
    scene.draw({
      driver: 0,
      car,
      cars: state.cars,
      // Refresh the physical wheel's 30 Hz instruments on the camera
      // cut, then freeze the whole view for the matched second draw.
      dt: showLine ? 0 : 1 / 30,
      time: 0,
      performanceMode: fast,
      showLine,
      assistPace,
      virtualMirror,
    })
    ctx.canvas.width = canvas.width
    ctx.canvas.height = canvas.height
    ctx.drawImage(canvas, 0, 0)
    return ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height).data
  }
  // Check the physical LCD actually refreshed on the cut. A stale wheel
  // can otherwise show an earlier speed or pit instruction beside the HUD.
  const text = CanvasRenderingContext2D.prototype.fillText
  const lcd = []
  CanvasRenderingContext2D.prototype.fillText = function (value, ...args) {
    if (this.canvas.width === 512 && this.canvas.height === 288) lcd.push(String(value))
    text.call(this, value, ...args)
  }
  let clean
  try {
    clean = draw(false)
  } finally {
    CanvasRenderingContext2D.prototype.fillText = text
  }
  const speed = document.querySelector('#speed').textContent
  if (lcd[lcd.indexOf('KM/H') - 1] !== speed || !lcd.includes(pit ? 'AUTO PIT' : 'BB'))
    throw Error('LCD out of sync at ' + s + ' m, HUD ' + speed + ', LCD ' + lcd)
  const guided = draw(true)
  const pixels = { green: 0, amber: 0, red: 0, changed: 0 }
  for (let i = 0; i < clean.length; i += 4) {
    const r = guided[i],
      g = guided[i + 1],
      b = guided[i + 2]
    if (Math.max(Math.abs(r - clean[i]), Math.abs(g - clean[i + 1]), Math.abs(b - clean[i + 2])) < 32)
      continue
    pixels.changed++
    if (g > r + 40 && g > b + 20) pixels.green++
    if (r > g + 12 && g > b + 45) pixels.amber++
    if (r > g + 70 && r > b + 65) pixels.red++
  }
  return pixels
}

// Supplement the equal-position comparisons with one continuous run of
// the shared simulation. The scripted driver lives only in this test.
function openingTurns() {
  const { race, entry, play, botInput, DT } = window.testWorld
  const state = race([entry('you')], Infinity, { difficulty: 'intermediate' })
  const [car] = state.cars
  const snapshots = {}
  for (const s of [180, 230, 320, 385, 410, 462, 522]) {
    while (car.s < s && state.tick < 30 / DT) {
      play(state, { you: botInput(car, state.cars, DT) })
    }
    if (car.s < s || car.hits || car.invalid) throw Error('Failed to drive cleanly to ' + s)
    snapshots['run-' + s] = {
      s: car.s,
      v: car.v,
      driven: { car: structuredClone(car), tick: state.tick },
    }
  }
  return snapshots
}

async function views(page, phone) {
  const screen = phone ? 'phone' : 'desktop'
  const poses = {
    straight: { s: 4440, v: 82 },
    accelerate: { s: 198, v: 40 },
    lift: { s: 198, v: 63 },
    brake: { s: 198, v: 74 },
    approach: { s: 198, v: 60, offset: 1.4 },
    turn: { s: 281, v: 41, offset: 1.5 },
    apex: { s: 385, v: 20 },
    linked: { s: 438, v: 27 },
    exit: { s: 504, v: 19 },
    crest: { s: 1275, v: 23 },
    hairpin: { s: 2850, v: 22 },
    downhill: { s: 3230, v: 25 },
    finalBrake: { s: 4680, v: 85 },
    finalApex: { s: 4855, v: 21 },
    finalExit: { s: 4920, v: 30 },
    seam: { s: -14, v: 78, mirror: true },
    occlusion: { s: 198, v: 74, rival: true, mirror: true },
    pit: { s: -125, v: 21, pit: true },
    performance: { s: 198, v: 74, fast: true },
    // Isolate the assist override on an otherwise green section. Only the
    // live request changes between these two cockpit frames.
    assistedBrake: { s: 412.64, v: 67.02 / 3.6, assistPace: 0.85, autoBrake: true },
    assistedExit: { s: 412.64, v: 67.02 / 3.6, assistPace: 0.85, autoBrake: false },
  }
  if (!phone)
    Object.assign(poses, {
      turn3: { s: 686, v: 53 },
      turn5: { s: 1618, v: 47 },
      turn6: { s: 1847, v: 44 },
      turn7: { s: 2265, v: 26 },
      turn8: { s: 2372, v: 29 },
      turn10: { s: 2975, v: 35 },
      turn12: { s: 3540, v: 35 },
      turn13: { s: 3789, v: 49 },
      turn14: { s: 3896, v: 26 },
    })
  const run = await page.evaluate(openingTurns)
  assert.ok(run['run-230'].driven.car.brake > 0.1)
  assert.ok(run['run-385'].v < run['run-230'].v)
  assert.ok(run['run-410'].v > run['run-385'].v)
  Object.assign(poses, run)
  const stats = {}
  for (const [name, pose] of Object.entries(poses)) {
    stats[name] = await page.evaluate(renderPose, pose)
    await shot(page, screen + '-' + name)
  }
  console.log(screen, stats)
  fs.writeFileSync(out + '/' + screen + '.json', JSON.stringify(stats, null, 2))
  assert.ok(stats.accelerate.green > 50 && stats.lift.amber > 50 && stats.brake.red > 50)
  assert.ok(stats.brake.red > stats.accelerate.red * 3)
  assert.ok(stats.exit.green > 50 && stats.finalExit.green > 50)
  assert.ok(stats.finalBrake.red > 50 && stats.performance.red > 50)
  assert.ok(stats.seam.green > 50)
  assert.ok(stats.assistedBrake.red > stats.assistedExit.red + 50)
  assert.ok(stats.assistedExit.green > stats.assistedBrake.green + 50)
  assert.ok(stats['run-230'].red > 50 && stats['run-410'].green > 50 && stats['run-522'].green > 50)
  assert.ok(stats.occlusion.changed < stats.brake.changed)
  assert.equal(stats.pit.changed, 0)
  for (const [name, pixels] of Object.entries(stats))
    if (name !== 'pit') assert.ok(pixels.changed > 50, 'no visible path at ' + name)
}

// Same warmed scene, resolution, field and camera path in alternating order.
async function timing(page, phone) {
  const frames = Number(process.env.FRAMES || 60)
  const repeats = Number(process.env.REPEATS || 2)
  const logs = []
  await page.evaluate(() => {
    const view = window.testWorld.scene
    const draw = view.draw
    view.draw = (options) => draw({ showLine: window.guide, ...options })
  })
  for (const kind of ['solo', 'grid']) {
    const samples = [[], []]
    let reference
    for (let i = 0; i < repeats; i++) {
      for (const enabled of i % 2 ? [1, 0] : [0, 1]) {
        await page.evaluate((active) => {
          window.guide = active
        }, !!enabled)
        const result = await page.evaluate(replay, { kind, frames, warmup: 18, performanceMode: false })
        reference ??= result.metadata
        assert.deepEqual(result.metadata, reference)
        samples[enabled].push(...result.samples)
        logs.push({ kind, enabled, ...result })
      }
    }
    const [off, on] = samples.map(frameStats)
    console.log(kind, { off, on })
    assert.ok(Math.abs(on.meanCalls - off.meanCalls - 1) < 0.001)
    assert.ok(on.meanTriangles - off.meanTriangles <= 110)
  }
  fs.writeFileSync(out + (phone ? '/phone' : '/desktop') + '-timing.json', JSON.stringify(logs))
}

async function open(phone, solo, saved = true, manual = false) {
  const page = await browser.newPage({
    viewport: phone ? { width: 844, height: 390 } : { width: 1280, height: 720 },
    deviceScaleFactor: phone ? 2 : 1,
    hasTouch: phone,
    isMobile: phone,
  })
  if (solo)
    await page.addInitScript(
      ({ level, enabled, manual }) => {
        localStorage.setItem('rgp1-difficulty', level)
        localStorage.setItem('rgp1-racing-line', enabled ? '1' : '0')
        localStorage.setItem('rgp1-manual', manual ? '1' : '0')
        window.WebSocket = class extends WebSocket {
          constructor(...args) {
            super(...args)
            if (new URL(this.url).pathname === '/race') window.raceSocket = this
          }
          send(data) {
            if (this === window.raceSocket) {
              const packet = JSON.parse(data)
              if (packet.type === 'input') window.lastControl = packet
            }
            super.send(data)
          }
        }
      },
      { level: solo, enabled: saved, manual },
    )
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  if (process.env.NO_HDR) {
    await page.addInitScript(() => {
      const get = WebGL2RenderingContext.prototype.getExtension
      WebGL2RenderingContext.prototype.getExtension = function (name) {
        return name === 'EXT_color_buffer_float' ? null : get.call(this, name)
      }
    })
  }
  await page.route('**/src/scene/scene.js*', async (route) => {
    const response = await route.fetch()
    const body = (await response.text()).replace(
      /return\s*{\s*draw,?\s*}/,
      `
      window.line = scene.getObjectByName('Racing line')
      window.testWorld = { scene: { scene, renderer, camera, draw } }
      return { draw(options) {
        if (window.staged) return
        if (!options.car) window.guideDraws = 0
        window.lastView = options
        draw(options)
      } }`,
    )
    await route.fulfill({ response, body })
  })
  await returningDriver(page)
  await page.goto(base)
  await page.locator('[data-a="single"]').waitFor()
  // Interacting with the parked car starts the live view in the home menu.
  await page.locator('#world').click({ position: { x: 12, y: 12 } })
  await page.waitForFunction(() => window.line && window.lastView)
  await page.evaluate(async () => {
    window.line.onBeforeRender = (renderer, scene, camera) => {
      window.guideDraws++
      if (camera !== window.testWorld.scene.camera) throw Error('Guide leaked into a secondary camera')
    }
    window.track = {
      ...(await import('/src/circuit/track.js')),
      ...(await import('/src/circuit/line.js')),
      ...(await import('/src/sim/sim.js')),
    }
    Object.assign(
      window.testWorld,
      window.track,
      await import('/src/race/race.js'),
      await import('/src/race/roster.js'),
      await import('/src/ui/interface.js'),
    )
    await document.fonts.load('bold 48px "Barlow Condensed"')
  })
  return page
}

async function run(phone) {
  const page = await open(phone)
  if (!process.env.VIEWS_ONLY) await sessions(page, phone)
  await page.evaluate(() => {
    window.staged = true
  })
  if (!phone)
    assert.deepEqual(await page.evaluate(sharedBox), {
      board: ['WAIT', 'HOLD'],
      service: 2.65,
      crews: [[25.5, -36, 0]],
    })
  await views(page, phone)
  if (process.env.TIMING) await timing(page, phone)
  if (phone) {
    await page.setViewportSize({ width: 390, height: 844 })
    const portrait = await page.evaluate(renderPose, { s: 198, v: 74, mirror: true })
    assert.ok(portrait.red > 50)
    await shot(page, 'portrait')
  }
  await page.close()
}

try {
  for (const phone of [false, true]) await run(phone)
  assert.deepEqual(errors, [])
} catch (err) {
  console.error(errors)
  for (const page of browser.contexts().flatMap((ctx) => ctx.pages()))
    await shot(page, 'failure').catch(() => {})
  throw err
} finally {
  await browser.close()
}
