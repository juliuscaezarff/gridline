// Only shown on results, pause or the board, never while driving.
import { boardName, lapTime, rankText } from './leaderboard-view.js'

export function rankPanel(outcome, board, finishedCar) {
  const name = boardName(board)
  if (!outcome && finishedCar && !finishedCar.validLap && !finishedCar.qualifying?.time)
    return `<p>No valid lap for the ${name} leaderboard. Stay within track limits for a full lap without using Recover.</p>`
  if (!outcome) return ''
  const time = `<b>${lapTime(outcome.ms)}</b>`
  const result = outcome.result
  switch (outcome.state) {
    case 'sending':
      return `<p>Ranking your ${time} lap on ${name}…</p>`
    case 'needs-name':
      return `<p>Choose a driver name to rank your ${time} lap on ${name}.</p><button class="board-retry" data-a="board-name">Rank lap</button>`
    case 'pending':
      return `<p>Your ${time} lap on ${name} is waiting to be ranked.</p><button class="board-retry" data-a="board-retry">Try again</button>`
    case 'cleared':
      return `<p>No pending lap for ${name} this week on this device. Check the leaderboard or set another valid lap.</p>`
    case 'unchanged':
      return `<p>Your ${name} best this week is still ${time}. Only a faster lap updates it.</p>`
    case 'ranked':
      if (result?.rank == null) return `<p>Lap saved · ${time}</p>`
      if (result.improved) return `<p><strong>New personal best</strong> ${time} · ${rankText(result)}</p>`
      if (result.week?.improved)
        return `<p><strong>Best lap this week</strong> ${time} · ${rankText(result)}</p>`
      return `<p>Your ${name} best ${lapTime(result.best)} · ${rankText(result)}</p>`
    case 'rejected':
      return `<p>This ${time} lap can’t be ranked.</p>`
    case 'offline':
      return `<p>Leaderboard unavailable. Your ${time} lap is saved on this device.</p><button class="board-retry" data-a="board-retry">Try again</button>`
    case 'storage':
      return '<p>Ranking laps needs site storage in this browser.</p>'
  }
  return ''
}
