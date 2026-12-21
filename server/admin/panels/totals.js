import { registerPanel } from '../registry.js'
import { countPlayers } from '../../player-count.js'
import { raceSummary } from '../../race-count.js'

// The same functions print `npm run player-count` and `npm run race-count`,
// so the panel and the CLIs always agree.
registerPanel({
  id: 'totals',
  title: 'Recorded totals',
  order: 100,
  refresh: 60,
  data: ({ read, stats }) => ({
    players: read(countPlayers),
    races: read(raceSummary),
    dailySince: stats.since,
  }),
})
