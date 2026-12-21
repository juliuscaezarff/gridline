import { registerPanel } from '../registry.js'
import { retentionSummary } from '../../retention.js'

registerPanel({
  id: 'retention',
  title: 'Retention',
  order: 150,
  refresh: 300,
  data: ({ read, stats, now }) => read((db) => retentionSummary(db, stats, now)),
})
