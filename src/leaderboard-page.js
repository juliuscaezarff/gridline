// The public page is complete without this script. It only adds the
// viewer's own position, using the token this browser already holds.
import { boardTable } from './ui/leaderboard-view.js'

const section = document.getElementById('board')
let secret = null
try {
  secret = localStorage.getItem('rgp1-leaderboard-token')
} catch {}
if (section && /^[0-9a-f]{32}$/.test(secret || '')) {
  const { board, period, circuit } = section.dataset
  fetch(
    `/api/leaderboard?board=${board}&period=${period}&circuit=${encodeURIComponent(circuit || 'sepang')}`,
    {
      headers: { 'X-Leaderboard-Token': secret },
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(8000),
    },
  )
    .then((response) => (response.ok ? response.json() : null))
    .then((view) => {
      if (!view?.you) return
      const table = section.querySelector('.lb-table, .lb-empty')
      if (table) table.outerHTML = boardTable(view)
      section.querySelector('#own').textContent = `You are P${view.you.rank} of ${view.total}.`
    })
    .catch(() => {})
}
