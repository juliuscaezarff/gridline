import { test } from 'node:test'
import assert from 'node:assert/strict'
import { defaultCircuit, getCircuit, listCircuits } from '../../src/circuits/registry.js'
import * as legacyTrack from '../../src/circuit/track.js'
import * as legacyPitlane from '../../src/circuit/pitlane.js'
import * as legacyLine from '../../src/circuit/line.js'
import { createSimulation, simulationFor } from '../../src/sim/sim.js'
import { race } from '../../src/race/race.js'
import { entry } from '../../src/race/roster.js'

test('the registry exposes the existing circuit and rejects unknown IDs', () => {
  assert.deepEqual(
    listCircuits().map(({ id }) => id),
    ['sepang'],
  )
  assert.equal(getCircuit('sepang'), defaultCircuit)
  assert.throws(() => getCircuit('unknown'), RangeError)
  assert.equal(defaultCircuit.track.sample, legacyTrack.sample)
  assert.equal(defaultCircuit.pitlane.pitCrossing, legacyPitlane.pitCrossing)
  assert.equal(defaultCircuit.line.racingLine, legacyLine.racingLine)
})

test('race carries a serializable circuit ID and rejects unavailable circuits', () => {
  const state = race([entry('driver')], 1, { circuitId: 'sepang' })
  assert.equal(JSON.parse(JSON.stringify(state)).circuitId, 'sepang')
  assert.throws(() => race([], 1, { circuitId: 'unavailable' }), RangeError)
  assert.equal(simulationFor(defaultCircuit), simulationFor(defaultCircuit))
})

test('simulation and pit driving use their supplied circuit', () => {
  let samples = 0
  let pitSamples = 0
  const circuit = {
    ...defaultCircuit,
    track: {
      ...defaultCircuit.track,
      sample(...args) {
        samples++
        return defaultCircuit.track.sample(...args)
      },
    },
    pitlane: {
      ...defaultCircuit.pitlane,
      pitStation(...args) {
        pitSamples++
        return defaultCircuit.pitlane.pitStation(...args)
      },
    },
  }
  const simulation = createSimulation(circuit)
  samples = pitSamples = 0
  const car = Object.assign(simulation.makeCar(0), { start: 'away', v: 10, s: 10 })
  simulation.step(car, { gas: 0, brake: 0, steer: 0 }, 1 / 60)
  assert.ok(samples > 0)
  Object.assign(car, { inPits: true, s: 31, d: 25.5, v: 6, driver: 0 })
  simulation.step(car, {}, 1 / 60)
  assert.ok(pitSamples > 0)
})
