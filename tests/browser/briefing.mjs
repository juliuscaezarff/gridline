// First visits to the real game. Only browser capabilities and saved
// preferences are simulated. Use CAPTURE=1 to keep local review images.
import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
import { menuCover } from '../support/menu-cover.mjs'

const base = process.env.URL || 'http://localhost:5173'
const engine = process.env.WEBKIT ? 'webkit' : 'chrome'
const browser = process.env.WEBKIT
  ? await webkit.launch()
  : await chromium.launch({ channel: process.env.CHANNEL || 'chrome' })
const errors = []
const action = (page, name) => page.locator(`[data-a="${name}"]`).first()
const click = (page, name) => action(page, name).click()
const next = (page) => click(page, 'briefing-next')
const current = (page) => page.locator('.brief-art').getAttribute('data-slide')
const briefing = (page) => page.evaluate(() => localStorage.getItem('rgp1-briefing-v1'))
const status = (page) => page.evaluate(() => localStorage.getItem('rgp1-tutorial'))
const loads = new WeakMap()
async function open({ saved, touch = false, reduced = false, block = [], path = '/' } = {}) {
  const page = await browser.newPage({
    viewport: touch ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    storageState: {
      cookies: [],
      origins: [
        {
          origin: new URL(base).origin,
          localStorage: Object.entries(saved || {}).map(([key, value]) => ({
            name: 'rgp1-' + key,
            value: String(value),
          })),
        },
      ],
    },
    isMobile: touch,
    hasTouch: touch,
    reducedMotion: reduced ? 'reduce' : 'no-preference',
  })
  page.setDefaultTimeout(10000)
  page.on('pageerror', (e) => errors.push(e.message))
  loads.set(page, [])
  page.on('request', (req) => {
    const path = new URL(req.url()).pathname
    if (
      /\/(scene|geometry|webgl)[.-]|\.glb$/.test(path) ||
      (/\.(webp|jpg)$/.test(path) && !path.startsWith('/menu/'))
    )
      loads.get(page).push(path)
  })
  page.on('websocket', (ws) => {
    if (new URL(ws.url()).pathname === '/race') errors.push('Unexpected race connection')
  })
  await page.addInitScript((block) => {
    for (const name of block)
      Object.defineProperty(window, name, {
        get() {
          throw new DOMException('Blocked', 'SecurityError')
        },
      })
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [] })
    const audio = window.AudioContext
    window.AudioContext = class extends audio {
      constructor(...args) {
        super(...args)
        window.audioStarted = true
      }
    }
  }, block)
  await page.goto(new URL(path, base).href)
  await page.locator('.briefing, #sheet').waitFor()
  return page
}

async function deferred(page) {
  assert.deepEqual(loads.get(page), [])
  assert.ok(await page.locator('#cover img').isVisible())
  assert.ok(!(await page.evaluate(() => window.audioStarted)))
}

async function layout(page, slide, suffix = '') {
  const { width, height } = page.viewportSize()
  const name = `${engine}-${width}x${height}-${slide + 1}${suffix}`
  assert.equal(await current(page), String(slide))
  if (slide === 2) {
    assert.match(await page.locator('#brief-copy').textContent(), /^In Manual/)
    assert.match(await page.locator('#brief-description').textContent(), /^In Manual/)
    assert.match(
      await page.locator('#brief-note').textContent(),
      /Automatic shifts for you.*Garage.*any difficulty/,
    )
  }
  await menuCover(page)
  const problems = await page.evaluate(async () => {
    await new Promise(requestAnimationFrame)
    const root = document.querySelector('.briefing')
    const issues = []
    if (root.scrollHeight > root.clientHeight || root.scrollWidth > root.clientWidth)
      issues.push('unexpected scrolling')
    const boxes = []
    for (const el of document.querySelectorAll(
      '.brand, button, .brief-progress, .brief-art, h2, .brief-copy p, .pad-guide:not([hidden])',
    )) {
      const r = el.getBoundingClientRect()
      const label = el.dataset.a || el.id || el.classList[0]
      if (!r.width || r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight)
        issues.push('off screen ' + label)
      if (
        el.matches('button') &&
        (r.width < 44 ||
          r.height < 44 ||
          !el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)))
      )
        issues.push('small or covered ' + label)
      for (const [other, b] of boxes)
        if (r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top)
          issues.push(label + ' overlaps ' + other)
      boxes.push([label, r])
    }
    const art = document.querySelector('.brief-art').getBoundingClientRect()
    for (const text of document.querySelectorAll('.brief-art text')) {
      const r = text.getBoundingClientRect()
      if (r.width && (r.left < art.left || r.right > art.right || r.top < art.top || r.bottom > art.bottom))
        issues.push('clipped label ' + text.textContent)
    }
    for (const label of document.querySelectorAll('.callout text')) {
      const box = label.getBoundingClientRect()
      for (const hint of document.querySelectorAll('[data-hint]')) {
        const other = hint.getBoundingClientRect()
        if (
          box.left < other.right &&
          box.right > other.left &&
          box.top < other.bottom &&
          box.bottom > other.top
        )
          issues.push(label.textContent + ' overlaps ' + hint.textContent)
      }
    }
    return issues
  })
  if (process.env.CAPTURE) await page.screenshot({ path: `test-results/briefing/${name}.png` })
  assert.deepEqual(problems, [], name)
}

async function screens(touch, reduced) {
  const page = await open({ touch, reduced })
  const hints = touch ? ['Clutch', 'Gas', 'Arrows', '−', '+'] : ['Shift', 'W', 'A / D', 'Q', 'E']
  for (let slide = 0; slide < 3; slide++) {
    assert.equal(await page.locator('.home, #sheet, #hud, .tutorial').count(), 0)
    assert.equal(await page.locator('.briefing button:focus').count(), 1)
    assert.equal(await page.locator('[data-a="briefing-prev"]').count(), +!!slide)
    assert.equal(await page.locator('.brief-progress i.current').count(), 1)
    const names = await page.locator('[data-hint]').allTextContents()
    for (const label of [hints.slice(0, 2), hints.slice(2, 3), hints.slice(3)][slide])
      assert.ok(names.includes(label), label)
    if (reduced)
      assert.equal(
        await page.locator('.briefing').evaluate((el) => el.getAnimations({ subtree: true }).length),
        0,
      )
    const sizes = touch
      ? [
          [390, 844],
          [320, 568],
          [360, 640],
          [375, 667],
          [568, 320],
          [740, 360],
          [844, 390],
          [768, 1024],
        ]
      : [
          [1440, 900],
          [1152, 720],
          [1024, 768],
        ]
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height })
      await layout(page, slide, reduced ? '-reduced' : '')
    }
    await deferred(page)
    assert.equal(await status(page), null)
    assert.equal(await briefing(page), null)
    if (slide === 1) {
      const back = action(page, 'briefing-prev')
      if (touch) await back.tap()
      else await back.click()
      assert.equal(await current(page), '0')
      if (touch) await action(page, 'briefing-next').tap()
      else await next(page)
    }
    const button = action(page, slide === 2 ? 'briefing-finish' : 'briefing-next')
    if (touch) await button.tap()
    else await button.click()
  }
  await page.locator('.home #sheet').waitFor()
  await deferred(page)
  assert.equal(await briefing(page), 'seen')
  assert.equal(await status(page), null)
  await page.reload()
  await page.locator('.home #sheet').waitFor()
  await page.close()
}

async function keyboard() {
  const page = await open()
  await page.getByRole('img', { name: /hold Shift and W/i }).waitFor()
  assert.equal(await page.locator('.brief-lamp').count(), 5)
  await page
    .locator('.brief-lamp')
    .first()
    .evaluate(async (lamp) => {
      await Promise.all(lamp.getAnimations().map((animation) => animation.finished))
    })
  assert.equal(await current(page), '0', 'the lamp animation cannot turn the page')
  assert.equal(await briefing(page), null)
  await page.keyboard.down('Enter')
  await page.keyboard.down('Enter')
  await page.keyboard.up('Enter')
  assert.equal(await current(page), '1')
  await page.keyboard.press('ArrowLeft')
  assert.equal(await current(page), '0')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Space')
  assert.equal(await current(page), '2')
  // A touch event on a fine-pointer laptop leaves the cockpit paddles hidden.
  await page.locator('.brief-art').dispatchEvent('pointerdown', { pointerType: 'touch' })
  assert.equal(await page.locator('#app').getAttribute('data-input'), 'touch')
  assert.equal(await page.locator('[data-hint="up"]').textContent(), 'E')
  assert.match(await page.locator('#brief-copy').textContent(), /In Manual/)
  assert.match(await page.locator('#brief-note').textContent(), /Automatic.*Garage.*any difficulty/)
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.gear-3')).opacity === '1')
  assert.equal(await page.locator('.gear-2 circle').count(), 15)
  assert.equal(await page.locator('.gear-3 circle[fill="#253042"]').count(), 5)
  await page.keyboard.down('Enter')
  await page.keyboard.down('Enter')
  await page.keyboard.up('Enter')
  await page.locator('.home [data-a="single"]:focus').waitFor()
  await deferred(page)
  await click(page, 'help')
  await click(page, 'briefing')
  await page.keyboard.press('Shift+Tab')
  await page.locator('[data-a="hint-touch"]:focus').waitFor()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Space')
  await page.locator('[data-a="hint-pad"][aria-pressed=true]:focus').waitFor()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Shift+Tab')
  await page.locator('[data-a="briefing-skip"]:focus').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.home').waitFor()
  await page.close()
}

async function controller() {
  const page = await open({ touch: true })
  await page.evaluate(() => {
    const pad = {
      mapping: 'standard',
      index: 0,
      id: 'Standard controller',
      connected: true,
      axes: [0, 0, 0, 0],
      buttons: [{ pressed: false, value: 0 }],
    }
    Object.defineProperty(navigator, 'getGamepads', { value: () => [pad] })
  })
  const confirm = (pressed) =>
    page.evaluate(async (pressed) => {
      navigator.getGamepads()[0].buttons[0] = { pressed, value: Number(pressed) }
      for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame)
    }, pressed)
  await page.locator('[data-gamepad] .brief-art[data-device=pad]').waitFor()
  // A handoff must change the keycaps in place. The first press after
  // switching back to the pad only restores its focus, even if held.
  await page.keyboard.press('w')
  await page.getByRole('img', { name: /hold Shift and W/i }).waitFor()
  await page.locator('.brief-art').tap()
  await page.getByRole('img', { name: /hold Clutch and Gas/i }).waitFor()
  await confirm(true)
  await page.getByRole('img', { name: /hold Cross \/ A and R2/i }).waitFor()
  await confirm(false)
  for (const [slide, expected] of [
    ['Cross / A', 'R2 / RT'],
    ['L2 / LT', 'Left stick', 'R2 / RT'],
    ['L1 / LB', 'R1 / RB'],
  ].entries()) {
    const names = await page.locator('[data-hint]').allTextContents()
    for (const label of expected) assert.ok(names.includes(label), label)
    for (const [width, height] of [
      [390, 844],
      [320, 568],
      [360, 640],
      [375, 667],
      [568, 320],
      [740, 360],
      [768, 1024],
      [1152, 720],
    ]) {
      await page.setViewportSize({ width, height })
      await layout(page, slide, '-pad')
    }
    await confirm(true)
    if (slide === 2) {
      await page.locator('.home [data-a="single"]:focus').waitFor()
      await deferred(page)
    }
    await confirm(false)
  }
  await page.close()
}

async function returning() {
  for (const outcome of ['seen', 'completed', 'skipped']) {
    const page = await open({ saved: { tutorial: outcome } })
    for (const [i, artwork] of ['.brief-lamp', '#bend', '.gear-3'].entries()) {
      assert.equal(await current(page), String(i))
      assert.equal(await page.locator('#brief-step').textContent(), `Slide ${i + 1} of 3`)
      assert.ok(await page.locator('.brief-art ' + artwork).count())
      assert.ok(await action(page, 'briefing-skip').isVisible())
      assert.equal(await briefing(page), null)
      assert.equal(await status(page), outcome)
      if (i < 2) await next(page)
    }
    await deferred(page)
    await click(page, 'briefing-finish')
    await page.reload()
    await page.locator('.home #sheet').waitFor()
    assert.equal(await page.locator('.briefing, .tutorial, .tutorial-offer').count(), 0)
    await click(page, 'help')
    await action(page, 'tutorial').waitFor()
    await click(page, 'briefing')
    assert.equal(await current(page), '0')
    await click(page, 'briefing-skip')
    await page.locator('.home').waitFor()
    assert.equal(await status(page), outcome)
    assert.equal(await briefing(page), 'seen')
    await page.close()
  }
  for (const index of [0, 1, 2]) {
    const page = await open()
    for (let i = 0; i < index; i++) await next(page)
    await page.reload()
    assert.equal(await current(page), '0')
    assert.equal(await briefing(page), null)
    for (let i = 0; i < index; i++) await next(page)
    await click(page, 'briefing-skip')
    assert.equal(await briefing(page), 'skipped')
    assert.equal(await status(page), null)
    await page.reload()
    await page.locator('.home #sheet').waitFor()
    await deferred(page)
    await page.close()
  }
  for (const block of [['localStorage'], ['localStorage', 'sessionStorage']]) {
    const page = await open({ block })
    await click(page, 'briefing-skip')
    await click(page, 'help')
    await click(page, 'back')
    await page.locator('.home #sheet').waitFor()
    if (block.length === 1)
      assert.equal(await page.evaluate(() => sessionStorage.getItem('rgp1-briefing-v1')), 'skipped')
    await page.reload()
    await page.locator(block.length === 1 ? '.home #sheet' : '.briefing').waitFor()
    await page.close()
  }
}

async function replay() {
  const saved = {
    'briefing-v1': 'seen',
    tutorial: 'completed',
    'key-steer': '1',
    'input-mode': 'controller',
    setup: '1',
    manual: '1',
    bias: '56.5',
    performance: '1',
    mute: '1',
    'sepang-best': '97.654',
  }
  const path = '/index.html?source=return%20visit&room=bad&room=ABC12'
  const page = await open({ saved, path: path + '#tutorial' })
  const clean = new URL(path, base).href
  assert.equal(page.url(), clean)
  assert.equal(await current(page), '0')
  await click(page, 'briefing-skip')
  await page.reload()
  await page.locator('.home').waitFor()
  await page.goto(clean + '#other')
  assert.equal(page.url(), clean + '#other')
  assert.ok(await page.locator('.home').isVisible())
  await page.goto(clean + '#tutorial')
  assert.equal(await current(page), '0')
  assert.equal(page.url(), clean)
  await next(page)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Quick tutorial' }).press('Enter')
  assert.equal(await current(page), '0')
  await next(page)
  await next(page)
  await click(page, 'tutorial')
  await click(page, 'tutorial-skip')
  await page.locator('.home [data-a=single]:focus').waitFor()
  assert.deepEqual(
    await page.evaluate(() => ({ ...localStorage })),
    Object.fromEntries(Object.entries(saved).map(([key, value]) => ['rgp1-' + key, value])),
  )
  await page.close()
}

async function chooseHints(touch) {
  const page = await open({ touch })
  const press = (a) => action(page, a)[touch ? 'tap' : 'click']()
  const selected = async (device) => {
    assert.equal(
      await page.locator('.hint-picker [aria-pressed=true]').getAttribute('data-a'),
      'hint-' + device,
    )
  }
  await selected(touch ? 'touch' : 'keys')
  await press('hint-pad')
  for (const [slide, labels] of [
    ['Cross / A', 'R2 / RT'],
    ['L2 / LT', 'Left stick', 'R2 / RT'],
    ['L1 / LB', 'R1 / RB'],
  ].entries()) {
    await selected('pad')
    const names = await page.locator('[data-hint]').allTextContents()
    const title = await page.locator('#brief-description').textContent()
    for (const label of labels) {
      assert.ok(names.includes(label), label)
      assert.ok(title.includes(label), title)
    }
    assert.equal(await page.getByRole('img', { name: title }).count(), 1)
    const copy = await page.locator('#brief-copy').innerText()
    if (!slide) {
      assert.match(copy, /Hold Cross .*R2.*release only Cross/)
      assert.match(await page.locator('#brief-note').innerText(), /Xbox.*A.*RT/)
    } else if (slide === 1) {
      assert.match(copy, /L2 .*LT.*left stick.*R2 .*RT/)
      await press('briefing-prev')
      await selected('pad')
      await press('briefing-next')
    } else assert.match(copy, /R1 .*RB.*L1 .*LB/)
    await layout(page, slide, '-chosen')
    if (slide !== 2) await press('briefing-next')
  }
  await page.keyboard.press('ArrowLeft')
  await selected('pad')
  await page.keyboard.press('ArrowRight')
  await deferred(page)
  // The choice stays fixed on the last page even when navigating by keyboard.
  await selected('pad')
  await press('tutorial')
  await selected('pad')
  assert.equal(await briefing(page), 'seen')
  assert.equal(await status(page), null)
  assert.match(await page.locator('#lesson-cue').innerText(), /Cross.*R2.*release only Cross/)
  assert.match(await page.locator('#lesson-note').innerText(), /Xbox.*A.*RT/)
  assert.deepEqual(await page.locator('[data-hint]').allTextContents(), ['Cross / A', 'R2 / RT'])
  await press('hint-keys')
  await selected('keys')
  assert.match(await page.locator('#lesson-note').innerText(), /Shift holds/)
  await press('hint-touch')
  await selected('touch')
  assert.match(await page.locator('#lesson-note').innerText(), /one finger per pedal/)
  await page.reload()
  await page.locator('.home').waitFor()
  await press('slides')
  await selected(touch ? 'touch' : 'keys')
  await press('briefing-skip')
  await page.close()
}

async function entry() {
  const page = await open({ saved: { driver: 2, tutorial: 'completed' }, path: '/?room=oops' })
  await page.mouse.move(15, 210)
  await page.mouse.down()
  await page.mouse.move(100, 311)
  await page.mouse.up()
  await next(page)
  await next(page)
  await deferred(page)
  await click(page, 'tutorial')
  await page.locator('.lesson-pedals').waitFor()
  assert.equal(await page.locator('.briefing').count(), 0)
  assert.equal(await page.evaluate(() => localStorage.getItem('rgp1-driver')), '2')
  assert.equal(await status(page), 'completed')
  await page.close()
  const guest = await open({ touch: true, path: '/?room=%20abc12%20&room=OTHER#tutorial' })
  assert.equal(new URL(guest.url()).hash, '')
  assert.equal(await guest.locator('.briefing').count(), 0)
  assert.equal(await guest.locator('#code').inputValue(), 'ABC12')
  assert.equal(await briefing(guest), null)
  assert.equal(await status(guest), null)
  assert.equal(await guest.locator('meta[name="robots"]').getAttribute('content'), 'noindex')
  await guest.goto(base)
  assert.equal(await current(guest), '0')
  await guest.goto(new URL('/?room=%20abc12%20', base).href)
  assert.equal(await guest.locator('#code').inputValue(), 'ABC12')
  await click(guest, 'help')
  await click(guest, 'briefing')
  await next(guest)
  await next(guest)
  await click(guest, 'briefing-finish')
  assert.equal(await guest.locator('#code').inputValue(), 'ABC12')
  await guest.close()
}

try {
  await screens(false, false)
  await screens(true, false)
  await screens(true, true)
  console.log('All three illustrations, input labels, reduced motion, touch rotation and completion passed')
  await keyboard()
  await controller()
  await returning()
  await replay()
  await chooseHints(false)
  await chooseHints(true)
  await entry()
  assert.deepEqual(errors, [])
  console.log(
    'Focus, held keys, legacy profiles, replay links, device previews, storage, deferred loading and invitations passed',
  )
} finally {
  await browser.close()
}
