const phases = ['qualifying', 'lineup', 'race']

// Keep a race seat in memory only in its original tab. Neither the invitation
// nor a public player ID can be used as a return ticket.
export function raceLink(url, initial, { receive, interrupted, lost }) {
  let socket, timer, ticket
  // A resumed seat is in the same round. Only the lobby starts a new
  // sequence, so a stale packet cannot replay a qualifying countdown.
  let phase = -1,
    frame = -1,
    tick = -Infinity
  let racing = false,
    closed = false,
    deadline = 0,
    attempts = 0
  function detach(code) {
    clearTimeout(timer)
    const old = socket
    socket = null
    old?.close(code)
  }
  function close() {
    closed = true
    ticket = null
    detach(1000)
  }
  function fail(reason) {
    close()
    lost(reason)
  }
  function retry() {
    if (closed) return
    // A stalled connection can take minutes to report a close on mobile.
    // Retire it now and ignore any late events from that particular socket.
    detach(4001)
    if (!ticket || !racing) return fail('Connection lost. Create a new room or rejoin.')
    if (!deadline) {
      deadline = Date.now() + 12000
      interrupted()
    }
    const remaining = deadline - Date.now()
    if (remaining <= 0) return fail('Could not reconnect to the race.')
    const backoff = [0, 300, 700, 1200, 1800][Math.min(attempts++, 4)]
    timer = setTimeout(open, Math.min(backoff, remaining))
  }
  function open() {
    if (closed) return
    const remaining = deadline ? deadline - Date.now() : 12000
    if (remaining <= 0) return fail('Could not reconnect to the race.')
    const ws = (socket = new WebSocket(url))
    timer = setTimeout(retry, deadline ? Math.min(2800, remaining) : remaining)
    ws.onopen = () => {
      if (socket !== ws) return
      ws.send(JSON.stringify(deadline ? { type: 'resume', ...ticket } : { ...initial, reconnect: true }))
    }
    ws.onclose = (e) => {
      if (socket !== ws) return
      if (e.code === 4002) return fail('Your seat is active on another connection.')
      retry()
    }
    ws.onmessage = (e) => {
      if (socket !== ws) return
      const packet = JSON.parse(e.data)
      const resumed = Boolean(deadline)
      if (resumed && packet.type === 'error') return fail('Your race seat is no longer available.')
      if (packet.type === 'lobby') {
        clearTimeout(timer)
        phase = frame = -1
        tick = -Infinity
        ticket = packet.returnKey ? { code: packet.code, returnKey: packet.returnKey } : null
        delete packet.returnKey
        racing = false
      }
      if (packet.type === 'race') {
        // Repeated ticks carry seat changes and the variable red-light hold.
        // Only reject regressions within the same race, before the watchdog.
        // A driver can miss the entire lineup during a reconnect.
        const next = phases.indexOf(packet.phase)
        if (next < phase || (next === phase && (packet.tick < tick || packet.frame < frame))) return
        phase = next
        frame = packet.frame ?? -1
        tick = packet.tick
        clearTimeout(timer)
        deadline = attempts = 0
        racing = !packet.done
        if (racing && ticket) timer = setTimeout(retry, 1800)
      }
      receive(packet, resumed)
    }
  }
  open()
  return {
    close,
    get ready() {
      return socket?.readyState === 1 && !deadline
    },
    get recovering() {
      return !closed && Boolean(deadline)
    },
    send(data) {
      if (this.ready) socket.send(data)
    },
  }
}
