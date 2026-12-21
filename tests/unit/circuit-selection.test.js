import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { defaultCircuit, listCircuits } from '../../src/circuits/registry.js'
import { menu } from '../../src/ui/interface.js'
import { bay, garage, lobby } from '../../src/trackday/view.js'

const choice = { driver: 0, setup: 0, bias: 56, manual: false, laps: 1, difficulty: 'intermediate' }
const players = [{ id: 'host', name: 'Driver', carId: 'i20', driver: 0 }]
const originalDocument = globalThis.document
before(() => {
  globalThis.document = { fullscreenEnabled: false }
})
after(() => {
  if (originalDocument === undefined) delete globalThis.document
  else globalThis.document = originalDocument
})

test('solo menus offer the registered circuit and no unregistered choice', () => {
  assert.deepEqual(
    listCircuits().map(({ id }) => id),
    ['sepang'],
  )
  const gp = menu({ ...choice, screen: 'single', circuit: defaultCircuit })
  assert.match(gp, /data-a="circuit-sepang" aria-pressed="true" disabled/)
  const trackday = garage({ carId: 'i20', name: 'Driver' }, '', false, 'intermediate', defaultCircuit)
  assert.doesNotMatch(trackday, /data-do="circuitId"/)
  assert.match(bay(trackday, false, defaultCircuit), /Sepang International Circuit/)
})

test('only the room host can change the circuit in either game', () => {
  const room = {
    code: 'ABCDE',
    players,
    circuitId: 'sepang',
    laps: 1,
    difficulty: 'intermediate',
    fill: true,
  }
  const host = menu({ ...choice, screen: 'room', room: { ...room, you: 'host' }, circuit: defaultCircuit })
  const guest = menu({ ...choice, screen: 'room', room: { ...room, you: 'guest' }, circuit: defaultCircuit })
  assert.match(host, /data-a="circuit-sepang"/)
  assert.doesNotMatch(guest, /data-a="circuit-sepang"/)
  assert.match(guest, /Circuit · Host choice/)
  assert.doesNotMatch(lobby({ ...room, host: 'host', you: 'host' }), /data-do="circuitId"/)
  assert.doesNotMatch(lobby({ ...room, host: 'host', you: 'guest' }), /data-do="circuitId"/)
})
