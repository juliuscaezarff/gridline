import test from 'node:test'
import assert from 'node:assert/strict'
import {
  cleanName,
  loadName,
  saveName,
  storageWorks,
  NAME_KEY,
  suggestName,
  suggestions,
} from '../../src/net/driver-name.js'
import { drivers, displayName, entry, grid } from '../../src/race/roster.js'
import { qualifiedEntries } from '../../src/race/qualifying.js'
import { seatName, seatHtml, timingName } from '../../src/ui/player-labels.js'
import { results } from '../../src/ui/interface.js'
import { lapReporter } from '../../src/net/leaderboard.js'

test('names use normalized code points, accept international names, and reject unsafe or abusive text', () => {
  assert.equal(cleanName("  Ｒene\u0301   O'Neil "), "René O'Neil")
  for (const name of [
    '李明',
    'Pérez',
    'Кира',
    'Hancock',
    'Kshitij',
    'Scunthorpe',
    'A_B-3.2',
    '𠮷'.repeat(16),
  ]) {
    assert.equal(cleanName(name), name)
    assert.equal(cleanName(cleanName(name)), name)
  }
  for (const invalid of [
    undefined,
    null,
    [],
    {},
    42,
    '',
    ' ',
    '-',
    'A',
    'a'.repeat(17),
    '𠮷'.repeat(17),
    'new<em>',
    'A&B',
    '🚗Racer',
    'a\x00b',
    'a\u202eb',
    'a\u200bb',
    '\u3164\u3164',
    'F.u.C.k',
    'SH1T',
    'BadBitch',
  ]) {
    assert.equal(cleanName(invalid), null)
    const player = entry('p', { driver: 3, name: invalid })
    assert.ok(!Object.hasOwn(player, 'name'))
    assert.equal(displayName(player), drivers[3].name)
  }
})

test('every generated suggestion can be accepted and stored unchanged', () => {
  const values = new Map()
  const store = {
    setItem: (key, value) => values.set(key, value),
    getItem: (key) => values.get(key),
    removeItem: (key) => values.delete(key),
  }
  assert.notEqual(
    suggestName(() => 0, suggestions[0]),
    suggestions[0],
  )
  assert.ok(storageWorks(store))
  assert.equal(values.size, 0)
  assert.equal(loadName(store), null)
  assert.equal(new Set(suggestions).size, suggestions.length)
  for (const [i, name] of suggestions.entries()) {
    assert.equal(
      suggestName(() => (i + 0.5) / suggestions.length),
      name,
    )
    assert.equal(saveName(name, store), name)
    assert.equal(loadName(store), name)
  }
  assert.equal(saveName('  Night   Fox  ', store), 'Night Fox')
  assert.equal(saveName('<<<', store), null)
  assert.deepEqual([...values], [[NAME_KEY, 'Night Fox']])
  values.set(NAME_KEY, '<img>')
  assert.equal(loadName(store), null)
  const blocked = new Proxy(
    {},
    {
      get() {
        throw new Error('denied')
      },
    },
  )
  for (const storage of [blocked, null]) {
    assert.equal(storageWorks(storage), false)
    assert.equal(loadName(storage), null)
    assert.equal(saveName('Night Fox', storage), null)
  }
})

test('a failed rename hides the previous name until a successful save in this tab or another', () => {
  const data = new Map()
  let deny = false
  const store = {
    getItem: (key) => data.get(key),
    setItem(key, value) {
      if (deny) throw new DOMException('Full', 'QuotaExceededError')
      data.set(key, value)
    },
  }
  assert.equal(saveName('Original', store), 'Original')
  deny = true
  assert.equal(saveName('New Racer', store), null)
  assert.equal(data.get(NAME_KEY), 'Original')
  assert.equal(loadName(store), null)
  assert.equal(loadName(store), null, 'a retry must still withhold the old name')
  deny = false
  assert.equal(saveName('New Racer', store), 'New Racer')
  assert.equal(loadName(store), 'New Racer')
  data.set(NAME_KEY, 'From Elsewhere')
  assert.equal(loadName(store), 'From Elsewhere')
  deny = true
  assert.equal(saveName('Another', store), null)
  assert.equal(loadName(store), null)
  data.set(NAME_KEY, 'Other Tab')
  assert.equal(loadName(store), 'Other Tab')
})

test('a lap and its retries never use a name left behind by a failed rename', async (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original)
    else delete globalThis.localStorage
  })
  const data = new Map()
  let full = false
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key) => data.get(key) ?? null,
      setItem(key, value) {
        if (full && key === NAME_KEY) throw new DOMException('Full', 'QuotaExceededError')
        data.set(key, String(value))
      },
      removeItem: (key) => data.delete(key),
    },
  })
  const names = []
  t.mock.method(globalThis, 'fetch', async (_, { body }) => {
    names.push(JSON.parse(body).nickname)
    return { status: 503, json: async () => ({}) }
  })
  const reports = lapReporter()
  assert.equal(saveName('Original'), 'Original')
  full = true
  assert.equal(saveName('Session Only'), null)
  reports.offer('hard', 121, { manual: false, input: 'keyboard' })
  await reports.retry()
  assert.deepEqual(names, [])
  assert.equal(data.get(NAME_KEY), 'Original')
  assert.equal(reports.outcome('hard').state, 'needs-name')
  full = false
  assert.equal(saveName('Session Only'), 'Session Only')
  await reports.retry()
  assert.deepEqual(names, ['Session Only'])
  data.set(NAME_KEY, 'Another Tab')
  await reports.retry()
  assert.deepEqual(names, ['Session Only', 'Another Tab'])
})

test('named seats follow qualifying order, substitutes and results without changing bot names', () => {
  const players = [entry('a', { driver: 0, name: "O'Neil" }), entry('b', { driver: 1, name: "o'neil" })]
  const [a, b, bot] = grid(players, true)
  Object.assign(a, { i: 0, last: 106 })
  Object.assign(b, { i: 1, last: 104 })
  Object.assign(bot, { i: 2, last: 105 })
  const cars = qualifiedEntries([a, b, bot])
  assert.deepEqual(
    cars.map((c) => seatName(c, players)),
    ["o'neil · HAM", drivers[bot.driver].name, "O'Neil · LEC"],
  )
  assert.equal(timingName(bot, players), drivers[bot.driver].tag)
  assert.match(timingName(a, players), /O&#39;Neil.*twin.*LEC/)
  assert.equal(seatHtml({ driver: 0, name: '<x>' }), '&lt;x&gt;')
  Object.assign(cars[0], { bot: true, resultBot: false, finish: 115, penalty: 0 })
  const html = results({ cars, host: a.id, laps: 1, firstHuman: 115 }, cars[2], { players })
  assert.match(html, /o&#39;neil · HAM\s+<small class="identity">Player/)
  assert.match(html, /O&#39;Neil · LEC\s+<small class="identity">You/)
  assert.ok(html.includes(drivers[bot.driver].name))
})
