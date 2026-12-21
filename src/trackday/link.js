import { cleanName } from '../net/name-rules.js'

export function trackdayLink(initial, { receive, lost }) {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  const ws = new WebSocket(protocol + '//' + location.host + '/trackday/race')
  let closed = false
  let frame = 0
  let timer = setTimeout(() => fail('Could not connect to the room.'), 12000)

  function close() {
    if (closed) return
    closed = true
    clearTimeout(timer)
    ws.close(1000)
  }
  function fail(reason) {
    if (closed) return
    close()
    lost(reason)
  }
  function send(message) {
    if (closed || ws.readyState !== 1) return
    if (['create', 'join', 'choose'].includes(message.type))
      message = { ...message, name: cleanName(message.name) || 'Driver' }
    ws.send(JSON.stringify(message))
  }
  ws.onopen = () => send(initial)
  ws.onerror = ws.onclose = () => fail('Connection lost. Create a room or rejoin the lobby.')
  ws.onmessage = ({ data }) => {
    if (closed) return
    let message
    try {
      message = JSON.parse(data)
    } catch {
      return
    }
    if (message?.type === 'lobby') {
      if (!Array.isArray(message.players)) return
      frame = 0
    } else if (message?.type === 'race') {
      // The host can change even on the final, frozen frame.
      if (!Array.isArray(message.cars) || !Number.isSafeInteger(message.frame) || message.frame < frame)
        return
      frame = message.frame
    } else if (message?.type !== 'error' || typeof message.message !== 'string') return
    clearTimeout(timer)
    if (message.type === 'race' && !message.done)
      timer = setTimeout(() => fail('Lost contact with the race.'), 5000)
    receive(message)
  }
  return {
    send,
    close,
    get ready() {
      return !closed && ws.readyState === 1
    },
  }
}
