import { registerPanel } from '../registry.js'

const DAY = 86400000
export const metrics = [
  'players',
  'races.solo',
  'races.online',
  'races.solo-finish',
  'races.online-finish',
  'races.practice',
]

// Raw half-hour slots: the browser groups them into its own calendar days.
// 32 UTC days cover the last 30 local days in every timezone.
registerPanel({
  id: 'trends',
  title: 'Daily trends',
  order: 200,
  refresh: 300,
  data: ({ stats, now }) => ({ now, since: stats.since, series: stats.series(metrics, now - 32 * DAY, now) }),
})
