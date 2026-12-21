const PAGE = 10
const boards = { beginner: 'Beginner', intermediate: 'Intermediate', hard: 'Hard' }
const label = (text) => text[0].toUpperCase() + text.slice(1)

export function render(body, { entries }, kit, state, refresh) {
  const { h, fmt } = kit
  const retry = () =>
    h('button', { type: 'button', class: 'ghost', text: 'Refresh entries', onclick: refresh })
  if (!entries) {
    body.append(kit.note('The leaderboard is unavailable. Try again later.'), retry())
    return
  }
  if (!entries.length) {
    body.append(kit.note('No laps have been submitted yet.'), retry())
    return
  }

  state.board ??= ''
  state.circuitId ??= ''
  state.visibility ??= 'all'
  state.search ??= ''
  state.start ??= 0
  function filter(key, value) {
    state[key] = value
    state.start = 0
    draw()
  }
  const filters = h(
    'div',
    { class: 'lap-filters' },
    h(
      'select',
      { 'aria-label': 'Circuit', onchange: (e) => filter('circuitId', e.target.value) },
      ['', ...new Set(entries.map((entry) => entry.circuitId))].map((value) =>
        h('option', { value, text: value || 'All circuits', selected: value === state.circuitId }),
      ),
    ),
    h(
      'select',
      { 'aria-label': 'Difficulty', onchange: (e) => filter('board', e.target.value) },
      Object.entries({ '': 'All difficulties', ...boards }).map(([value, text]) =>
        h('option', { value, text, selected: value === state.board }),
      ),
    ),
    kit.choice({
      label: 'Visibility',
      options: ['all', 'visible', 'hidden'].map((value) => ({ value, label: label(value) })),
      value: state.visibility,
      onChange: (value) => filter('visibility', value),
    }),
    h('input', {
      type: 'search',
      value: state.search,
      placeholder: 'Driver or entry ID',
      'aria-label': 'Find a driver or entry ID',
      oninput: (e) => filter('search', e.target.value),
    }),
  )
  const list = h('ul', { class: 'lap-list', 'aria-label': 'All-time best laps' })
  const summary = h('p', { role: 'status', tabindex: '-1' })
  const previous = h('button', {
    type: 'button',
    class: 'ghost',
    text: 'Previous',
    onclick: () => move(-PAGE),
  })
  const next = h('button', { type: 'button', class: 'ghost', text: 'Next', onclick: () => move(PAGE) })
  const pages = h('div', { class: 'lap-pages' }, previous, next)
  function move(delta) {
    state.start += delta
    draw()
    if (delta > 0 ? next.disabled : previous.disabled) summary.focus()
  }

  async function change(entry, button) {
    if (body.getAttribute('aria-busy') === 'true') return
    body.setAttribute('aria-busy', 'true')
    button.disabled = true
    const hidden = !entry.hidden
    button.textContent = hidden ? 'Hiding…' : 'Restoring…'
    try {
      const response = await fetch('/admin/api/leaderboard/visibility', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: entry.id, hidden }),
      })
      if (response.status === 401) return location.assign('/admin')
      if (response.status !== 204) throw Error()
      entry.hidden = hidden
      draw(`${hidden ? 'Hidden' : 'Restored'} · ${entry.nickname} · ${boards[entry.board]}. `)
      if (document.activeElement === document.body) {
        const target = [...list.querySelectorAll('button')].find((item) => item.value === entry.id) ?? summary
        target.focus()
      }
    } catch {
      // The write may have succeeded even if its response was lost.
      const error = h(
        'p',
        { class: 'error', role: 'alert' },
        'Couldn’t confirm the change. Check visibility again.',
      )
      const check = retry()
      body.replaceChildren(error, check)
      check.focus()
    } finally {
      body.setAttribute('aria-busy', 'false')
    }
  }

  function row(entry) {
    const { id, circuitId, board, nickname, lap, gearbox, input, at, hidden } = entry
    const action = hidden ? 'Restore' : 'Hide'
    return h(
      'li',
      { class: 'lap-entry' },
      h('div', { class: 'lap-driver' }, h('bdi', { text: nickname }), h('small', { text: id })),
      h(
        'div',
        { class: 'lap-board' },
        boards[board],
        h('small', { text: `${circuitId} · ${label(gearbox)} · ${label(input)}` }),
      ),
      h('div', { class: 'lap-best' }, h('strong', { text: lap }), h('small', { text: kit.localTime(at) })),
      h(
        'div',
        { class: 'lap-action' },
        h('span', { class: hidden ? 'lap-hidden' : 'lap-visible', text: hidden ? 'Hidden' : 'Visible' }),
        h('button', {
          type: 'button',
          class: 'ghost',
          text: action,
          'aria-label': `${action} ${nickname}, ${boards[board]}, entry ${id}`,
          value: id,
          onclick: (e) => change(entry, e.currentTarget),
        }),
      ),
    )
  }

  function draw(message = '') {
    const query = state.search.trim().toLowerCase()
    const matches = entries.filter(
      (e) =>
        (!state.board || e.board === state.board) &&
        (!state.circuitId || e.circuitId === state.circuitId) &&
        (state.visibility === 'all' || e.hidden === (state.visibility === 'hidden')) &&
        (!query || e.nickname.toLowerCase().includes(query) || e.id.includes(query)),
    )
    const total = matches.length
    const start = Math.min(state.start, PAGE * Math.max(0, Math.ceil(total / PAGE) - 1))
    state.start = start
    const end = Math.min(start + PAGE, total)
    pages.hidden = total <= PAGE
    previous.disabled = start === 0
    next.disabled = end === total
    const range = total > PAGE ? `${fmt(start + 1)}–${fmt(end)} of ` : ''
    summary.textContent =
      message +
      (total ? `${range}${fmt(total)} ${total === 1 ? 'entry' : 'entries'}` : 'No matching entries.')
    list.replaceChildren(...matches.slice(start, end).map(row))
  }

  body.append(
    kit.note(
      'Each entry shows the all-time best. Hide removes it from All time and This week on that difficulty.',
    ),
    filters,
    h('div', { class: 'lap-summary' }, summary, pages),
    list,
  )
  draw()
}
