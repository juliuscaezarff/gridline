import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { drivers } from '../../src/race/roster.js'
import { panels, uvPanel } from '../../src/car/car-atlas.js'
import { teams, teamPaint, paintFinish } from '../../src/car/team-paint.js'
import { helmetColours } from '../../src/car/car-livery.js'
import { build } from '../../src/car/car-chassis.js'
import { fitBodywork } from '../../src/car/car-shape.js'
import { wheelGeometry } from '../../src/car/car-tyres.js'

test('Every seat selects its own number and helmet, and matches its team and finish', () => {
  assert.deepEqual(new Set(drivers.map((d) => d.team)), new Set(Object.keys(teams)))
  assert.equal(new Set(drivers.map((d) => d.num)).size, drivers.length)
  const ids = new Set()
  for (const [team, t] of Object.entries(teams)) {
    const seats = drivers.filter((d) => d.team === team)
    assert.equal(seats.length, 2)
    ids.add(t.id)
    for (const { color } of seats) {
      assert.equal(teamPaint(color), t)
      for (const key of ['emblem', 'centre', 'flank', 'partner', 'wing', 'trim']) assert.ok(t[key]?.length)
      const gloss = paintFinish(color, true)
      assert.ok(Object.values(gloss).every((x) => x > 0 && x < 1))
      assert.ok(paintFinish(color, false).clearcoat < gloss.clearcoat)
    }
    const [first, second] = seats.map((d) => helmetColours(d.color, d.num))
    assert.notDeepEqual(first, second)
  }
  assert.equal(ids.size, Object.keys(teams).length)
})

test('Paint islands fit on one sheet, have isolated borders and never overlap', () => {
  let area = 0
  const taken = []
  for (const [name, [x, y, w, h]] of Object.entries(panels)) {
    assert.ok(x >= 0 && y >= 0 && x + w <= 2048 && y + h <= 2048)
    for (const [a, b, c, d] of taken) assert.ok(x >= a + c || x + w <= a || y >= b + d || y + h <= b, name)
    taken.push([x, y, w, h])
    const [u, v] = uvPanel(name, -0.15, 1.15)
    assert.ok(u * 2048 > x && (1 - v) * 2048 < y + h)
    area += w * h
  }
  assert.equal(area, 2048 ** 2)
})

const digest = (a) => createHash('sha256').update(a.array).digest('hex')
for (const detail of [false, true]) {
  const mode = detail ? 'player' : 'rival'
  test('Paint stays registered to the ' + mode + ' chassis and all three moving wings', () => {
    const parts = build(detail)
    const zones = new Set()
    for (const [name, g] of Object.entries(parts)) {
      for (const attribute of Object.values(g.attributes))
        assert.ok(attribute.array.every(Number.isFinite), name)
      if (!name.endsWith('paint') && name !== 'driver') continue
      const uv = g.attributes.uv
      for (let i = 0; i < uv.count; i++) {
        const x = uv.getX(i) * 2048,
          y = (1 - uv.getY(i)) * 2048
        const match = Object.keys(panels).find((id) => {
          const [a, b, w, h] = panels[id]
          return x > a && y > b && x < a + w && y < b + h
        })
        assert.ok(match, name + ' UV ' + i + ' is outside the paint sheet')
        zones.add(match)
      }
    }
    const expected = Object.keys(panels).filter((k) => detail || !['halo', 'brow', 'shoulder'].includes(k))
    assert.deepEqual(zones, new Set(expected))
    const signatures = new Set()
    const names = ['paint', 'left:paint', 'right:paint', 'rear:paint']
    const before = names.map((name) => digest(parts[name].attributes.position))
    for (const { color } of drivers.filter((_, i) => i % 2 === 0)) {
      for (const name of names) {
        const base = parts[name],
          fitted = fitBodywork(base, name, color)
        assert.notEqual(base, fitted)
        assert.equal(fitted.index.count, base.index.count)
        assert.equal(digest(fitted.attributes.uv), digest(base.attributes.uv))
        for (const k of ['position', 'normal']) assert.ok(fitted.attributes[k].array.every(Number.isFinite))
        if (name === 'paint') signatures.add(digest(fitted.attributes.position))
        fitted.dispose()
      }
      assert.equal(fitBodywork(parts['arm0:carbon'], 'arm0:carbon', color), parts['arm0:carbon'])
    }
    assert.equal(signatures.size, Object.keys(teams).length)
    assert.deepEqual(
      names.map((name) => digest(parts[name].attributes.position)),
      before,
    )
    for (const g of Object.values(parts)) g.dispose()
  })
  test('Wheel surface and hardware parameters are present on the ' + mode + ' model', () => {
    const g = wheelGeometry(detail)
    const f = g.attributes.wheelFinish
    assert.equal(f.count, g.attributes.position.count)
    assert.equal(f.itemSize, 4)
    assert.ok(f.array.every(Number.isFinite))
    const finishes = new Set()
    for (let i = 0; i < f.count; i++) {
      finishes.add(f.getX(i))
      assert.ok(f.getZ(i) > 0 && f.getZ(i) <= 1)
      assert.ok(f.getW(i) >= 0 && f.getW(i) <= 1)
    }
    for (const id of [0, 1, 2, 3, 4]) assert.ok(finishes.has(id), 'Missing finish ' + id)
    g.dispose()
  })
}
