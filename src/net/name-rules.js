// Shared by both games. Keep browser storage and suggested names in the GP client.
export const NAME_MIN = 2
export const NAME_MAX = 16

// Letters and digits from any script, plus a space and - _ . '
// Combining marks, symbols, emoji, control, zero-width and direction
// characters are all rejected. Hangul fillers are letters that draw nothing.
const allowed = /^[\p{L}\p{N}][\p{L}\p{N} '._-]*$/u
const blank = /[ᅟᅠㅤﾠ]/u

// A small filter for obvious abuse. Roots in `anywhere` match inside a
// squashed copy of the name. Words in `whole` only match a complete word,
// so names such as Scunthorpe, Hancock, Dickson or Kshitij stay allowed.
const anywhere = [
  'nigger',
  'nigga',
  'faggot',
  'fagot',
  'fuck',
  'bitch',
  'whore',
  'retard',
  'dildo',
  'vagina',
  'hitler',
  'kkk',
  'motherf',
  'cocksuck',
  'blowjob',
  'jizz',
]
const whole = new Set([
  'fuk',
  'cunt',
  'shit',
  'shite',
  'cock',
  'dickhead',
  'piss',
  'twat',
  'wank',
  'wanker',
  'rape',
  'raper',
  'rapist',
  'pedo',
  'paedo',
  'pedophile',
  'nazi',
  'nazis',
  'anal',
  'anus',
  'sex',
  'porn',
  'slut',
  'fag',
  'fags',
  'kike',
  'spic',
  'chink',
  'coon',
  'tranny',
  'penis',
  'cum',
  'tits',
  'boobs',
  'ass',
  'arse',
  'asshole',
  'arsehole',
  'bastard',
  'bollocks',
  'prick',
  'nonce',
  'heil',
])
const leet = { 0: 'o', 1: 'i', 2: 'z', 3: 'e', 4: 'a', 5: 's', 6: 'g', 7: 't', 8: 'b', 9: 'g' }
const fold = (text) => text.toLowerCase().replace(/[0-9]/g, (d) => leet[d])

export function blocked(name) {
  // Split camelCase too, so BigShot is checked as "big" and "shot".
  const words = fold(name.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2'))
    .split(/[^\p{L}]+/u)
    .filter(Boolean)
  const squashed = words.join('')
  const single = squashed.replace(/(.)\1+/g, '$1')
  if (anywhere.some((root) => squashed.includes(root) || single.includes(root))) return true
  return (
    words.some((word) => whole.has(word) || whole.has(word.replace(/(.)\1+/g, '$1'))) || whole.has(squashed)
  )
}

// Returns the cleaned name, or null if it is missing, too short or long,
// uses other characters or trips the word filter.
export function cleanName(raw) {
  if (typeof raw !== 'string' || raw.length > 200) return null
  const name = raw.normalize('NFKC').replace(/\s+/gu, ' ').trim()
  const length = [...name].length
  if (length < NAME_MIN || length > NAME_MAX) return null
  if (!allowed.test(name) || blank.test(name) || blocked(name)) return null
  return name
}

const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
export const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => entities[c])
