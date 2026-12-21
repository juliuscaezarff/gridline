// Drive two isolated Chrome contexts through a real local room. Only the
// keyboard inputs are automated. Both classifications come from the server.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { NAME_KEY, suggestions } from '../../src/net/driver-name.js'
import { keyTurn } from '../support/beginner-driver.js'

const base = new URL(process.env.URL || 'http://127.0.0.1:5173')
assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname))
const browser = await chromium.launch({
  channel: process.env.CHANNEL || 'chrome',
  args: [
    '--enable-gpu',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
  ],
})
const errors = []
const click = (page, action) => page.locator(`[data-a="${action}"]`).first().click()
const confirm = (page) => page.locator('.name-prompt [value="save"]').click()
const stored = (page) => page.evaluate((key) => localStorage.getItem(key), NAME_KEY)
const shot = (page, stage) =>
  page.screenshot({
    path: `test-results/driver-names/${stage}-${page.viewportSize().width}.png`,
    scale: 'css',
    mask: [page.locator('.invite b, #code')],
    maskColor: '#253243',
  })
async function open(code = '', blocked = false) {
  const page = await browser.newPage({
    viewport: code ? { width: 390, height: 844 } : { width: 1280, height: 720 },
    deviceScaleFactor: Number(process.env.GAME_TEST_DPR || 1),
    isMobile: !!code,
    hasTouch: !!code,
  })
  page.setDefaultTimeout(30000)
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e)
  })
  await page.addInitScript((blocked) => {
    sessionStorage.setItem('rgp1-briefing-v1', 'seen')
    if (blocked)
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('Blocked', 'SecurityError')
        },
      })
    else localStorage.setItem('rgp1-performance', '1')
  }, blocked)
  await page.goto(new URL(code ? '/?room=' + code : '/', base).href)
  await page.locator('#sheet').waitFor()
  return page
}

async function solo() {
  const p = await open()
  for (const action of ['practice', 'pit-drill', 'go']) {
    await click(p, 'single')
    await click(p, action)
    assert.ok(suggestions.includes(await p.inputValue('#name-input')))
    await p.click('.name-prompt [value="skip"]')
    await p.locator('#speed').waitFor()
    assert.equal(await stored(p), null)
    if (action !== 'go') await p.reload()
  }
  await p.close()
  const blocked = await open('', true)
  await click(blocked, 'multi')
  await click(blocked, 'create')
  const name = await blocked.locator('.roster span').textContent()
  assert.ok(suggestions.includes(name))
  await click(blocked, 'garage')
  assert.equal(await blocked.inputValue('#driver-name'), name)
  await blocked.close()
  console.log('Solo skip, repeat prompt and storage-blocked session passed')
}

async function race() {
  const host = await open()
  await click(host, 'multi')
  const first = await host.inputValue('#name-input')
  assert.ok(suggestions.includes(first))
  await shot(host, 'prompt')
  await host.click('.shuffle')
  assert.notEqual(await host.inputValue('#name-input'), first)
  await host.fill('#name-input', '   ')
  await confirm(host)
  await host.locator('.name-error:not(:empty)').waitFor()
  assert.equal(await stored(host), null)
  await host.fill('#name-input', '  Alice   Apex ')
  await confirm(host)
  let socket
  host.on('websocket', (ws) => {
    if (new URL(ws.url()).pathname === '/race') socket = ws
  })
  await click(host, 'create')
  assert.equal(await stored(host), 'Alice Apex')
  const code = await host.locator('.invite b').textContent()
  await click(host, 'fill')
  await click(host, 'difficulty-beginner')
  const guest = await open(code)
  const pages = [host, guest]
  const both = (fn) => Promise.all(pages.map(fn))
  await click(guest, 'join')
  await guest.locator('.name-prompt [value="cancel"]').click()
  await guest.locator('.name-prompt').waitFor({ state: 'detached' })
  assert.equal(await stored(guest), null)
  assert.equal(await host.locator('.roster > div').count(), 1)
  await click(guest, 'join')
  const suggested = await guest.inputValue('#name-input')
  assert.ok(suggestions.includes(suggested))
  await shot(guest, 'prompt')
  await confirm(guest)
  const names = ['Alice Apex', 'Bobby Braker']
  async function check(selector, expected = names) {
    await both(async (p) => {
      for (const name of expected) await p.locator(selector).filter({ hasText: name }).waitFor()
      assert.equal(await p.locator(selector).count(), 2)
    })
  }
  await check('.roster > div', [names[0], suggested])
  assert.equal(await stored(guest), suggested)
  await click(guest, 'garage')
  assert.equal(await guest.inputValue('#driver-name'), suggested)
  // Try to take the host's car and rename the guest in the same request.
  // A rejection must not commit the pending draft, even after reopening.
  await guest.fill('#driver-name', 'Rejected Draft')
  await click(guest, 'driver-prev')
  await click(guest, 'save')
  await guest.locator('#toast').filter({ hasText: 'already on the grid' }).waitFor()
  assert.equal(await stored(guest), suggested)
  assert.equal(await guest.inputValue('#driver-name'), 'Rejected Draft')
  assert.deepEqual(await host.locator('.roster span').allTextContents(), [names[0], suggested])
  await click(guest, 'back')
  await check('.roster > div', [names[0], suggested])
  await click(guest, 'garage')
  assert.equal(await guest.inputValue('#driver-name'), suggested)
  await guest.fill('#driver-name', 'Bobby Braker')
  await click(guest, 'setup-next')
  assert.equal(await guest.inputValue('#driver-name'), names[1])
  await click(guest, 'save')
  await check('.roster > div')
  assert.equal(await stored(guest), names[1])
  await both(async (p) => {
    await p.locator('#toast').filter({ hasText: /./ }).waitFor({ state: 'hidden' })
    await shot(p, 'room')
  })
  console.log('Online validation, suggested name, room roster and live rename passed')

  await click(host, 'start')
  await check('#board .timing-row')
  await both(async (p, i) => {
    assert.equal(await p.locator('.highlight .who').textContent(), names[i])
    assert.equal(await p.locator('.timing-row:not(.highlight) .who').textContent(), names[1 - i])
    await p.locator('#dots circle[aria-label="' + names[1 - i] + ' · Player"]').waitFor({ state: 'attached' })
    await shot(p, 'grid')
  })
  console.log('Both timing boards and car labels passed')
  await both((p) => p.locator('#signal b').filter({ hasText: 'GO' }).waitFor())
  const held = [null, null]
  const stalled = [0, 0]
  let last = 0
  const done = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Race timed out')), 225000)
    const frame = ({ payload }) => {
      const state = JSON.parse(payload)
      if (state.type !== 'race') return
      if (state.done) {
        clearTimeout(timer)
        socket.off('framereceived', frame)
        host.off('websocket', follow)
        return resolve(state)
      }
      if (state.tick - last >= 1800) {
        console.log(
          'Positions in metres',
          state.cars.map((c) => Math.round(c.s)),
        )
        last = state.tick
      }
      for (const c of state.cars) {
        const keyboard = pages[c.i].keyboard
        if (c.bot || c.finish || c.repair) continue
        // An interrupted tab clears its held keys. Reapply throttle and
        // request the game's timed recovery for a stranded car.
        stalled[c.i] = c.start === 'away' && c.v < 2 && !c.inPits ? stalled[c.i] + 1 : 0
        if (stalled[c.i] === 40) {
          console.log('Recovering stopped P' + (c.i + 1), Math.round(c.s), 'm')
          stalled[c.i] = 0
          keyboard.press('r').catch(reject)
          keyboard
            .up('w')
            .then(() => keyboard.down('w'))
            .catch(reject)
        }
        const next = { 1: 'KeyD', '-1': 'KeyA' }[keyTurn(c)] || null
        if (next === held[c.i]) continue
        if (held[c.i]) keyboard.up(held[c.i]).catch(reject)
        if (next) keyboard.down(next).catch(reject)
        held[c.i] = next
      }
    }
    // A resumed race has a new transport. Keep listening for the actual
    // classification instead of waiting on the retired socket.
    function follow(ws) {
      if (new URL(ws.url()).pathname !== '/race') return
      ws.on('framereceived', frame)
    }
    host.on('websocket', follow)
    follow(socket)
  })
  for (const p of pages) {
    await p.keyboard.down('w')
    await p.keyboard.press('Shift')
    await p.waitForFunction(() => Number(document.querySelector('#speed').textContent) > 55)
  }
  await both((p) => shot(p, 'race'))
  const state = await done
  assert.deepEqual(
    state.cars.map((c) => c.name),
    names,
  )
  assert.ok(state.cars.every((c) => !c.bot && c.finish > 0))
  await check('.results .classification > div')
  await both(async (p, i) => {
    await p.keyboard.up('w')
    assert.match(await p.locator('.classification .me').textContent(), new RegExp(names[i]))
    await shot(p, 'results')
  })
  await click(host, 'again')
  await check('.roster > div')
  await host.close()
  await guest.reload()
  await click(guest, 'garage')
  assert.equal(await guest.inputValue('#driver-name'), names[1])
  await guest.close()
  console.log(
    'Same two names in the results, rematch and saved Garage. Finish times',
    state.cars.map((c) => c.finish),
  )
}

try {
  await race()
  await solo()
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
