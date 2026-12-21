import { registerPanel } from '../registry.js'
import { dataFile, listEntries } from '../../leaderboard-store.js'
import { lapTime } from '../../../src/ui/leaderboard-view.js'

registerPanel({
  id: 'leaderboard',
  title: 'Leaderboard',
  order: 700,
  // Keep the list still while the owner is choosing an entry.
  refresh: 0,
  data({ file }) {
    // The shared store can only serve an admin handler for that same database.
    if (!file || file !== dataFile) return { entries: null }
    try {
      const entries = listEntries().map(
        ({ id, circuitId, board, nickname, ms, gearbox, input, at, hidden }) => ({
          id,
          circuitId,
          board,
          nickname,
          lap: lapTime(ms),
          gearbox,
          input,
          at,
          hidden,
        }),
      )
      return { entries }
    } catch {
      return { entries: null }
    }
  },
})
