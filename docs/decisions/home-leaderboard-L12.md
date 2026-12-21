# L12 · Fastest laps on Home

## Goal and plan

Show the first three public laps on the main menu, with a single action to open the existing in-game leaderboard. Keep Single player first and the car visible. Leave the first-visit briefing, direct invitations, room setup and racing alone.

1. Inspect the built game at desktop, portrait and short landscape sizes. Check keyboard, touch and controller routing.
2. Share the existing board read, rendering only three rows on Home. Keep the preview read-only and preserve the existing full-board recovery flow.
3. Exercise the built game with a temporary local database, run regressions and inspect captures. Review and verify against current main before merging. Check production with read-only requests.

## Assumptions and reversibility

- Use the in-game board's difficulty, initially Intermediate, then the last difficulty driven or selected on that board. Returning from an unstarted solo setup still resets that setup. Home always shows All time, including on return from This week.
- Replace the small Leaderboard link with one View full leaderboard button. Keep the server's ordering for ties, omit missing places and leave long names available on the full board.
- Share the current read for up to ten seconds on a direct transition between Home and the matching board. Revalidate on later visits, tab changes and completed submissions. No timer, polling, new endpoint, new storage or analytics.
- Home, Back and preview reads never retry a submission. The coordinator confirmed that explicitly opening the full board should retain its existing pending-lap retry. Reverting the feature restores the old link. No migration or infrastructure change is involved.

## Verification

Baseline inspected at 1440×900, 1024×768, 768×1024, 390×844, 320×568, 812×375, 568×320 and 480×320. The original right-hand space above the car is tall enough for stacked rows on desktop and most portrait phones. On short screens the scope and button sit next to the rows. The smallest landscape layout leaves room below the guide links for the footer.

Run `npm run build` on Node 24, then `CHANNEL=chromium npm run test:home-leaderboard`. On the shared VPS run each browser check under `flock /tmp/redline-gp-browser-tests.lock`. The test only seeds the temporary server it starts on loopback. Screenshots go to `test-results/home-leaderboard/`.

- Round 1 checked four Intermediate laps (including a tie and a 16-character name), one Hard lap and no Beginner laps. Verified three places on Home, all four on the in-game board, mouse and keyboard navigation, simulated standard Gamepad API, emulated touch, loading, failure and a delayed response after changing difficulty.
- Round 2 checked focus and sizing, an explicit pending-lap retry and the keyboard Play shortcut with the preview request held. The original SEO test identified a tap target crossing the footer boundary at 480×320. Lowered the compact footer to keep that area clear. Integrated the driver-name, presence and leaderboard reliability changes. The Node 24 build and 371 unit tests passed with #33.
- Round 3 integrated #28 and passed the build, 390 unit tests, local asset comparison, the Home test at 11 sizes and the unchanged SEO suite. After WebGL delays on the VPS, a Mac verifier ran the unchanged briefing, controller menus and controls suites on the same revision (`bb8df9d`). All three passed in Chrome.
- Round 4 addressed the independent review. The portrait controller guide now sits below the footer so switching to a mouse leaves the button still on pointerdown. The first click opened the full board. A simulated 503 left the lap saved across Back, and only the next explicit open retried it. Home and SEO passed with #35's one page visit accounted for. The build and 404 unit tests passed with #38. For the combined #34 and #38 build, also run `CHANNEL=chromium node tests/browser/admin-leaderboard.mjs` to compare Home with the public board before hiding, after hiding and after restoring a local entry.

## Decisions needed

None.
