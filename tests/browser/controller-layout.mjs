// Standard Gamepad API simulation only. Use the public game UI throughout.
import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
import { namedDriver, returningDriver } from '../support/returning-driver.mjs'

const browser = process.env.WEBKIT
  ? await webkit.launch()
  : await chromium.launch({
      channel: process.env.CHANNEL || 'chrome',
      args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    })
const base = process.env.URL || 'http://localhost:5173'
const xbox = 'EvoFox Elite X'
const sony = 'Wireless Controller (STANDARD GAMEPAD Vendor: 054C Product: 0CE6)'
const storage = 'rgp1-controller-layout'
const errors = []
const button = (page, action) => page.locator(`[data-a="${action}"]`).first()
const focused = (page, action) => page.locator(`[data-a="${action}"]:focus`).waitFor()
const capture = async (page, name) => {
  if (process.env.CAPTURE)
    await page.screenshot({ path: `test-results/layout/${browser.browserType().name()}-${name}.png` })
}

async function open({ id, blocked, fresh, phone } = {}) {
  const page = await browser.newPage({
    viewport: phone ? { width: 320, height: 568 } : { width: 1280, height: 720 },
    reducedMotion: 'reduce',
    isMobile: !!phone,
    hasTouch: !!phone,
  })
  page.on('pageerror', (error) => errors.push(error.message))
  if (fresh) await namedDriver(page)
  else await returningDriver(page)
  await page.addInitScript(
    ({ id, blocked, storage }) => {
      if (blocked)
        Object.defineProperty(window, 'localStorage', {
          get() {
            throw new DOMException('Denied', 'SecurityError')
          },
        })
      else {
        if (!localStorage.getItem(storage)) localStorage.setItem(storage, 'invalid')
        localStorage.setItem('rgp1-input-mode', 'keyboard')
        localStorage.setItem('rgp1-key-steer', '1')
      }
      const pads = []
      Object.defineProperty(navigator, 'getGamepads', { value: () => pads })
      window.setPad = (id, pressed = []) => {
        pads.length = 0
        if (id)
          pads.push({
            id,
            index: 0,
            mapping: 'standard',
            connected: true,
            axes: [],
            buttons: Array.from({ length: 17 }, (_, i) => ({
              pressed: pressed.includes(i),
              value: Number(pressed.includes(i)),
            })),
          })
      }
      window.setPad(id)
    },
    { id, blocked, storage },
  )
  await page.goto(base)
  await page.locator(id ? '.pad-guide' : '.home').waitFor()
  await page.evaluate(() => document.fonts.ready)
  return page
}

const connect = (page, id, pressed) =>
  page.evaluate(([id, pressed]) => window.setPad(id, pressed), [id, pressed])
const set = (page, ...buttons) =>
  page.evaluate(async (buttons) => {
    window.setPad(navigator.getGamepads()[0].id, buttons)
    await new Promise(requestAnimationFrame)
    await new Promise(requestAnimationFrame)
  }, buttons)
const tap = (page, ...buttons) =>
  page.evaluate(async (buttons) => {
    const { id } = navigator.getGamepads()[0]
    for (const button of buttons) {
      window.setPad(id, [button])
      await new Promise(requestAnimationFrame)
      window.setPad(id)
      await new Promise(requestAnimationFrame)
      await new Promise(requestAnimationFrame)
    }
  }, buttons)

async function picker(page, choice, output) {
  const group = page.getByRole('group', { name: 'Controller layout', exact: true })
  await group.getByRole('button', { pressed: true, name: choice, exact: true }).waitFor()
  assert.deepEqual(await group.getByRole('button').allTextContents(), [
    'Auto-detect',
    'PlayStation',
    'Xbox / EvoFox',
  ])
  await group.locator('output').filter({ hasText: output }).waitFor()
  assert.deepEqual(
    await group.evaluate((group) => {
      const issues = []
      for (const button of group.querySelectorAll('button')) {
        const r = button.getBoundingClientRect()
        const range = document.createRange()
        range.selectNodeContents(button)
        const text = range.getBoundingClientRect()
        if (
          button.offsetHeight < 44 ||
          r.left < 0 ||
          r.right > innerWidth ||
          text.left < r.left ||
          text.right > r.right ||
          text.height > 25 ||
          !button.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
        )
          issues.push([button.textContent, r.toJSON(), text.toJSON(), innerWidth, innerHeight])
      }
      return issues
    }),
    [],
  )
}

async function raceShortcuts(page) {
  await button(page, 'back').press('Enter')
  await button(page, 'single').press('Enter')
  await button(page, 'practice').press('Enter')
  await page.locator('#gear').waitFor()
  // The saved Xbox preview must not identify keyboard X as recovery.
  for (const id of [null, sony, null, xbox, null]) {
    await connect(page, id)
    await page.evaluate(() => new Promise(requestAnimationFrame))
    for (const [action, key, pad] of [
      ['Recover and repair', 'R', 'X'],
      ['Wide mirror', 'C', 'Y'],
      ['Race menu', 'Escape', 'Menu / Start'],
    ])
      assert.equal(
        await page.getByRole('button', { name: action, exact: true }).getAttribute('aria-description'),
        key + ' on keyboard' + (id ? ', ' + pad + ' on controller' : ''),
      )
  }
  await page.keyboard.press('Escape')
  await button(page, 'exit').press('Enter')
}

async function preferences() {
  const page = await open()
  const show = async () => {
    await button(page, 'help').press('Enter')
    await page.keyboard.press('ArrowRight')
    await focused(page, 'help-pad')
  }
  await show()
  await picker(page, 'Auto-detect', 'Both layouts')
  assert.match(await page.locator('.bindings').textContent(), /Cross \/ A.*R2 \/ RT/s)
  for (const name of ['layout-auto', 'layout-playstation', 'layout-xbox']) {
    if (name === 'layout-auto') await page.keyboard.press('Tab') // scrollable reference
    await page.keyboard.press('Tab')
    await focused(page, name)
  }
  await page.keyboard.press('Enter')
  await focused(page, 'layout-xbox')
  await picker(page, 'Xbox / EvoFox', 'A + RT')
  await page.reload()
  await show()
  await picker(page, 'Xbox / EvoFox', 'A + RT')
  assert.match(await page.locator('.device-tip').textContent(), /A to select and B to go back.*LT or RT/)
  await raceShortcuts(page)
  await show()
  await button(page, 'briefing').click()
  await button(page, 'hint-pad').click()
  const art = page.getByRole('img', { name: /hold A and RT.*release A/i })
  await art.waitFor()
  await connect(page, sony)
  await set(page)
  assert.ok(await art.isVisible())
  await button(page, 'briefing-skip').click()
  // A saved Xbox layout still applies when a Sony pad is connected.
  await button(page, 'garage').click()
  await button(page, 'inspect').click()
  await page.locator('.inspect-view').waitFor()
  assert.match(await page.locator('#world').getAttribute('aria-label'), /right stick.*LT and RT/)
  await connect(page, null)
  await page.locator('#world:not([aria-label*="controller"])').waitFor()
  assert.match(await page.locator('#world').getAttribute('aria-label'), /arrow keys.*Pinch/)
  await connect(page, sony)
  await page.locator('#world[aria-label*="LT and RT"]').waitFor()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await show()
  await button(page, 'layout-auto').press('Enter')
  await picker(page, 'Auto-detect', 'Cross × + R2')
  await focused(page, 'layout-auto')
  await connect(page, 'XInput STANDARD GAMEPAD')
  await picker(page, 'Auto-detect', 'A + RT')
  await connect(page, 'Wireless Controller')
  await picker(page, 'Auto-detect', 'Both layouts')
  await button(page, 'briefing').click()
  await button(page, 'hint-pad').click()
  await button(page, 'hint-pad').focus()
  for (const [id, text] of [
    [xbox, 'A'],
    ['DualShock 4', 'Cross'],
    [null, 'Cross / A'],
  ]) {
    await connect(page, id)
    await page.waitForFunction(
      (expected) => document.querySelector('[data-hint="clutch"]').textContent === expected,
      text,
    )
    await focused(page, 'hint-pad')
  }
  assert.deepEqual(
    await page.evaluate(
      (key) => [key, 'rgp1-input-mode', 'rgp1-key-steer'].map((k) => localStorage.getItem(k)),
      storage,
    ),
    ['auto', 'keyboard', '1'],
  )
  assert.doesNotMatch(
    await page.evaluate(() => JSON.stringify(localStorage)),
    /DualShock|EvoFox|Wireless|XInput/,
  )
  await page.close()

  const phone = await open({ phone: true, blocked: true })
  for (const action of ['help', 'help-pad']) await button(phone, action).tap()
  await picker(phone, 'Auto-detect', 'Both layouts')
  await button(phone, 'layout-playstation').tap()
  await picker(phone, 'PlayStation', 'Cross × + R2')
  await capture(phone, 'preview')
  await button(phone, 'tutorial').tap()
  await button(phone, 'hint-pad').tap()
  await phone.getByRole('button', { name: 'Clutch Cross' }).waitFor()
  await phone.reload()
  for (const action of ['help', 'help-pad']) await button(phone, action).tap()
  await picker(phone, 'Auto-detect', 'Both layouts')
  await phone.close()
  console.log('Invalid, saved and blocked preferences, preview, keyboard, touch and hot-switch passed')
}

async function controller(id) {
  const abxy = id === xbox
  const name = abxy ? 'xbox' : 'playstation'
  const [clutch, back, gas, brake, down, up, hold, recover, mirror, menu] = abxy
    ? ['A', 'B', 'RT', 'LT', 'LB', 'RB', 'A', 'X', 'Y', 'Menu / Start']
    : ['Cross', 'Circle', 'R2', 'L2', 'L1', 'R1', 'Cross ×', 'Square', 'Triangle', 'Options']
  const page = await open({ id, fresh: true, phone: true })
  const legend = page.locator('.pad-guide')
  const launch = hold + ' + ' + gas
  const guard = 'Release ' + clutch + ' and ' + gas
  const guide = async () => {
    for (const key of [clutch, back]) await legend.getByRole('img', { name: key, exact: true }).waitFor()
    assert.equal(await legend.locator('svg.pad-face').count(), abxy ? 0 : 2)
    assert.deepEqual(await legend.locator('kbd').allTextContents(), abxy ? ['A', 'B'] : [])
  }
  await guide()
  const slides = [
    [clutch, gas, clutch, gas],
    [brake, 'Left stick', gas],
    [down, up],
  ]
  for (const [index, labels] of slides.entries()) {
    if (index) await tap(page, 0)
    const art = page.locator('.brief-art')
    assert.deepEqual(await art.locator('[data-hint]').allTextContents(), labels)
    const title = await art.locator('title').textContent()
    for (const label of labels) assert.ok(title.includes(label), title)
    await page.getByRole('img', { name: title }).waitFor()
    const copy = await page.locator('.brief-copy').textContent()
    if (!index) assert.ok(copy.includes(launch) && copy.includes('release only ' + clutch), copy)
    if (index === 2) assert.match(copy, /In Manual.*Garage on any difficulty/s)
    assert.doesNotMatch(copy + title, abxy ? /Cross|[LR][12]/ : /Xbox|EvoFox|\b[LR][BT]\b/)
    assert.ok(
      await page
        .locator('.briefing')
        .evaluate((el) => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth),
    )
    await capture(page, name + '-slide-' + (index + 1))
  }
  await tap(page, 12)
  await focused(page, 'tutorial')
  await set(page, 0)
  await focused(page, 'tutorial-clutch')
  const cue = page.locator('#lesson-cue')
  assert.equal(await button(page, 'tutorial-clutch').getAttribute('aria-pressed'), 'false')
  await cue.filter({ hasText: guard }).waitFor()
  await set(page)
  await page.getByRole('button', { name: 'Clutch ' + clutch, exact: true }).waitFor()
  await page.getByRole('button', { name: 'Gas ' + gas, exact: true }).waitFor()
  assert.ok((await cue.textContent()).includes('release only ' + clutch))
  await guide()
  await capture(page, name + '-practice')
  await connect(page, null)
  await legend.waitFor({ state: 'hidden' })
  await connect(page, id, [0, 7])
  await cue.filter({ hasText: guard }).waitFor()
  await set(page)
  await set(page, 0)
  assert.ok((await cue.textContent()).includes('Gas (' + gas + ')'))
  await set(page, 0, 7)
  await set(page, 7)
  assert.match(await cue.textContent(), /Jump start!/)
  await set(page, 0, 7)
  await cue.filter({ hasText: 'GO! Release only Clutch (' + hold + ')' }).waitFor()
  await set(page, 7)
  await cue.filter({ hasText: 'Clean start!' }).waitFor()
  await set(page)
  await tap(page, 0)
  for (const [key, action, label] of [
    [5, 'up', up],
    [6, 'brake', brake],
    [4, 'down', down],
  ]) {
    assert.equal(
      await button(page, 'tutorial-' + action)
        .locator('[data-hint]')
        .textContent(),
      label,
    )
    await tap(page, key)
  }
  await tap(page, 0)
  await focused(page, 'single')
  await tap(page, 12, 0)
  await focused(page, 'help-pad')
  await picker(page, 'Auto-detect', launch)
  const rows = page.locator('.bindings dd')
  const tips = await page.locator('.device-tip').textContent()
  assert.ok(tips.includes(menu + ' confirms the Garage or starts the race or qualifying'), tips)
  assert.ok(tips.includes(clutch + ' to select and ' + back + ' to go back'), tips)
  for (const [index, label] of [
    [0, clutch],
    [1, gas],
    [2, brake],
    [4, down],
    [5, up],
    [8, mirror],
    [10, recover],
    [11, menu],
  ])
    assert.equal((await rows.nth(index).textContent()).trim(), label)
  await capture(page, name + '-controls')
  await tap(page, 13, 15, 15, 0)
  await focused(page, 'layout-xbox')
  await picker(page, 'Xbox / EvoFox', 'A + RT')
  await tap(page, 14, 0)
  await focused(page, 'layout-playstation')
  await picker(page, 'PlayStation', 'Cross × + R2')
  await tap(page, 14, 0)
  await picker(page, 'Auto-detect', launch)
  await guide()
  await tap(page, 1)
  await focused(page, 'single')
  await page.setViewportSize({ width: 1152, height: 720 })
  await tap(page, 0)
  await page.locator('.single').waitFor()
  assert.ok((await page.locator('#sheet').textContent()).includes(launch))
  assert.equal(await legend.locator('[data-shortcut] strong').innerText(), menu)
  assert.equal(await legend.locator('[data-shortcut] span').innerText(), 'Start race')
  await tap(page, 13, 13, 13)
  await focused(page, 'go')
  await set(page, 0)
  const action = page.locator('.start-cue strong')
  const expect = async (text) => {
    // "Hold A" is also a prefix of the previous "Hold A + RT" HUD frame.
    await action.and(page.getByText(text, { exact: true })).waitFor()
    assert.equal(await action.textContent(), text)
  }
  await expect(guard)
  await set(page, 7)
  await expect(guard)
  await set(page)
  await expect('Hold ' + launch)
  await set(page, 0)
  await expect('Add ' + gas)
  await page.keyboard.down('s')
  await expect('Release Brake')
  await page.keyboard.up('s')
  await set(page, 0, 7)
  await expect('Hold ' + hold)
  await page.locator('#signal b').filter({ hasText: 'GO' }).waitFor()
  await expect('Release ' + hold)
  await capture(page, name + '-go')
  await set(page, 7)
  await page.locator('.reaction').waitFor()
  await set(page)
  assert.equal(await page.locator('.jump-start').count(), 0)
  await tap(page, 9)
  await focused(page, 'resume')
  await guide()
  await tap(page, 12, 0)
  await page.locator('.controls-panel').waitFor()
  await tap(page, 13, 13)
  await focused(page, 'layout-auto')
  await tap(page, 15, 0)
  await focused(page, 'layout-playstation')
  await picker(page, 'PlayStation', 'Cross × + R2')
  await tap(page, 14, 0)
  await focused(page, 'layout-auto')
  for (const [width, height] of [
    [1280, 720],
    [320, 568],
    [568, 320],
    [740, 360],
  ]) {
    // A resize remounts the race Controls panel. Measure and hit-test the
    // replacement after focus has returned, never a detached element.
    const panel = await page.locator('.controls-panel').elementHandle()
    await page.setViewportSize({ width, height })
    await page.waitForFunction((previous) => !previous.isConnected, panel)
    await focused(page, 'layout-auto')
    await picker(page, 'Auto-detect', launch)
    assert.ok(
      await page
        .locator('.controls-panel')
        .evaluate((el) => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth),
      width + 'x' + height,
    )
    await capture(page, name + '-panel-' + width)
  }
  await button(page, abxy ? 'layout-playstation' : 'layout-xbox').tap()
  await picker(page, abxy ? 'PlayStation' : 'Xbox / EvoFox', abxy ? 'Cross × + R2' : 'A + RT')
  assert.equal(
    await button(page, 'pause').getAttribute('aria-description'),
    'Escape on keyboard, ' + (abxy ? 'Options' : 'Menu / Start') + ' on controller',
  )
  await button(page, 'pause-menu').tap()
  await button(page, 'restart').tap()
  await expect('Hold ' + (abxy ? 'Cross × + R2' : 'A + RT'))
  // The game clears drive input on pause. Keep the grid behind Controls
  // in sync with the preview as the driver changes layout.
  await tap(page, 9)
  await focused(page, 'resume')
  await page.setViewportSize({ width: 1280, height: 720 })
  await tap(page, 12, 0)
  await button(page, 'layout-auto').tap()
  await expect('Hold ' + launch)
  await capture(page, name + '-grid-controls')
  await button(page, abxy ? 'layout-playstation' : 'layout-xbox').tap()
  await expect('Hold ' + (abxy ? 'Cross × + R2' : 'A + RT'))
  await button(page, 'resume').tap()
  await set(page)
  await set(page, 0, 7)
  await expect('Hold ' + (abxy ? 'Cross ×' : 'A'))
  await set(page, 7)
  await page.locator('.jump-start').filter({ hasText: /\+5 s/ }).waitFor()
  assert.equal(
    await page.evaluate((key) => localStorage.getItem(key), storage),
    abxy ? 'playstation' : 'xbox',
  )
  await page.close()
  console.log(
    name,
    'art, accessible labels, practice, D-pad, menu guard, clutch, mixed brake, GO, pause, override and jump passed',
  )
}

try {
  await preferences()
  await controller(xbox)
  await controller(sony)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
