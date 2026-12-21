import { after } from 'node:test'
import { rmSync } from 'node:fs'

// Individual tests can register database close hooks after their fixture's
// cleanup hook. Defer directory removal until all test hooks have finished;
// Windows cannot unlink an open SQLite database.
const directories = new Set()
export function removeTempAfterTests(directory) {
  directories.add(directory)
}

after(() => {
  const errors = []
  for (const directory of directories) {
    try {
      rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
    } catch (error) {
      errors.push(error)
    }
  }
  if (errors.length) throw new AggregateError(errors, 'Could not remove test directories')
})
