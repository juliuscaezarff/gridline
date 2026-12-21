import { sepang } from './sepang/index.js'

const circuits = new Map([[sepang.id, sepang]])

export const defaultCircuit = sepang
// Old clients and stored leaderboard keys predate circuit IDs.
export const legacyCircuitId = 'sepang'

export function listCircuits() {
  return Array.from(circuits.values())
}

export function getCircuit(id) {
  const circuit = circuits.get(id)
  if (!circuit) throw new RangeError(`Unknown circuit: ${id}`)
  return circuit
}
