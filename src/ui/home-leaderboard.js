// Home shows only public places, never the extra personal row.
import { boardName, escape, lapTime, periodName } from './leaderboard-view.js'

export function homeRows(view, circuitName = 'Sepang') {
  if (view === undefined) return 'Loading lap times…'
  if (!Array.isArray(view?.entries)) return 'Lap times unavailable right now.'
  if (!view.entries.length)
    return `<div class="home-empty"><strong>No ranked laps yet</strong><span>Set the first time at ${escape(circuitName)}.</span></div>`
  return view.entries
    .slice(0, 3)
    .map(
      ({ rank, nickname, ms }) =>
        `<div class="home-lap"><b>${escape(rank)}</b><span dir="auto">${escape(nickname)}</span><strong>${lapTime(ms)}</strong></div>`,
    )
    .join('')
}

export function homeLeaderboard({ board, view }, chevron, circuitName = 'Sepang') {
  return `<aside class="home-board" aria-labelledby="home-board-title">
    <div class="home-scope"><h2 id="home-board-title">Leaderboard</h2><span>${boardName(board)} · ${periodName.all}</span></div>
    <div class="home-laps" aria-live="polite">${homeRows(view, circuitName)}</div>
    <button data-a="leaderboard">View full leaderboard${chevron}</button>
  </aside>`
}
