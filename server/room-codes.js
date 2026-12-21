import { randomInt } from 'node:crypto'

// An invite opened in the other game must never find an unrelated active room.
// Only code reservations are shared, including GP seats held for reconnection.
const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const taken = new Set()

export function newCode() {
  let code
  do {
    code = Array.from({ length: 5 }, () => letters[randomInt(letters.length)]).join('')
  } while (taken.has(code))
  taken.add(code)
  return code
}

export function releaseCode(code) {
  taken.delete(code)
}
