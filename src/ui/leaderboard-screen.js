// In-game Leaderboard screen. Loaded on demand from the main menu.
import { boardName, boardTable, boards, periodName, unavailable, weekLabel } from './leaderboard-view.js'
import { rankPanel } from './leaderboard-panel.js'

const tabs = (label, items, current) =>
  `<div class="board-tabs" data-pad-choice role="group" aria-label="${label}">${items
    .map(([id, text]) => `<button data-a="lb-${id}" aria-pressed="${id === current}">${text}</button>`)
    .join('')}</div>`

export function rows({ board, period, view }) {
  if (view === undefined) return '<p class="lb-empty" role="status">Loading lap times…</p>'
  if (!view) return unavailable
  const meta = `${view.total} ranked driver${view.total === 1 ? '' : 's'}${period === 'week' ? ' · ' + weekLabel(Date.parse(view.week)) : ''}`
  return `<p class="board-meta">${meta}</p>${boardTable({ ...view, board, period })}`
}

export function own(board, outcome) {
  if (
    outcome &&
    ['needs-name', 'pending', 'cleared', 'offline', 'storage', 'sending'].includes(outcome.state)
  )
    return rankPanel(outcome, board)
  return '<p class="board-hint">Your best valid laps appear here under your driver name. Change it in the Garage.</p>'
}

export function render({ board, period, view, outcome, circuitId = 'sepang' }) {
  return {
    header: `<h1>Leaderboard</h1>${tabs(
      'Difficulty',
      boards.map((b) => [b, boardName(b)]),
      board,
    )}${tabs(
      'Period',
      Object.entries(periodName).map(([p, text]) => [p, text]),
      period,
    )}`,
    body: `<div id="board-rows">${rows({ board, period, view })}</div>
      <div id="board-own">${own(board, outcome)}</div>
      <p class="board-share"><a href="/leaderboard?board=${board}&amp;period=${period}&amp;circuit=${encodeURIComponent(circuitId)}" target="_blank" rel="noopener">Open the shareable leaderboard</a></p>`,
  }
}
