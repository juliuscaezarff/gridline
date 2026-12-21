import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export async function start() {
  const dir = mkdtempSync(join(tmpdir(), 'rgp-mix-rematch-'))
  const env = { ...process.env, PLAYER_DATA_DIR: dir, PORT: '0', ADMIN_PASSWORD: '' }
  const server = spawn(process.execPath, ['server.js'], { env, stdio: ['ignore', 'pipe', 'inherit'] })
  async function stop() {
    if (server.exitCode === null && server.signalCode === null) {
      const closed = once(server, 'exit')
      server.kill()
      await closed
    }
    rmSync(dir, { recursive: true, force: true })
  }
  function check(starts) {
    const db = new DatabaseSync(join(dir, 'players.sqlite'), { readOnly: true })
    try {
      assert.equal(db.prepare("SELECT total FROM races WHERE kind = 'online'").get().total, starts)
      assert.equal(db.prepare("SELECT total FROM races WHERE kind = 'online-finish'").get().total, 1)
      const counts = db
        .prepare("SELECT metric, SUM(total) AS n FROM stats_slots WHERE metric LIKE 'mix.%' GROUP BY metric")
        .all()
      assert.deepEqual(Object.fromEntries(counts.map((row) => [row.metric, row.n])), {
        'mix.online.difficulty.intermediate': starts,
        'mix.online.laps.1': starts,
        'mix.online.qualifying.off': starts,
        'mix.online.gearbox.automatic': 2 * starts,
        'mix.online.input.keyboard': starts,
        'mix.online.input.touch': starts,
        'mix.online.device.desktop': starts,
        'mix.online.device.mobile': starts,
      })
    } finally {
      db.close()
    }
  }
  try {
    const [data] = await once(server.stdout, 'data', { signal: AbortSignal.timeout(5000) })
    const base = 'http://127.0.0.1:' + /listening on (\d+)/.exec(data)[1]
    return { base, check, stop }
  } catch (error) {
    await stop()
    throw error
  }
}
