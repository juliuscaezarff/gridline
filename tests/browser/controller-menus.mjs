// Exercise the public UI with an emulated EvoFox host and DualSense guest.
// Delay the first real host change to exercise fast edits and start interlocks.
import assert from 'node:assert/strict'

const hint = (page) => page.locator('.pad-guide').innerText()
const selected = (page, action) => page.locator(`[data-a="${action}"][aria-pressed="true"]`).waitFor()
const sizes = [
  [1152, 720],
  [320, 568],
  [480, 320],
  [568, 320],
  [740, 360],
  [1280, 720],
]

async function layout(driver, name, capture) {
  const { page, set } = driver
  const original = await page.evaluate(() => navigator.getGamepads().find(Boolean).id)
  for (const [id, shortcut, suffix] of [
    ['DualSense', 'Options', '-ps'],
    ['Wireless Controller', 'Menu / Options', '-generic'],
    [original, 'Menu / Start', ''],
  ]) {
    await set({ id })
    const label = page.locator('.pad-guide [data-shortcut] strong')
    assert.ok(await label.isVisible())
    assert.equal(await label.innerText(), shortcut)
    await fit(driver, name + suffix, capture)
  }
}

async function fit({ page, set }, name, capture) {
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height })
    await set({})
    const errors = await page.evaluate(async () => {
      await document.fonts.ready
      const guide = document.querySelector('.pad-guide')
      const bounds = guide.getBoundingClientRect()
      const errors = []
      if (
        !bounds.width ||
        bounds.top < 0 ||
        bounds.bottom > innerHeight ||
        bounds.left < 0 ||
        bounds.right > innerWidth ||
        guide.scrollWidth > guide.clientWidth
      )
        errors.push('hint bounds')
      for (const el of document.querySelectorAll(
        'header button, footer button, #sheet, #toast:not(:empty)',
      )) {
        const r = el.getBoundingClientRect()
        if (
          r.width &&
          r.top < bounds.bottom &&
          r.bottom > bounds.top &&
          r.left < bounds.right &&
          r.right > bounds.left
        )
          errors.push('hint covers ' + (el.dataset.a || el.id))
      }
      const sheet = document.querySelector('#sheet')
      if (sheet.scrollWidth > sheet.clientWidth) errors.push('sheet overflow')
      const box = sheet.getBoundingClientRect()
      const row = document.activeElement.getBoundingClientRect()
      if (row.top < box.top - 1 || row.bottom > box.bottom + 1) errors.push('focused row clipped')
      return errors
    })
    await capture(page, name + '-' + width)
    assert.deepEqual(errors, [], name + ' at ' + width)
  }
}

// Sample just the car, excluding labels and swatches. Ferrari's red bodywork
// disappears when Mercedes replaces it and returns on the reverse deflection.
async function redBodywork(page) {
  const png = await page.screenshot({ clip: { x: 480, y: 260, width: 550, height: 205 } })
  return page.evaluate(async (data) => {
    const image = await createImageBitmap(await (await fetch('data:image/png;base64,' + data)).blob())
    const ctx = document.createElement('canvas')
    ctx.width = image.width
    ctx.height = image.height
    const draw = ctx.getContext('2d')
    draw.drawImage(image, 0, 0)
    const pixels = draw.getImageData(0, 0, image.width, image.height).data
    let count = 0
    for (let i = 0; i < pixels.length; i += 4)
      if (pixels[i] > 100 && pixels[i] > 2 * Math.max(pixels[i + 1], pixels[i + 2])) count++
    return count
  }, png.toString('base64'))
}

async function garage(driver, capture) {
  const { page, tap, set, focused, moveTo } = driver
  await tap('circle')
  await moveTo('garage')
  await set({ cross: 1, x: 1 }, 4)
  await page.locator('#cover').waitFor({ state: 'detached' })
  await focused('team')
  await set({ cross: 0, x: 0.1 })
  assert.match(await hint(page), /Change/)
  assert.match(await hint(page), /Confirm/)
  // Curve towards the horizontal axis on release without pressing Right.
  await page.evaluate(async () => {
    for (const [x, y] of [
      [0, 1],
      [0.4, 0.2],
      [0, 0],
    ]) {
      window.controllerInput({ x, y })
      await new Promise(requestAnimationFrame)
    }
  })
  await focused('driver')
  assert.match(await page.locator('#driver-value').innerText(), /Leclerc/i)
  await tap('up')
  await focused('team')
  const car = async (team) => {
    await focused('team')
    assert.equal(await page.locator('[data-pad-step="team"] b').innerText(), team)
    return redBodywork(page)
  }
  const red = [await car('Ferrari')]
  for (const [right, left] of [
    ['x', '-x'],
    ['right', 'left'],
  ]) {
    await tap(right)
    red.push(await car('Mercedes'))
    await tap(left)
    red.push(await car('Ferrari'))
  }
  console.log('Red pixels, Ferrari / Mercedes / Ferrari on stick then D-pad', red)
  assert.ok(red.every((n, i) => (i % 2 ? n < 300 : n > 1000)))
  await tap('left')
  await focused('team')
  assert.equal(await page.locator('#team-value').innerText(), 'Cadillac')
  await tap('right', 'right')
  await layout(driver, 'team', capture)
  await tap('y', '-x')
  await focused('driver')
  assert.match(await page.locator('#driver-value').innerText(), /Antonelli/)
  await tap('circle')
  await focused('single')
  assert.match(await page.locator('footer .driver').innerText(), /LECLERC/i)
  await tap('cross')
  await moveTo('garage')
  await tap('cross')
  await focused('team')
  assert.equal(await page.locator('#team-value').innerText(), 'Ferrari')
  await page.setViewportSize({ width: 320, height: 568 })
  await moveTo('bias')
  const scroll = () => page.locator('#sheet').evaluate((el) => el.scrollTop)
  const top = await scroll()
  await tap('x', '-x')
  assert.equal(await scroll(), top)
  await focused('bias')
  await tap('down', 'right')
  await selected(page, 'transmission-manual')
  await focused('transmission-manual')
  await set({ options: 1 }, 8)
  await focused('laps-1')
  assert.equal(await page.evaluate(() => localStorage.getItem('rgp1-manual')), '1')
  await set({ options: 0 })
}

async function solo(driver, capture) {
  const { page, tap, set, focused, moveTo, visible } = driver
  await tap('x')
  await focused('laps-3')
  await selected(page, 'laps-3')
  await tap('y')
  await focused('difficulty-intermediate')
  await tap('-x')
  await selected(page, 'difficulty-beginner')
  await focused('difficulty-beginner')
  await tap('down', 'right')
  await selected(page, 'qualifying-one')
  await focused('qualifying-one')
  assert.match(await hint(page), /Start qualifying/)
  await layout(driver, 'solo', capture)
  await tap('down')
  await focused('go')
  assert.match(await hint(page), /Select/)
  await layout(driver, 'go', capture)
  await tap('up')
  await focused('qualifying-one')
  await tap('left')
  await selected(page, 'qualifying-off')
  assert.match(await hint(page), /Start race/)
  await moveTo('back', 'up')
  await tap('right', 'cross', 'options')
  await focused('help-pad')
  assert.doesNotMatch(await hint(page), /Start race/)
  // Override the EvoFox labels without changing what the real buttons do.
  await tap('down', 'right', 'cross')
  await focused('layout-playstation')
  await visible('.device-tip', /Options confirms the Garage.*Cross to select and Circle to go back/)
  await tap('circle')
  await focused('laps-3')
  await visible('.pad-guide [data-shortcut] strong', /^Options$/)
  await moveTo('back', 'up')
  await tap('right', 'cross', 'down')
  await focused('layout-playstation')
  await tap('left', 'cross')
  await focused('layout-auto')
  await visible('.device-tip', /Menu \/ Start confirms the Garage.*A to select and B to go back/)
  await tap('circle')
  await focused('laps-3')
  await visible('.pad-guide [data-shortcut] strong', /^Menu \/ Start$/)
  await set({ connected: false })
  await set({ connected: true, options: 1, x: 1 }, 6)
  await focused('laps-3')
  await set({ options: 0, x: 0 })
  await set({ options: 1, cross: 1, R2: 1 }, 6)
  await visible('#board', /Lap 1 \/ 3/)
  await visible('#gearbox', 'MAN')
  await visible('#signal', /Release A and RT/)
  assert.equal(await page.locator('#overlay button,.penalty').count(), 0)
  await set({ options: 0, cross: 0, R2: 0 })
  await tap('options')
  await focused('resume')
  await moveTo('exit')
  await tap('cross')
  await focused('single')
  console.log('Garage cancel, save, held Menu, reconnect, Manual grid, pause and exit passed')
}

async function room(host, open, capture) {
  const { page, tap, set, moveTo, focused, visible } = host
  const sent = []
  const hold = Promise.withResolvers()
  const confirmed = Promise.withResolvers()
  let race
  await page.routeWebSocket('**/race', (client) => {
    const server = client.connectToServer()
    client.onMessage(async (raw) => {
      const m = JSON.parse(raw)
      if (m.type !== 'input') sent.push(m)
      if (m.type === 'settings') await hold.promise
      server.send(raw)
    })
    server.onMessage((raw) => {
      const m = JSON.parse(raw)
      if (m.type === 'race') race ||= m
      if (m.type === 'lobby' && !m.fill && m.qualifying) confirmed.resolve()
      client.send(raw)
    })
  })
  await moveTo('multi')
  await tap('cross', 'cross')
  const code = await page.locator('.invite b').textContent()
  await set({})
  await focused('copy')
  await tap('down')
  await focused('laps-1')
  await tap('right', 'right', 'down')
  await focused('fill')
  await tap('right')
  await focused('fill')
  await visible('.roomopts', /AI field · On/)
  await tap('cross', 'down', 'x', 'down', 'right')
  await focused('qualifying-one')
  await selected(page, 'laps-5')
  await selected(page, 'difficulty-hard')
  await tap('options')
  assert.deepEqual(sent.slice(1), [{ type: 'settings', laps: 3 }])
  assert.doesNotMatch(await hint(page), /Start qualifying/)
  hold.resolve()
  await Promise.race([
    confirmed.promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error('No settings confirmation')), 24000).unref(),
    ),
  ])
  await set({})
  await page.locator('.room-hint').filter({ hasText: 'second player' }).waitFor()
  await tap('options')
  assert.equal(await page.locator('[data-a="start"]:disabled').count(), 1)
  await focused('qualifying-one')
  const guest = await open(true)
  const visitor = guest.page
  const messages = []
  visitor.on('websocket', (ws) =>
    ws.on('framesent', ({ payload }) => messages.push(JSON.parse(payload).type)),
  )
  await visitor.locator('[data-a="multi"]').click()
  await visitor.locator('#code').fill(code)
  await visitor.locator('[data-a="join"]').click()
  await guest.visible('.qualifying-choice', /One flying lap/)
  assert.match(await visitor.locator('.difficulty b').innerText(), /Hard/)
  assert.match(await visitor.locator('.lapselect').innerText(), /5/)
  // Joining resets the controller. Sample neutral before the first fresh edge.
  await guest.set({})
  await guest.tap('options')
  await guest.focused('copy')
  assert.doesNotMatch(await hint(visitor), /Start qualifying/)
  await guest.moveTo('garage')
  await guest.tap('cross', 'down', 'left', 'options')
  await guest.visible('#toast', /already on the grid/)
  await guest.focused('driver')
  assert.equal(await visitor.locator('.pad-guide [data-shortcut] strong').innerText(), 'Options')
  await guest.tap('up', 'right')
  await guest.focused('team')
  await guest.set({ options: 1 }, 5)
  await visible('.roster > div', /RUS\s+Rocket/)
  await guest.set({ options: 0 })
  await guest.tap('options')
  assert.deepEqual(messages, ['join', 'choose', 'choose'])
  await page.locator('[data-a="start"]:enabled').waitFor()
  await focused('qualifying-one')
  await layout(host, 'room', capture)
  assert.deepEqual(sent.slice(1), [
    { type: 'settings', laps: 3 },
    { type: 'settings', laps: 5, fill: false, difficulty: 'hard', qualifying: true },
  ])
  await set({ options: 1 }, 5)
  await visible('#board', /Qualifying/)
  await guest.visible('#board', /Qualifying/)
  assert.equal(race.phase, 'qualifying')
  assert.equal(race.laps, 5)
  assert.equal(race.difficulty, 'hard')
  assert.deepEqual(
    race.cars.map((c) => [c.driver, c.manual]),
    [
      [0, true],
      [2, false],
    ],
  )
  assert.equal(sent.filter((m) => m.type === 'start').length, 1)
  assert.equal(await page.locator('#overlay button').count(), 0)
  await set({ options: 0 })
  await visitor.close()
  await tap('options')
  await moveTo('exit')
  await tap('cross')
  await focused('single')
  console.log(
    'Rapid room changes, guest permissions, rejected seat, seat save and server qualifying grid passed',
  )
}

export async function controllerMenus(driver, open, capture) {
  await garage(driver, capture)
  await solo(driver, capture)
  await room(driver, open, capture)
}
