// Only preloaded in the isolated test server. Move the clock one millisecond
// over midnight in India just after the ordinary race trend is recorded.
import { stats } from '../../server/stats.js'

const before = Date.parse('2026-12-16T18:29:59.999Z')
let clock = before
Date.now = () => clock
const store = stats()
const bump = store.bump.bind(store)
store.bump = (metric, ...args) => {
  const saved = bump(metric, ...args)
  if (metric.startsWith('races.')) clock = before + 1
  return saved
}
