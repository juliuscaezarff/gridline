// Run with URL pointing at the local game. WEBKIT=1 switches engines,
// CAPTURE=1 saves the live grid at each size under test-results.
import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
import { returningDriver } from '../support/returning-driver.mjs'

const browser =
  process.env.WEBKIT === '1'
    ? await webkit.launch()
    : await chromium.launch({
        channel: process.env.CHANNEL || 'chrome',
        args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
      })
const errors = []
async function grid(width, height, touch = false) {
  const page = await browser.newPage({
    viewport: { width, height },
    isMobile: touch,
    hasTouch: touch,
    reducedMotion: 'reduce',
  })
  page.on('pageerror', (e) => errors.push(e.message))
  // An idle physical controller would switch the prompt to Cross and R2.
  await page.addInitScript(() => {
    const devices = []
    Object.defineProperty(navigator, 'getGamepads', { value: () => devices })
  })
  await returningDriver(page)
  await page.goto(process.env.URL || 'http://localhost:5173')
  await page.locator('[data-a="single"]').click()
  await page.locator('[data-a="go"]').click()
  await page.locator('#signal .lamps').waitFor()
  await page.evaluate(() => document.fonts.ready)
  return page
}

async function check(page, name) {
  const issues = await page.evaluate(() => {
    const issues = []
    const cue = document.querySelector('.start-cue')
    const action = cue.querySelector('strong')
    const rect = cue.getBoundingClientRect()
    const signal = document.querySelector('#signal .lamps, #signal b').getBoundingClientRect()
    const main = action.getBoundingClientRect()
    // These surfaces sit directly over scenery, so require an opaque pair.
    const luminance = (rgb) => {
      const [r, g, b] = rgb.match(/\d+/g).map((value) => {
        const v = Number(value) / 255
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    for (const el of [action, ...action.querySelectorAll('kbd')]) {
      const { backgroundColor, color } = getComputedStyle(el)
      const [a, b] = [backgroundColor, color].map(luminance).sort((x, y) => x - y)
      if (!backgroundColor.startsWith('rgb(') || (b + 0.05) / (a + 0.05) < 4.5) issues.push('key contrast')
    }
    if (
      main.top > rect.top + 3 ||
      parseFloat(getComputedStyle(action).fontSize) <= parseFloat(getComputedStyle(cue).fontSize)
    )
      issues.push('action hierarchy')
    if (
      rect.top < signal.bottom ||
      rect.bottom > innerHeight * 0.44 ||
      rect.left < 0 ||
      rect.right > innerWidth ||
      signal.top < 0
    )
      issues.push('sightline')
    if (cue.scrollWidth > cue.clientWidth || action.scrollWidth > action.clientWidth) issues.push('overflow')
    for (const el of document.querySelectorAll('#board, #mirror, .race-tools, #telemetry, #touch button')) {
      const r = el.getBoundingClientRect()
      if (!r.width || getComputedStyle(el).visibility === 'hidden') continue
      for (const item of [signal, rect])
        if (item.top < r.bottom && item.bottom > r.top && item.left < r.right && item.right > r.left)
          issues.push(el.id || el.className || el.dataset.key)
    }
    return issues
  })
  assert.deepEqual(issues, [], name)
  if (process.env.CAPTURE === '1')
    await page.screenshot({ path: `test-results/launch-cue/${browser.browserType().name()}/${name}.png` })
}

try {
  const p = await grid(1280, 720)
  await p.keyboard.down('Shift')
  const action = p.locator('.start-cue strong')
  await action.filter({ hasText: /^Add W \/ ↑$/ }).waitFor()
  const red = await action.boundingBox()
  await p.locator('#signal b').filter({ hasText: /^GO$/ }).waitFor()
  assert.equal(await p.locator('#speed').textContent(), '0')
  assert.equal(await p.locator('.start-cue small').textContent(), '4200 RPM')
  assert.match(await p.locator('.start-cue').textContent(), /Hold Shift/)
  assert.deepEqual(await action.locator('kbd').allTextContents(), ['W', '↑'])
  assert.deepEqual(await action.boundingBox(), red)
  await check(p, 'clutch-only-go')
  await p.keyboard.down('ArrowUp')
  await action.filter({ hasText: /^Release Shift$/ }).waitFor()
  const release = await action.boundingBox()
  await p.waitForFunction(() => parseInt(document.querySelector('.start-cue small').textContent) >= 10000)
  assert.deepEqual(await action.boundingBox(), release)
  await p.keyboard.up('Shift')
  await p.locator('.reaction').waitFor()
  await p.keyboard.up('ArrowUp')
  await p.keyboard.press('Escape')
  await p.locator('[data-a="restart"]').click()
  const mouse = p.getByRole('button', { name: 'Show mouse pedals' })
  await mouse.focus()
  await p.getByLabel('5 red lights').waitFor()
  await p.locator('#signal b').waitFor()
  assert.ok(await mouse.evaluate((el) => el === document.activeElement))
  await p.keyboard.press('Enter')
  await p.locator('[data-key="clutch"]').waitFor()
  await p.locator('[data-key="gas"]').hover()
  await p.mouse.down()
  await action.filter({ hasText: /^Release Gas$/ }).waitFor()
  assert.equal(await p.locator('#speed').textContent(), '0')
  await p.mouse.up()
  await action.filter({ hasText: /^Click Clutch$/ }).waitFor()

  // Cross identifies the clutch, but the brake can come from a different device.
  await p.evaluate(() => {
    navigator
      .getGamepads()
      .push({ id: 'DualShock 4', mapping: 'standard', connected: true, axes: [], buttons: [] })
  })
  await action.filter({ hasText: /Hold Cross/ }).waitFor()
  await p.evaluate(() => {
    navigator.getGamepads()[0].buttons[0] = { pressed: true, value: 1 }
  })
  await action.filter({ hasText: /^Add R2$/ }).waitFor()
  await p.keyboard.down('s')
  await action.filter({ hasText: /Release/ }).waitFor()
  assert.equal(await action.textContent(), 'Release brake')
  await p.keyboard.up('s')
  await action.filter({ hasText: /^Add R2$/ }).waitFor()
  await p.close()

  const phone = await grid(320, 568, true)
  await check(phone, '320x568')
  for (const [width, height] of [
    [390, 844],
    [740, 360],
    [568, 320],
    [400, 320],
    [320, 320],
  ]) {
    await phone.setViewportSize({ width, height })
    if (width === 568) {
      await phone.keyboard.press('c')
      await phone.locator('#mirror').waitFor()
    }
    await check(phone, width + 'x' + height)
  }
  // A connected controller and a touch screen can coexist. The longer
  // dual names must still clear the mirror, timing rows and pedals.
  for (const [id, clutch, gas] of [
    ['Wireless Controller', 'Cross/A', 'R2/RT'],
    ['EvoFox', 'A', 'RT'],
    ['DualSense', 'Cross ×', 'R2'],
  ]) {
    await phone.evaluate((id) => {
      navigator.getGamepads()[0] = {
        id,
        index: 0,
        mapping: 'standard',
        connected: true,
        axes: [],
        buttons: [{ pressed: true, value: 1 }],
      }
    }, id)
    const primary = phone.locator('.start-cue strong')
    await primary.filter({ hasText: 'Release ' + clutch.replace(' ×', '') + ' and ' + gas }).waitFor()
    assert.notEqual(await phone.locator('#toast').textContent(), 'Controller disconnected')
    await check(phone, id + '-guard')
    await phone.evaluate(() => {
      navigator.getGamepads()[0].buttons = []
    })
    await primary.filter({ hasText: 'Hold ' + clutch + ' + ' + gas }).waitFor()
    await check(phone, id + '-hold')
  }
  assert.deepEqual(errors, [])
  console.log('Clutch without gas at GO, mouse focus and compact touch layouts passed')
} finally {
  await browser.close()
}
