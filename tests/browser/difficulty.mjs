import { returningDriver } from '../support/returning-driver.mjs'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const base = process.env.URL || 'http://localhost:5173'
const browser = await chromium.launch({
  channel: process.env.CHANNEL || 'chrome',
  args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-renderer-backgrounding'],
})
const errors = []
const button = (page, action) => page.locator(`#sheet button[data-a="${action}"]`).first()
const raceSocket = (page) => page.waitForEvent('websocket', (ws) => new URL(ws.url()).pathname === '/race')
const selected = (page, level) =>
  page.locator(`[data-a="difficulty-${level}"][aria-pressed="true"]`).waitFor()
async function checkSolo(page, level = 'intermediate') {
  const choice = page.locator('.single .difficulty [aria-pressed="true"]')
  await choice.waitFor()
  assert.equal(await choice.getAttribute('data-a'), 'difficulty-' + level)
  await checkHelp(page, level)
}
async function chooseSolo(page, level) {
  const choice = button(page, 'difficulty-' + level)
  await choice.press('Enter')
  await checkSolo(page, level)
  assert.ok(await choice.evaluate((b) => b === document.activeElement))
}
async function checkDrive(page, level, manual = false) {
  await page
    .locator('#gearbox')
    .filter({ hasText: /AUTO|MAN/ })
    .waitFor()
  assert.equal(await page.locator('#gearbox').textContent(), manual ? 'MAN' : 'AUTO')
  assert.equal(
    await page.locator('#assist').textContent(),
    level === 'beginner' ? 'Brake + steer assist' : '',
  )
}
async function checkHelp(page, level, ai = true) {
  const detail = await page.locator('#ai-detail').innerText()
  assert.match(
    detail,
    level === 'beginner' ? /you steer\. auto braking and turn assist/i : /you steer and brake/i,
  )
  assert.match(detail, /automatic pit stops/i)
  if (level === 'intermediate') {
    assert.match(detail, /traction control is on/i)
    assert.match(detail, /stability control/i)
  }
  if (level === 'hard') {
    assert.match(detail, /traction control is off/i)
    assert.match(detail, /no racing line/i)
    assert.match(detail, /(?:Automatic|Manual) gears/i)
  }
  assert.equal(detail.includes('AI'), ai)
}
const shot = (page, name) => page.screenshot({ path: `test-results/difficulty/${name}.jpg`, quality: 90 })
async function open(mobile) {
  const localStorage = [{ name: 'rgp1-difficulty', value: mobile ? 'beginner' : 'hard' }]
  if (!mobile) localStorage.push({ name: 'rgp1-sepang-best', value: '107.654' })
  const page = await browser.newPage({
    viewport: mobile ? { width: 320, height: 568 } : { width: 1152, height: 720 },
    hasTouch: mobile,
    isMobile: mobile,
    storageState: { cookies: [], origins: [{ origin: new URL(base).origin, localStorage }] },
  })
  page.setDefaultTimeout(30000)
  page.on('pageerror', (error) => errors.push(error.message))
  await returningDriver(page)
  await page.goto(base)
  await button(page, 'single').waitFor()
  return page
}

// Read the first AI marker from the rendered map 25 s after lights-out.
// The player stays on the grid, so the HUD shows race time.
async function progress(page) {
  const result = await page.waitForFunction(
    () => {
      const seconds = Number(document.querySelector('#timer')?.textContent.split(':')[1])
      if (!(seconds >= 25)) return
      const dot = document.querySelector('#dots circle')
      const path = document.querySelector('.track-map path')
      const length = path.getTotalLength()
      let nearest = Infinity
      let fraction
      for (let i = 0; i < 250; i++) {
        const p = path.getPointAtLength((length * i) / 1000)
        const distance = Math.hypot(dot.cx.baseVal.value - p.x, dot.cy.baseVal.value - p.y)
        if (distance < nearest) {
          nearest = distance
          fraction = i / 1000
        }
      }
      return { seconds, fraction }
    },
    null,
    { timeout: 120000 },
  )
  return result.jsonValue()
}

try {
  const host = await open(false)
  let previous = 0
  for (const level of ['beginner', 'intermediate', 'hard']) {
    await button(host, 'single').press('Enter')
    await checkSolo(host)
    // Launch the default untouched after leaving a Beginner race.
    if (level !== 'intermediate') {
      await chooseSolo(host, level)
      assert.equal(await host.evaluate(() => localStorage.getItem('rgp1-difficulty')), 'hard')
      await button(host, 'laps-3').click()
      await button(host, 'qualifying-one').click()
      await host.locator('header [data-a="help"]').click()
      await host.keyboard.press('Escape')
      await checkSolo(host, level)
      await button(host, 'garage').click()
      assert.equal(await host.locator('.transmission small').textContent(), 'Gearbox')
      assert.equal(await button(host, 'transmission-auto').getAttribute('aria-pressed'), 'true')
      await button(host, 'inspect').click()
      await host.locator('.inspect-view').waitFor()
      await host.keyboard.press('Escape')
      await button(host, 'setup-next').click()
      await button(host, 'save').click()
      await checkSolo(host, level)
      await button(host, 'laps-1').click()
      await button(host, 'qualifying-off').click()
      await checkSolo(host, level)
    }
    await host.evaluate(() => document.fonts.ready)
    assert.ok(await host.locator('#sheet').evaluate((sheet) => sheet.scrollHeight <= sheet.clientHeight))
    if (level === 'hard') {
      assert.match(await host.locator('#ai-detail').innerText(), /Automatic gears/)
      assert.doesNotMatch(await host.locator('#sheet').innerText(), /Manual gearbox/i)
      await button(host, 'garage').click()
      await button(host, 'transmission-manual').press('Enter')
      await button(host, 'save').press('Enter')
      assert.match(await host.locator('#ai-detail').innerText(), /Manual gears/)
      for (const width of [1152, 1280]) {
        await host.setViewportSize({ width, height: 720 })
        for (const choice of ['one', 'off']) {
          await button(host, 'qualifying-' + choice).press('Enter')
          await host.evaluate(() => document.fonts.ready)
          const sheet = host.locator('#sheet')
          assert.match(await sheet.innerText(), /Manual gearbox.*Q \/ E.*L1 \/ R1/i)
          assert.match(await sheet.innerText(), /personal best/i)
          const [content, space] = await sheet.evaluate((el) => [el.scrollHeight, el.clientHeight])
          console.log('Hard', width, 'qualifying', choice, 'height', content, 'available', space)
          assert.ok(content <= space)
        }
      }
      await host.setViewportSize({ width: 1152, height: 720 })
    }
    await shot(host, level)
    await button(host, 'go').press('Enter')
    await host.locator('.lamps').waitFor()
    await host.locator('#dots circle:nth-child(8)').waitFor({ state: 'attached' })
    const manual = (await host.evaluate(() => localStorage.getItem('rgp1-manual'))) === '1'
    await checkDrive(host, level, manual)
    const { seconds, fraction } = await progress(host)
    console.log(level, seconds, 's, first AI marker at', fraction * 100, '% of the lap')
    assert.ok(seconds < 26 && fraction > previous + 0.008)
    previous = fraction
    await host.keyboard.press('Escape')
    await host.locator('[data-a="restart"]').click()
    await host.locator('.lamps').waitFor()
    await checkDrive(host, level, manual)
    await host.keyboard.press('Escape')
    await host.locator('[data-a="exit"]').click()
  }
  // The Garage choice survives leaving Hard and reloading the page.
  await button(host, 'garage').click()
  assert.equal(await button(host, 'transmission-manual').getAttribute('aria-pressed'), 'true')
  await host.reload()
  await button(host, 'garage').click()
  assert.match(await host.locator('#sheet').innerText(), /Low drag/i)
  assert.equal(await button(host, 'transmission-manual').getAttribute('aria-pressed'), 'true')
  await host.keyboard.press('Escape')
  await button(host, 'single').click()
  await checkSolo(host)
  await chooseSolo(host, 'hard')
  await chooseSolo(host, 'intermediate')
  await chooseSolo(host, 'hard')
  await host.keyboard.press('Escape')
  await button(host, 'single').click()
  await checkSolo(host)
  await host.keyboard.press('Escape')
  await button(host, 'multi').click()
  const creating = raceSocket(host)
  await button(host, 'create').click()
  const hostSocket = await creating
  await selected(host, 'intermediate')
  const code = await host.locator('.invite b').innerText()

  const guest = await open(true)
  await button(guest, 'single').tap()
  await checkSolo(guest)
  for (const level of ['hard', 'intermediate', 'beginner']) {
    await button(guest, 'difficulty-' + level).tap()
    await checkSolo(guest, level)
    assert.equal(await guest.evaluate(() => localStorage.getItem('rgp1-difficulty')), 'beginner')
  }
  await shot(guest, 'phone')
  await guest.reload()
  await button(guest, 'single').tap()
  await checkSolo(guest)
  await button(guest, 'difficulty-beginner').tap()
  await button(guest, 'qualifying-one').tap()
  await checkSolo(guest, 'beginner')
  await button(guest, 'practice').tap()
  await guest
    .locator('#board .position')
    .filter({ hasText: /Practice/ })
    .waitFor()
  const touch = await guest.context().newCDPSession(guest)
  const gas = await guest.locator('[data-key="gas"]').boundingBox()
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: gas.x + gas.width / 2, y: gas.y + gas.height / 2 }],
  })
  await guest
    .locator('#assist .braking')
    .filter({ hasText: /Auto brake/ })
    .waitFor()
  await shot(guest, 'auto-brake')
  await guest
    .locator('#assist')
    .filter({ hasText: /^Brake \+ steer assist$/ })
    .waitFor()
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  assert.equal(await guest.locator('#faults').innerText(), '')
  await guest.locator('[data-a="pause"]').tap()
  await guest.locator('[data-a="exit"]').tap()
  await button(guest, 'single').tap()
  await checkSolo(guest)
  await guest.setViewportSize({ width: 667, height: 375 })
  await button(guest, 'difficulty-hard').tap()
  await selected(guest, 'hard')
  await shot(guest, 'landscape')
  await guest.setViewportSize({ width: 390, height: 844 })
  await button(guest, 'garage').tap()
  await button(guest, 'transmission-auto').tap()
  await button(guest, 'save').tap()
  await guest.goto(base + '/?room=' + code)
  assert.equal(await guest.locator('#code').inputValue(), code)
  const connected = raceSocket(guest)
  await button(guest, 'join').tap()
  const socket = await connected
  await guest.locator('.difficulty').getByText('Intermediate', { exact: true }).waitFor()
  assert.equal(await guest.locator('.difficulty button').count(), 0)
  // A host can change the rules while a guest is still editing their setup.
  await button(guest, 'garage').tap()
  await button(guest, 'transmission-manual').tap()
  await button(guest, 'setup-next').tap()
  const gearbox = guest.locator('.transmission small')
  for (const level of ['hard', 'intermediate']) {
    const changed = socket.waitForEvent('framereceived', ({ payload }) => {
      const data = JSON.parse(payload)
      return data.type === 'lobby' && data.difficulty === level
    })
    await button(host, 'difficulty-' + level).press('Enter')
    await selected(host, level)
    await changed
    assert.equal(await gearbox.textContent(), 'Gearbox')
    assert.equal(await button(guest, 'transmission-manual').getAttribute('aria-pressed'), 'true')
    assert.match(await guest.locator('#sheet').innerText(), /High downforce/i)
    assert.ok(await button(guest, 'setup-next').evaluate((b) => b === document.activeElement))
  }
  await guest.locator('header [data-a="back"]').tap()
  await guest.locator('.difficulty').getByText('Intermediate', { exact: true }).waitFor()
  console.log('Room changes preserved the guest’s gearbox draft, setup and focus')
  async function chooseRoomLevel(level, ai) {
    await button(host, 'difficulty-' + level).press('Enter')
    await selected(host, level)
    await guest
      .locator('.difficulty b')
      .filter({ hasText: new RegExp(level, 'i') })
      .waitFor()
    await checkHelp(host, level, ai)
    const detail = await host.locator('#ai-detail').innerText()
    if (level === 'hard') assert.match(detail, /Manual gears/)
    assert.equal(
      await guest.locator('#ai-detail').innerText(),
      detail.replace('Manual gears', 'Automatic gears'),
    )
  }
  await chooseRoomLevel('hard', true)
  // Confirming Manual changes the room seat on both clients, leaving the saved profile alone.
  await button(guest, 'garage').tap()
  await button(guest, 'transmission-manual').tap()
  const confirmed = [hostSocket, socket].map(async (ws) => {
    const { payload } = await ws.waitForEvent(
      'framereceived',
      ({ payload }) => JSON.parse(payload).type === 'lobby',
    )
    return JSON.parse(payload).players
  })
  await button(guest, 'save').tap()
  const [hostSeats, guestSeats] = await Promise.all(confirmed)
  assert.deepEqual(hostSeats, guestSeats)
  assert.deepEqual(
    hostSeats.map((seat) => seat.manual),
    [true, true],
  )
  await guest
    .locator('#ai-detail')
    .filter({ hasText: /Manual gears/ })
    .waitFor()
  await guest.reload()
  assert.equal(await guest.evaluate(() => localStorage.getItem('rgp1-manual')), '0')
  await button(guest, 'garage').tap()
  assert.equal(await button(guest, 'transmission-auto').getAttribute('aria-pressed'), 'true')
  await guest.locator('header [data-a="back"]').tap()
  await button(guest, 'join').tap()
  await guest
    .locator('#ai-detail')
    .filter({ hasText: /Automatic gears/ })
    .waitFor()
  assert.match(await host.locator('#ai-detail').innerText(), /Manual gears/)
  console.log('Both clients saw the confirmed Manual seat. Reload restored the guest’s saved Automatic.')
  await chooseRoomLevel('beginner', true)
  await shot(guest, 'guest')
  await button(host, 'fill').click()
  for (const page of [host, guest]) {
    await button(page, 'fill').filter({ hasText: /Off/ }).waitFor()
    await checkHelp(page, 'beginner', false)
  }
  assert.equal(await guest.locator('.difficulty button').count(), 0)
  for (const level of ['hard', 'intermediate', 'beginner']) await chooseRoomLevel(level, false)
  await button(host, 'fill').click()
  await button(host, 'fill').filter({ hasText: /On/ }).waitFor()
  await selected(host, 'beginner')
  await checkHelp(host, 'beginner')
  await shot(host, 'room')
  // A start during a guest edit uses the confirmed seat, including on exit.
  await button(guest, 'garage').tap()
  await button(guest, 'transmission-manual').tap()
  await button(host, 'start').click()
  for (const page of [host, guest]) {
    await page.locator('#dots circle:nth-child(8)').waitFor({ state: 'attached' })
    await checkDrive(page, 'beginner', page === host)
  }
  for (const page of [guest, host]) {
    await page.keyboard.press('Escape')
    await page.locator('[data-a="exit"]').press('Enter')
    await button(page, 'garage').click()
    const mode = page === host ? 'manual' : 'auto'
    assert.equal(await button(page, 'transmission-' + mode).getAttribute('aria-pressed'), 'true')
    await page.keyboard.press('Escape')
    await button(page, 'single').click()
    await checkSolo(page)
  }
  await guest.evaluate(() => localStorage.setItem('rgp1-difficulty', 'constructor'))
  await guest.reload()
  await button(guest, 'single').tap()
  await checkSolo(guest)
  await guest.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Storage disabled', 'SecurityError')
      },
    })
  })
  await guest.reload()
  await button(guest, 'single').tap()
  await checkSolo(guest)
  await button(guest, 'difficulty-hard').tap()
  await button(guest, 'pit-drill').tap()
  await checkDrive(guest, 'hard')
  await guest.locator('[data-a="pause"]').tap()
  await guest.locator('[data-a="restart"]').tap()
  await checkDrive(guest, 'hard')
  await guest.locator('[data-a="pause"]').tap()
  await guest.locator('[data-a="exit"]').tap()
  await button(guest, 'single').tap()
  await checkSolo(guest)
  assert.deepEqual(errors, [])
  console.log(
    'Fresh setups, menu detours, keyboard, touch, practice, restarts, host settings with and without AI and storage fallback passed',
  )
} finally {
  await browser.close()
}
