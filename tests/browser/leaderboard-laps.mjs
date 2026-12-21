// Feed multiple timing packets to the built game in one browser task.
// The lobby, lap submissions, temporary store and board reads are real.
import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { LENGTH } from '../../src/circuit/track.js'
import { DT, play, race } from '../../src/race/race.js'
import { entry } from '../../src/race/roster.js'
import { returningDriver } from '../support/returning-driver.mjs'
import { multiplayerServer } from '../support/multiplayer.mjs'

function snapshots(id, laps) {
  const state = race([entry(id)], laps.length, { difficulty: 'beginner' })
  const car = state.cars[0]
  const packets = []
  function capture() {
    packets.push(JSON.stringify({ type: 'race', host: id, frame: packets.length, ...state }))
  }
  capture()
  // Skip the distance between crossings. Let the real timing step assign
  // validLap, clear invalid and classify the finish.
  Object.assign(car, { lap: 1, start: 'away' })
  for (const { seconds, invalid = false } of laps) {
    state.tick = Math.round((car.split + seconds) / DT)
    Object.assign(car, { s: car.lap * LENGTH - 0.0001, v: 40, d: 0, invalid })
    play(state, {})
    capture()
  }
  assert.ok(state.done)
  return packets
}

test('online timing survives skipped frames and a rematch gives private feedback', async (t) => {
  const { base } = await multiplayerServer(t)
  const browser = await chromium.launch({
    channel: process.env.CHANNEL || 'chrome',
  })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 640, height: 400 } })
  // Keep the frame loop and real DOM. These packets need no 3D rendering.
  await page.route('**/assets/scene-*.js', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: 'export function makeScene(){return {draw(){}}}' }),
  )
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const posts = []
  page.on('request', (req) => {
    if (req.url().endsWith('/api/leaderboard/laps')) posts.push(req.postDataJSON().ms)
  })
  await returningDriver(page, 'Test Driver')
  await page.addInitScript(() => {
    window.WebSocket = class extends WebSocket {
      constructor(url) {
        super(url)
        this.addEventListener('message', ({ data }) => {
          const message = JSON.parse(data)
          if (message.type !== 'lobby') return
          window.seat = message.you
          window.lobby = () => this.send(JSON.stringify({ type: 'settings', laps: 1 }))
          window.replay = (packets) => {
            for (const data of packets) this.dispatchEvent(new MessageEvent('message', { data }))
          }
        })
      }
    }
  })
  const click = (action) => page.locator(`[data-a="${action}"]`).first().click()
  await page.goto(base)
  await click('multi')
  await click('create')
  await page.locator('.room').waitFor()
  const seat = await page.evaluate(() => window.seat)
  const replay = (packets) => page.evaluate((packets) => window.replay(packets), packets)
  const rank = page.locator('.results #board-rank')

  const invalidLap = { seconds: 130, invalid: true }
  const packets = snapshots(seat, [invalidLap, { seconds: 125 }, { seconds: 128 }])
  await replay([...packets, packets.at(-1)])
  await rank.filter({ hasText: /New personal best 2:05\.000/ }).waitFor()
  assert.deepEqual(posts, [125000], 'the faster middle lap was consumed before classification')

  // Request a real lobby broadcast to reset the client for a rematch.
  await page.evaluate(() => window.lobby())
  await page.locator('.room').waitFor()
  await replay(snapshots(seat, [invalidLap]))
  await rank.filter({ hasText: /No valid lap.*track limits.*Recover/ }).waitFor()
  assert.deepEqual(posts, [125000])
  assert.deepEqual(errors, [])
  await click('exit')
  await click('leaderboard')
  await page.locator('#board-rows tr.you').filter({ hasText: '2:05.000' }).waitFor()
  await click('lb-week')
  await page.locator('#board-rows tr.you').filter({ hasText: '2:05.000' }).waitFor()
})
