// Helpers every admin panel receives as `kit`. Plain DOM and inline SVG, no
// dependencies. The page's CSP forbids inline style attributes, so set styles
// through classes or `node.style` only.
export { byDay, coverage, dayKey, isPeak, lastDays, observedStart } from './days.js'

const SVG = 'http://www.w3.org/2000/svg'
export const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone

function build(node, props, children) {
  for (const [name, value] of Object.entries(props ?? {})) {
    if (value == null || value === false) continue
    if (name === 'text') node.textContent = value
    else if (name.startsWith('on') && typeof value === 'function') node.addEventListener(name.slice(2), value)
    else node.setAttribute(name, value === true ? '' : String(value))
  }
  node.append(...children.flat(Infinity).filter((child) => child != null && child !== false))
  return node
}
// h('p', { class: 'note', text: 'Hi' }) or h('ul', null, h('li', null, 'One'))
export const h = (tag, props, ...children) => build(document.createElement(tag), props, children)
export const svg = (tag, props, ...children) => build(document.createElementNS(SVG, tag), props, children)

const numbers = new Intl.NumberFormat()
export const fmt = (n) => (n == null ? '—' : numbers.format(n))
const clock = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
export const localTime = (ms) => clock.format(ms)
// The CLI's spelling: `2026-12-16 05:02:11 UTC`.
export const utcTime = (ms) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ') + ' UTC'
const calendar = (options) => new Intl.DateTimeFormat(undefined, { timeZone: 'UTC', ...options })
const shortDay = calendar({ day: 'numeric', month: 'short' })
const longDay = calendar({ weekday: 'short', day: 'numeric', month: 'short' })
const day = (key) => Date.UTC(...key.split('-').map((v, i) => Number(v) - (i === 1 ? 1 : 0)))
// Labels for a `YYYY-MM-DD` calendar day from dayKey().
export const dayShort = (key) => shortDay.format(day(key))
export const dayLong = (key) => longDay.format(day(key))

const fullDay = calendar({ day: 'numeric', month: 'short', year: 'numeric' })
export const dayFull = (key) => fullDay.format(day(key))
const hours = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
export const time = (ms) => hours.format(ms)

export function period(days) {
  const first = days.find((d) => d.tracked)
  if (!first) return 'Tracking start unknown'
  const last = days.at(-1)
  const date = first.key.slice(0, 4) === last.key.slice(0, 4) ? dayShort : dayFull
  const from = first.from == null ? '' : ' ' + time(first.from)
  if (first === last) return dayFull(first.key) + (from ? from + '–' : ' to ') + time(last.to)
  return date(first.key) + from + ' – ' + dayFull(last.key) + ' ' + time(last.to)
}

export function dayStatus(d) {
  if (!d.tracked) return 'Not tracked'
  if (!d.partial) return ''
  if (d.from != null && d.to != null) return `Partial · ${time(d.from)}–${time(d.to)}`
  if (d.from != null) return 'Partial · from ' + time(d.from)
  if (d.to != null) return 'Partial · to ' + time(d.to)
  return 'Partial day'
}

export const note = (text) => h('p', { class: 'note', text })

// A row of headline numbers: [{ id, label, value, detail }]. `value` is a
// number; `detail` is text, a node or an array of lines.
export function tiles(items) {
  const list = h(
    'dl',
    { class: 'tiles' },
    items.map(({ id, label, value, detail }) =>
      h(
        'div',
        { class: 'tile', 'data-stat': id },
        h('dt', { text: label }),
        h('dd', { class: 'value', 'data-value': value ?? '', text: fmt(value) }),
        [detail ?? []].flat().map((line) => h('dd', { class: 'detail' }, line)),
      ),
    ),
  )
  // Keep the full formatted value. Scale longer counts within their cell.
  for (const value of list.querySelectorAll('.value')) {
    if (value.textContent.length > 5) value.style.setProperty('--characters', value.textContent.length)
  }
  return list
}

// A segmented choice such as 14 / 30 days. Calls onChange(value).
export function choice({ label, options, value, onChange }) {
  const group = h('div', { class: 'choice', role: 'group', 'aria-label': label })
  for (const option of options) {
    const button = h('button', {
      type: 'button',
      'aria-pressed': String(option.value === value),
      'data-value': option.value,
      text: option.label,
      onclick() {
        for (const b of group.children) b.setAttribute('aria-pressed', String(b === button))
        onChange(option.value)
      },
    })
    group.append(button)
  }
  return group
}

function niceScale(max) {
  if (max <= 0) return { top: 4, step: 1 }
  const raw = max / 4
  const magnitude = 10 ** Math.floor(Math.log10(raw))
  const step = Math.max(1, [1, 2, 5, 10].find((s) => s * magnitude >= raw) * magnitude)
  return { top: Math.ceil(max / step) * step, step }
}

// A rounded-top column segment, square at the bottom.
function column(x, y, width, height, round) {
  const r = round ? Math.min(4, width / 2, height) : 0
  const bottom = y + height
  return `M${x},${bottom}V${y + r}Q${x},${y} ${x + r},${y}H${x + width - r}Q${x + width},${y} ${x + width},${y + r}V${bottom}Z`
}

/**
 * Daily columns, stacked bottom to top in `series` order.
 * @param {{ label: string,
 *   series: { key: string, label: string, tone: string }[],
 *   days: { key: string, tracked: boolean, partial?: boolean, from?: number, to?: number, values: Record<string, number> }[] }} spec
 *   `days` is oldest first and ends today. `tone` picks the colour class
 *   (`solo`, `online`, `players`, `practice`); add one in admin.css for a new series.
 */
export function columns({ label, series, days }) {
  const total = (d) => series.reduce((sum, s) => sum + (d.values[s.key] ?? 0), 0)
  const describe = (d) => {
    const status = dayStatus(d)
    if (!d.tracked) return `${dayFull(d.key)}: not tracked`
    const parts =
      series.length > 1
        ? ` (${series.map((s) => `${fmt(d.values[s.key] ?? 0)} ${s.label.toLowerCase()}`).join(', ')})`
        : ''
    return `${dayFull(d.key)}${status ? ', ' + status : ''}: ${fmt(total(d))}${parts}`
  }
  const legend =
    series.length > 1 &&
    h(
      'ul',
      { class: 'legend' },
      series.map((s) =>
        h('li', null, h('span', { class: `swatch tone-${s.tone}`, 'aria-hidden': 'true' }), s.label),
      ),
    )
  const tip = h('div', { class: 'tip', 'aria-hidden': 'true', hidden: true })
  // The drawing can resize independently of the focusable day targets.
  const drawing = svg('g', { 'aria-hidden': 'true' })
  const chart = svg('svg', { class: 'chart', role: 'group', 'aria-label': label }, drawing)
  const plot = h('div', { class: 'plot' }, chart, tip)
  const rows = [...days].reverse().map((d) =>
    h(
      'tr',
      { 'data-day': d.key },
      h('th', { scope: 'row' }, dayFull(d.key), dayStatus(d) && h('small', { text: dayStatus(d) })),
      series.map((s) => h('td', { text: d.tracked ? fmt(d.values[s.key] ?? 0) : '—' })),
      series.length > 1 && h('td', { text: d.tracked ? fmt(total(d)) : '—' }),
    ),
  )
  const table = h(
    'details',
    { class: 'table-view' },
    h('summary', { text: 'By day', 'aria-label': 'By day · ' + label }),
    h(
      'div',
      { class: 'day-scroll', tabindex: 0, role: 'region', 'aria-label': label },
      h(
        'table',
        null,
        h('caption', { class: 'visually-hidden', text: label }),
        h(
          'thead',
          null,
          h(
            'tr',
            null,
            h('th', { scope: 'col', text: 'Day' }),
            series.map((s) => h('th', { scope: 'col', text: s.label })),
            series.length > 1 && h('th', { scope: 'col', text: 'Total' }),
          ),
        ),
        h('tbody', null, rows),
      ),
    ),
  )
  const figure = h('figure', { class: 'columns', 'aria-label': label }, legend, plot, table)

  let width = 0
  let active = -1
  function show(i) {
    const d = days[i]
    active = i
    if (!width) return
    for (const hit of hits) hit.classList.toggle('active', hit === hits[i])
    const rows = d.tracked
      ? series.map((s) =>
          h(
            'span',
            { class: 'tip-row' },
            h('span', { class: `swatch tone-${s.tone}` }),
            `${s.label} `,
            h('b', { text: fmt(d.values[s.key] ?? 0) }),
          ),
        )
      : [h('span', { class: 'tip-row', text: 'Not tracked' })]
    if (d.tracked && series.length > 1)
      rows.push(h('span', { class: 'tip-row' }, 'Total ', h('b', { text: fmt(total(d)) })))
    tip.replaceChildren(
      h('strong', { text: dayFull(d.key) }),
      d.tracked && d.partial ? dayStatus(d) : '',
      ...rows,
    )
    tip.hidden = false
    document.addEventListener('keydown', dismiss)
    const box = hits[i].getBBox()
    // Keep the selected bar visible, even at the ends of the axis.
    const left = box.x + box.width / 2 > width / 2 ? box.x - tip.offsetWidth - 8 : box.x + box.width + 8
    tip.style.left = `${Math.max(0, Math.min(left, width - tip.offsetWidth))}px`
  }
  function hide() {
    document.removeEventListener('keydown', dismiss)
    active = -1
    tip.hidden = true
    for (const hit of plot.querySelectorAll('.hit.active')) hit.classList.remove('active')
  }
  function dismiss(event) {
    if (event.key === 'Escape') hide()
  }

  function render() {
    const height = width < 480 ? 194 : 212
    const max = Math.max(0, ...days.filter((d) => d.tracked).map(total))
    const { top, step } = niceScale(max)
    const ticks = Array.from({ length: top / step + 1 }, (_, i) => i * step)
    const left = 12 + 8 * fmt(top).length
    const right = 4
    const above = 20
    const below = 36
    const plotWidth = Math.max(1, width - left - right)
    const plotHeight = height - above - below
    const band = plotWidth / days.length
    const barWidth = Math.min(24, band * 0.68)
    const y = (v) => above + plotHeight - (v / top) * plotHeight
    chart.setAttribute('width', width)
    chart.setAttribute('height', height)
    drawing.replaceChildren()
    for (const t of ticks) {
      drawing.append(
        svg('line', { class: t ? 'grid' : 'base', x1: left, x2: width - right, y1: y(t), y2: y(t) }),
      )
      drawing.append(svg('text', { class: 'tick', x: left - 6, y: y(t), text: fmt(t) }))
    }
    // Missing days can occur anywhere in the range, including between saved days.
    for (let i = 0; i < days.length; i++) {
      if (days[i].tracked) continue
      const start = i
      while (i + 1 < days.length && !days[i + 1].tracked) i++
      const span = band * (i - start + 1)
      const x = left + start * band
      drawing.append(svg('rect', { class: 'untracked', x, y: above, width: span, height: plotHeight }))
      if (span > 86)
        drawing.append(
          svg('text', {
            class: 'untracked-label',
            x: x + span / 2,
            y: above + plotHeight / 2,
            text: 'Not tracked',
          }),
        )
    }
    // Space date labels independently of the number of columns. Keep both
    // endpoints and align them inside the axis instead of clipping the last one.
    const labels = Math.min(days.length, Math.max(2, Math.floor(plotWidth / 66)))
    for (let n = 0; n < labels; n++) {
      const i = Math.round(((days.length - 1) * n) / Math.max(1, labels - 1))
      const first = n === 0 && band < 56
      const last = n === labels - 1 && band < 56
      drawing.append(
        svg('text', {
          class: 'xtick',
          x: first ? left : last ? width - right : left + band * (i + 0.5),
          'text-anchor': first ? 'start' : last ? 'end' : 'middle',
          y: height - 5,
          text: dayShort(days[i].key),
        }),
      )
    }
    days.forEach((d, i) => {
      const x = left + band * i + (band - barWidth) / 2
      const center = left + band * (i + 0.5)
      const hit = hits[i]
      hit.setAttribute('x', left + band * i)
      hit.setAttribute('width', band)
      hit.setAttribute('y', above)
      hit.setAttribute('height', plotHeight)
      if (d.tracked) {
        if (d.partial) {
          const r = Math.min(4, band * 0.45)
          const cy = y(0) + 8
          drawing.append(
            svg('path', {
              class: 'partial-day',
              d: `M${center} ${cy - r}l${r} ${r} -${r} ${r} -${r} -${r}Z`,
            }),
          )
        }
        if (!total(d))
          drawing.append(
            svg('circle', { class: 'zero', cx: center, cy: y(0) - 5, r: Math.min(2.5, band / 3) }),
          )
        const drawn = series.filter((s) => (d.values[s.key] ?? 0) > 0)
        let base = 0
        drawn.forEach((s, j) => {
          const value = d.values[s.key]
          const bottom = y(base) - (j ? Math.min(1.5, ((value / top) * plotHeight) / 3) : 0)
          const peak = y(base + value)
          base += value
          drawing.append(
            svg('path', {
              class: `bar tone-${s.tone}`,
              d: column(
                x,
                Math.min(peak, bottom - 1),
                barWidth,
                Math.max(1, bottom - peak),
                j === drawn.length - 1,
              ),
            }),
          )
        })
      }
    })
    const today = days.at(-1)
    if (today?.tracked && total(today))
      drawing.append(
        svg('text', {
          class: 'cap',
          x: width - right - Math.max(band / 2, 4 * fmt(total(today)).length + 1),
          y: y(total(today)) - 6,
          text: fmt(total(today)),
        }),
      )
    if (active >= 0) show(active)
  }

  const hits = days.map((d, i) => {
    const hit = svg('rect', {
      class: 'hit',
      // One tab stop per chart; arrow keys move between days.
      tabindex: i === days.length - 1 ? 0 : -1,
      role: 'img',
      'aria-label': describe(d),
      'data-index': i,
      'data-day': d.key,
      'data-total': d.tracked ? total(d) : 'untracked',
    })
    // Hover is for a mouse. A tap or keyboard focus shows the day until
    // another day, a tap elsewhere or a blur replaces it. Touch also sends
    // pointerleave as the finger lifts, so it must not hide the tooltip.
    hit.addEventListener('pointerenter', (event) => event.pointerType === 'mouse' && show(i))
    hit.addEventListener('focus', () => {
      for (const node of hits) node.setAttribute('tabindex', node === hit ? 0 : -1)
      show(i)
    })
    hit.addEventListener('click', () => show(i))
    hit.addEventListener('blur', hide)
    chart.append(hit)
    return hit
  })
  chart.addEventListener('pointerleave', (event) => {
    if (event.pointerType !== 'mouse') return
    const focused = hits.indexOf(document.activeElement)
    if (focused >= 0) show(focused)
    else hide()
  })
  chart.addEventListener('keydown', (event) => {
    const from = hits.indexOf(document.activeElement)
    const to = { ArrowLeft: from - 1, ArrowRight: from + 1, Home: 0, End: hits.length - 1 }[event.key]
    if (from < 0 || to === undefined || !hits[to]) return
    event.preventDefault()
    hits[to].focus()
  })

  // Some mobile browsers never move focus off an SVG shape, so a tap
  // elsewhere hides the tooltip explicitly.
  function outside(event) {
    if (!figure.isConnected) return document.removeEventListener('pointerdown', outside)
    if (active >= 0 && !plot.contains(event.target)) hide()
  }
  document.addEventListener('pointerdown', outside)
  const observer = new ResizeObserver(() => {
    if (!figure.isConnected) {
      hide()
      document.removeEventListener('pointerdown', outside)
      return observer.disconnect()
    }
    const next = Math.round(plot.clientWidth)
    if (next && next !== width) {
      width = next
      render()
    }
  })
  observer.observe(plot)
  return figure
}
