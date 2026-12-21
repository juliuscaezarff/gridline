// Leaderboard markup shared by the server-rendered /leaderboard page and the
// in-game screen. Pure strings, no DOM. Every nickname is escaped on output.
// Board names match src/race/difficulty.js (checked by the unit tests). The
// public page imports this file, so it stays free of game modules.
const names = { beginner: 'Beginner', intermediate: 'Intermediate', hard: 'Hard' }
export const boards = Object.keys(names)
export const boardName = (board) => (Object.hasOwn(names, board) ? names[board] : '')
export const periodName = { all: 'All time', week: 'This week' }
const tags = {
  automatic: 'Automatic',
  manual: 'Manual',
  keyboard: 'Keyboard',
  controller: 'Controller',
  touch: 'Touch',
}
const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')

export const escape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )

export function lapTime(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '–:––.–––'
  const whole = Math.round(ms)
  return (
    Math.floor(whole / 60000) +
    ':' +
    String(Math.floor(whole / 1000) % 60).padStart(2, '0') +
    '.' +
    String(whole % 1000).padStart(3, '0')
  )
}

// '2026-12-16' → '16 Dec'. Dates are UTC days.
export function dayLabel(iso) {
  const [, month, day] = /^\d{4}-(\d{2})-(\d{2})$/.exec(iso) ?? []
  return month ? `${Number(day)} ${months[Number(month) - 1]}` : ''
}

export function weekLabel(week) {
  const start = new Date(week)
  return `Since Monday ${start.getUTCDate()} ${months[start.getUTCMonth()]}, 00:00 UTC`
}

function row(entry, mine) {
  const name = escape(entry.nickname)
  const detail = [tags[entry.gearbox], tags[entry.input]].filter(Boolean).join(' · ')
  return `<tr${mine ? ' class="you" aria-current="true"' : ''}>
    <td class="lb-pos">${entry.rank ?? '–'}</td>
    <th scope="row" class="lb-name"><span dir="auto">${name}</span>${mine ? '<b>You</b>' : ''}<small>${detail}</small></th>
    <td class="lb-time">${lapTime(entry.ms)}</td>
    <td class="lb-date">${dayLabel(entry.date)}</td>
  </tr>`
}

// The top rows, with the viewer's own row highlighted or added below.
export function boardTable({ board, period, entries = [], you = null }) {
  const label = `${boardName(board)} lap times, ${periodName[period].toLowerCase()}`
  const own = you && entries.find((e) => e.rank === you.rank && e.ms === you.ms)
  const extra = you && !own ? `<tbody class="lb-own">${row(you, true)}</tbody>` : ''
  if (!entries.length && !extra)
    return `<p class="lb-empty">No ranked laps ${period === 'week' ? 'this week' : 'yet'}. Set the first ${boardName(board)} time.</p>`
  return `<table class="lb-table">
    <caption class="lb-caption">${label}</caption>
    <thead><tr><th scope="col" class="lb-pos">Pos</th><th scope="col">Driver</th><th scope="col" class="lb-time">Lap</th><th scope="col" class="lb-date">Date</th></tr></thead>
    <tbody>${entries.map((e) => row(e, e === own)).join('')}</tbody>${extra}
  </table>`
}

export const unavailable =
  '<p class="lb-empty" role="status">The leaderboard is unavailable right now. Try again later.</p>'

// A rank sentence for the results screen, the pause menu and the toast.
export function rankText(result) {
  if (!result || result.rank == null) return ''
  // Non-breaking spaces keep each phrase on one line on a phone.
  const week = result.week?.rank ? ` · P${result.week.rank}\u00a0this\u00a0week` : ''
  return `P${result.rank}\u00a0on\u00a0${boardName(result.board)}${week}`
}
