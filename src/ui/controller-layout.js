// The browser maps positions. Only the lettering printed on those positions
// varies. Never use a layout name to choose an input or a driving profile.
export const layouts = { auto: 'Auto-detect', playstation: 'PlayStation', xbox: 'Xbox / EvoFox' }

const playstation = {
  clutch: 'Cross',
  back: 'Circle',
  recover: 'Square',
  mirror: 'Triangle',
  down: 'L1',
  up: 'R1',
  brake: 'L2',
  gas: 'R2',
  menu: 'Options',
}
const xbox = {
  clutch: 'A',
  back: 'B',
  recover: 'X',
  mirror: 'Y',
  down: 'LB',
  up: 'RB',
  brake: 'LT',
  gas: 'RT',
  menu: 'Menu / Start',
}
const both = Object.fromEntries(
  Object.keys(playstation).map((key) => [key, playstation[key] + ' / ' + xbox[key]]),
)
function labels(pad, hold) {
  return {
    ...pad,
    hold,
    shortcut: pad.menu,
    steer: 'Left stick',
    launch: hold + ' + ' + pad.gas,
    shifts: pad.down + ' / ' + pad.up,
  }
}
export const buttons = {
  playstation: labels(playstation, 'Cross ×'),
  xbox: labels(xbox, 'A'),
  both: {
    ...both,
    // Keep one name per layout beside the action on small menu headers.
    shortcut: 'Menu / Options',
    steer: 'Left stick',
    hold: 'Cross × / A',
    launch: 'Cross + R2 or A + RT',
    shifts: 'L1 / R1 or LB / RB',
  },
}
// The amber grid action has room for a single keycap per physical control.
const compact = { ...buttons.both, clutch: 'Cross/A', hold: 'Cross/A', gas: 'R2/RT' }

// Only the active standard pad from controls.js reaches this function.
// A generic "Wireless Controller" alone is not enough to infer Sony.
export function detectLayout(id) {
  if (typeof id !== 'string') return 'both'
  if (/evo[\s-]*fox|\bx[\s-]*box/i.test(id)) return 'xbox'
  if (/dual[\s-]*(?:shock|sense)|play[\s-]*station|\bsony\b/i.test(id)) return 'playstation'
  // Match a vendor prefix or field, never a coincidental product number.
  const vendor = id.match(/(?:^|\b(?:vendor|vid)[:\s_-]*)(?:0x)?(054c|045e)(?:\b|_)/i)?.[1]
  if (vendor) return vendor.toLowerCase() === '054c' ? 'playstation' : 'xbox'
  // A named device is a stronger clue than its compatibility mode.
  return /\bx[\s-]*input/i.test(id) ? 'xbox' : 'both'
}

export function controllerLayout(saved) {
  let detected = null
  return {
    choice: Object.hasOwn(layouts, saved) ? saved : 'auto',
    get family() {
      return this.choice === 'auto' ? detected || 'both' : this.choice
    },
    get buttons() {
      return buttons[this.family]
    },
    get cockpit() {
      // Previewing a layout without hardware leaves keyboard and touch cues alone.
      if (!detected) return null
      return this.family === 'both' ? compact : this.buttons
    },
    // Retain only the family, including while an override is in effect.
    observe(device) {
      const next = device ? detectLayout(device.id) : null
      if (detected === next) return false
      // Race and Inspect descriptions follow connectivity even with an override.
      const connectionChanged = Boolean(next) !== Boolean(detected)
      detected = next
      return connectionChanged || this.choice === 'auto'
    },
  }
}

const symbols = {
  Cross: '<path d="M6 6l12 12M18 6 6 18" stroke="#95beff"/>',
  Circle: '<circle cx="12" cy="12" r="7" stroke="#ff807a"/>',
  Triangle: '<path d="M12 4 3 19h18z" stroke="#67ecc4"/>',
  Square: '<rect x="5" y="5" width="14" height="14" stroke="#ffabd5"/>',
}
const colors = { A: '#67ecc4', B: '#ff807a', X: '#95beff', Y: '#fec75c' }

export function face(name, compact = false) {
  return name
    .split(' / ')
    .map((key) =>
      symbols[key]
        ? `<svg class="pad-face" aria-hidden="true" viewBox="0 0 24 24" stroke-width="2.5" fill="none" stroke-linejoin="round">${symbols[key]}</svg>${compact ? '' : key}`
        : `<kbd class="pad-face" style="color:${colors[key]}">${key}</kbd>`,
    )
    .join(' / ')
}
