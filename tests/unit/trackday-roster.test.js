import test from 'node:test'
import assert from 'node:assert/strict'
import { cars, carById } from '../../src/trackday/roster.js'

test('the road garage has four stable choices, paints and model URLs', () => {
  assert.deepEqual(
    cars.map(({ id, name, paint }) => [id, name, paint]),
    [
      ['i20', '2014–15 Hyundai Elite i20', 'Red'],
      ['vitara', 'Maruti Suzuki Grand Vitara', 'Arctic White'],
      ['xcent', 'Hyundai Xcent', 'Marina Blue'],
      ['venue', '2023 Hyundai Venue S(O) 1.0 Turbo DCT', 'Dark Blue Grey'],
    ],
  )
  for (const car of cars) {
    assert.equal(carById(car.id), car)
    assert.equal(car.model, `/models/trackday/${car.id}.glb`)
    assert.match(car.color, /^#[0-9a-f]{6}$/i)
  }
})

test('only an exact road car id resolves', () => {
  for (const id of [0, '0', 'Ferrari', 'I20', '__proto__', ['venue'], null, undefined])
    assert.equal(carById(id), undefined)
})
