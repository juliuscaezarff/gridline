// Pure leaderboard rules shared by the HTTP routes, the store and the tests.
// Laps are reported by browsers and can be faked. These checks only keep out
// impossible times, broken requests and obvious abuse.
import { cleanName } from '../src/net/driver-name.js'
import { difficulties } from '../src/race/difficulty.js'
import { defaultCircuit, getCircuit, legacyCircuitId } from '../src/circuits/registry.js'

export const BOARDS = Object.keys(difficulties)
export const PERIODS = ['all', 'week']
export const GEARBOXES = ['automatic', 'manual']
export const INPUTS = ['keyboard', 'controller', 'touch']
// About 4.7% under the fastest valid lap the simulation produces with the
// full slipstream held for a whole lap. See docs/decisions/leaderboard-L6.md
// and tests/unit/leaderboard-floor.test.js.
export const FLOOR_MS = defaultCircuit.leaderboardFloorMs
export const CEILING_MS = 20 * 60 * 1000
export const isBoard = (value) => typeof value === 'string' && BOARDS.includes(value)

export function checkLap(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'body' }
  const { board, ms, invalid, gearbox, input } = body
  let circuit
  try {
    circuit = getCircuit(body.circuitId ?? legacyCircuitId)
  } catch {
    return { error: 'circuit' }
  }
  if (!isBoard(board)) return { error: 'board' }
  if (!Number.isSafeInteger(ms) || ms <= 0 || ms > CEILING_MS) return { error: 'time' }
  if (invalid !== false) return { error: 'invalid-lap' }
  if (ms < circuit.leaderboardFloorMs[board]) return { error: 'too-fast' }
  if (!GEARBOXES.includes(gearbox) || !INPUTS.includes(input)) return { error: 'tags' }
  const nickname = cleanName(body.nickname)
  if (!nickname) return { error: 'nickname' }
  return { ok: true, board, ms, gearbox, input, nickname, circuitId: circuit.id }
}
