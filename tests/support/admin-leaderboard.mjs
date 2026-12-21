import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openStore } from '../../server/leaderboard-store.js'
import { ownerOf } from '../../server/leaderboard.js'

export const password = 'local lap visibility fixture'
export const listing = '/admin/api/panels/leaderboard'
export const visibility = '/admin/api/leaderboard/visibility'
export const secret = 'a4'.repeat(16)

export function fixture({ cleanup = (dir) => rmSync(dir, { recursive: true, force: true }) } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'rgp-admin-laps-'))
  const file = join(dir, 'players.sqlite')
  let child
  let logs = ''
  async function stop() {
    if (!child || child.exitCode !== null || child.signalCode !== null) return
    const done = once(child, 'close')
    child.kill()
    await done
  }
  return {
    file,
    logs: () => logs,
    async start({ enabled = true, storage = true, adminFile } = {}) {
      await stop()
      const args = adminFile ? ['tests/support/admin-for-file.mjs', adminFile] : ['server.js']
      child = spawn(process.execPath, args, {
        env: {
          ...process.env,
          PORT: '0',
          PLAYER_DATA_DIR: storage ? dir : '',
          ADMIN_PASSWORD: enabled && !adminFile ? password : '',
          RAILWAY_VOLUME_MOUNT_PATH: '',
          RAILWAY_ENVIRONMENT_ID: '',
          RAILWAY_LOGS_TOKEN: '',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      for (const stream of [child.stdout, child.stderr]) stream.on('data', (data) => (logs += data))
      const [line] = await once(child.stdout, 'data', { signal: AbortSignal.timeout(10000) })
      return 'http://127.0.0.1:' + /listening on (\d+)/.exec(line)[1]
    },
    async close() {
      await stop()
      cleanup(dir)
    },
  }
}

// One browser, two difficulties and a slower first lap this week.
export function seed(file) {
  const store = openStore(file)
  try {
    const lap = {
      nickname: 'Mira Vale',
      board: 'intermediate',
      ms: 112345,
      gearbox: 'manual',
      input: 'controller',
    }
    const now = Date.now()
    const owner = ownerOf(secret)
    store.submit(owner, lap, now - 7 * 86400000)
    store.submit(owner, { ...lap, ms: 114678 }, now)
    store.submit(owner, { ...lap, board: 'hard', ms: 119322 }, now)
    store.submit(
      ownerOf('b2'.repeat(16)),
      { ...lap, nickname: "Finn O'Neil", ms: 118765, gearbox: 'automatic', input: 'touch' },
      now,
    )
    store.submit(
      ownerOf('c3'.repeat(16)),
      { ...lap, nickname: 'Night Shift', ms: 111110, input: 'keyboard' },
      now,
    )
    const hide = store.list().find((row) => row.nickname === 'Night Shift')
    store.hide(hide.id)
    return store.list()
  } finally {
    store.close()
  }
}
