import './rankings.css'
import { cleanName, escapeHtml, loadName, NAME_KEY, NAME_MAX, saveName } from '../net/driver-name.js'
import { lapReporter, lapTracker } from '../net/leaderboard.js'
import { weekStart } from '../net/leaderboard-week.js'
import { defaultDifficulty } from '../race/difficulty.js'
import { rankPanel } from '../ui/leaderboard-panel.js'
import { boards, rankText } from '../ui/leaderboard-view.js'
import { defaultCircuit, getCircuit, legacyCircuitId } from '../circuits/registry.js'

const pendingPrefix = 'rgp1-board-pending-'

// Read-only hint for a return to the garage after a reload or rematch.
// Only the GP reporter can offer, retry, replace or clear a waiting lap.
function waiting(board, name, circuitId = defaultCircuit.id) {
  try {
    const prefix = circuitId === legacyCircuitId ? pendingPrefix : pendingPrefix + circuitId + '-'
    const lap = JSON.parse(localStorage.getItem(prefix + board))
    if (lap?.week === weekStart(Date.now()) && Number.isSafeInteger(lap.ms))
      return { state: name ? 'pending' : 'needs-name', ms: lap.ms }
  } catch {}
}

// Never prefill from a plate. Confirming a public name is a separate action
// from saving the car, joining a room or resuming a session.
function askName(slot, saved) {
  const previous = loadName()
  const form = document.createElement('form')
  form.innerHTML = `<label>Public GP driver name
    <input id="rank-name" aria-label="Public GP driver name" aria-describedby="rank-note" autocomplete="off" spellcheck="false" maxlength="${NAME_MAX * 2}" enterkeyhint="go"></label>
    <p id="rank-note">${previous ? 'Replace your GP name' : 'Save this name for GP'} and rank all waiting laps publicly. Your plate stays separate.</p>
    <p role="alert"></p>
    <button type="submit">Save &amp; rank</button><button type="button">Cancel</button>`
  const field = form.querySelector('input')
  const error = form.querySelector('[role=alert]')
  field.onkeydown = (event) => {
    // Let Enter submit the form before the garage shortcut blurs the field.
    if (event.key === 'Enter') event.stopPropagation()
  }
  form.querySelector('[type=button]').onclick = () => {
    form.remove()
    slot.querySelector('[data-a="board-name"]')?.focus()
  }
  form.onsubmit = (event) => {
    event.preventDefault()
    const name = cleanName(field.value)
    if (!name) {
      error.textContent = 'Use 2–16 letters, numbers or spaces and keep it friendly.'
      field.focus()
    } else if (loadName() !== previous) {
      error.textContent = 'Your GP name changed in another tab. Cancel and check it first.'
    } else if (!saveName(name)) {
      error.textContent = 'Allow site storage to save your GP name and rank laps.'
    } else {
      form.remove()
      saved()
    }
  }
  slot.append(form)
  field.focus()
}

export function rankings(app, { device, driving, notify, signal }) {
  let circuitId = defaultCircuit.id
  let reports = lapReporter(changed)
  let board, tracker, seat, finished
  let invalid = ''

  function begin(state, you) {
    const nextCircuit = getCircuit(state.circuitId ?? defaultCircuit.id)
    if (circuitId !== nextCircuit.id) {
      circuitId = nextCircuit.id
      reports = lapReporter(changed, Date.now, circuitId)
    }
    board = state.difficulty
    seat = you
    finished = null
    invalid = ''
    reports.begin()
    tracker = lapTracker()
    // Track Day seats are assigned before the first packet. There is no
    // mid-race joining. Even a first packet containing a finish is eligible.
    tracker.bind({ id: seat })
  }

  function record(state) {
    const car = state.cars.find((item) => item.id === seat)
    if (!car || car.bot || !boards.includes(state.difficulty)) return
    finished = state.done ? car : null
    // The marker survives later invalid laps. Only use last and the current
    // invalid flag for feedback, never to decide which crossing to offer.
    const completed = car.finish ? car.lap : car.lap - 1
    const previous = invalid
    invalid = car.invalid
      ? 'This lap is invalid.'
      : car.last && completed > (car.validLap?.number ?? 0)
        ? 'Last lap invalid.'
        : ''
    if (invalid !== previous) paint()
    // A lap can cross just before the cutoff in the same tick that
    // retires the driver. The marker still belongs to the completed lap.
    if (!car.validLap) return
    const time = tracker.take(state, car)
    if (time) reports.offer(state.difficulty, time, { manual: false, input: device() })
  }

  function changed(which) {
    if (signal.aborted) return
    paint()
    if (which !== board || !driving()) return
    const outcome = reports.outcome(which)
    if (outcome.state === 'ranked' && outcome.result.rank) notify(rankText(outcome.result))
    if (outcome.state === 'needs-name') notify('Valid lap · Open the race menu to rank it')
    if (outcome.state === 'offline') notify('Lap saved · Retry in the race menu')
  }

  function paint() {
    const panel = app.querySelector('.lap-ranking')
    if (!panel) return
    const name = loadName()
    const publicName = name
      ? `Valid laps rank publicly as <bdi>${escapeHtml(name)}</bdi> on the GP leaderboard.`
      : 'Choose a public GP driver name to rank valid laps. Your plate stays in the room.'
    let html = `<p>${publicName}</p>`
    const inSession = !!panel.closest('.sheet')
    if (inSession && invalid && (!finished || finished.validLap))
      html += `<p>${invalid} Stay on track and avoid recovery to rank a lap.</p>`
    // A previous race can still have a lap waiting on the same board.
    // Explain this result independently of those pending submissions.
    if (inSession && finished) html += rankPanel(null, board, finished)
    let needsName = false
    let target = board
    for (const key of boards) {
      const outcome = reports.outcome(key) || waiting(key, name, circuitId)
      if (outcome) target ??= key
      needsName ||= outcome?.state === 'needs-name'
      html += rankPanel(outcome, key)
    }
    if (!name && !needsName) html += '<button data-a="board-name">Rank lap</button>'
    html += `<a href="/leaderboard?board=${boards.includes(target) ? target : defaultDifficulty}&amp;circuit=${encodeURIComponent(circuitId)}" target="_blank" rel="noopener noreferrer">GP leaderboard ↗</a>`
    panel.innerHTML = html
  }

  function retry() {
    void reports.retry()
    paint()
  }

  app.addEventListener(
    'click',
    (event) => {
      const button = event.target.closest('.lap-ranking [data-a]')
      if (!button) return
      if (button.dataset.a === 'board-retry') retry()
      if (button.dataset.a === 'board-name') askName(button.closest('.lap-ranking').parentElement, retry)
    },
    { signal },
  )
  window.addEventListener(
    'storage',
    ({ key }) => {
      if (!key || key === NAME_KEY || key.startsWith(pendingPrefix)) paint()
    },
    { signal },
  )
  return { begin, record, paint }
}
