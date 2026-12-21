import test from 'node:test'
import assert from 'node:assert/strict'
import { homeLeaderboard, homeRows } from '../../src/ui/home-leaderboard.js'

test('Home preserves server places, tie order and the full lap clock, ignoring the viewer row', () => {
  const view = {
    entries: [
      { rank: 1, nickname: 'Zoë', ms: 113009 },
      { rank: 2, nickname: 'Alex', ms: 113009 },
      { rank: 3, nickname: '<img src=x>&"', ms: 1200000 },
      { rank: 4, nickname: 'Fourth', ms: 1200000 },
    ],
    you: { rank: 55, nickname: 'Extra', ms: 1200000 },
  }
  const html = homeLeaderboard({ board: 'hard', view }, '')
  assert.match(html, /Hard · All time/)
  assert.match(html, /1<\/b>.*Zoë.*1:53\.009.*2<\/b>.*Alex.*1:53\.009/)
  assert.match(html, /3<\/b>.*&lt;img src=x&gt;&amp;&quot;.*20:00\.000/)
  assert.doesNotMatch(html, /<img|Fourth|Extra/)
  assert.equal(html.match(/<button/g).length, 1)
})

test('Home distinguishes waiting, unavailable and empty boards without placeholder laps', () => {
  assert.match(homeRows(undefined), /Loading/)
  assert.match(homeRows(null), /unavailable/)
  assert.match(homeRows({ entries: [] }), /No ranked laps/)
  const single = homeRows({ entries: [{ rank: 1, nickname: 'Lina', ms: 120000 }] })
  assert.equal(single.match(/home-lap/g).length, 1)
})
