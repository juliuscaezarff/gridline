import { NAME_KEY } from '../../src/net/driver-name.js'

// Set only the name for suites that need the real first-visit briefing or
// an invitation that never marks the briefing seen.
export const namedDriver = (page, name = 'Apex Pilot') =>
  page.addInitScript(
    ({ key, name }) => {
      try {
        if (localStorage.getItem(key) === null) localStorage.setItem(key, name)
      } catch {
        // Storage-blocked tests use the game's session suggestion.
      }
    },
    { key: NAME_KEY, name },
  )

// Menu and driving tests start at Home with a returning player's defaults.
// driver-names.mjs covers a returning player who hasn't chosen a name yet.
export async function returningDriver(page, name) {
  await namedDriver(page, name)
  await page.addInitScript(() => sessionStorage.setItem('rgp1-briefing-v1', 'seen'))
}
