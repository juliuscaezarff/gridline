# Domain and layout, lane L1: move to f1.ameeet.dev

## Goal

Redline GP has moved to the custom domain https://f1.ameeet.dev. The old Railway-generated address is being removed, so no redirect is needed. Every absolute site URL in the repo must point at https://f1.ameeet.dev. That includes the Open Graph and Twitter cards, the canonical link, the og:image URLs, the tests, the README links and the release instructions. The built and served pages must emit those tags. The change stays content-only, with no file moves, so the parallel layout lane (L2) can rebase over it.

## Plan

1. List every occurrence of the old host. `git grep` found four hits in three files: `social.js:3`, `tests/social.mjs:12`, and `README.md:3` and `README.md:94`. `server.js`, `index.html`, `vite.config.js`, `src/`, `PRODUCT.md`, `DESIGN.md` and the earlier decision notes contain no absolute site URL.
2. Change the origin in `social.js` and the independent expectation in `tests/social.mjs`. Update the README play link and release instructions.
3. Build, serve locally, and read the root and invite heads. Run `npm test`, the local asset check and `tests/social.mjs` against the local production server. Run the release asset check against the live domain and record the result.
4. After review, add `tests/social.test.js` so `npm test` checks the origin without a browser.
5. Commit with the no-reply identity, push `chore/f1-domain` and open the PR against main.

## Assumptions

- **The test keeps its own copy of the origin.** The brief suggested one shared constant. `tests/social.mjs` deliberately repeats the literal instead of importing it from `social.js`, as the link-preview notes (`social-previews-L5.md`) describe. A test that imports the value would pass for any origin, including a wrong one. Keeping it out of the import graph also means L2 has one less relative path to rewrite when it moves `social.js`. The new unit test `tests/social.test.js` follows the same rule. Files: `social.js`, `tests/social.mjs`, `tests/social.test.js`. To reverse, export `origin` from `social.js` and import it in both tests.
- **The README names the domain and still says the deploy runs on Railway.** The play link now reads "Play Redline GP". The deployment sentence says main deploys to Railway, which serves the game at f1.ameeet.dev. The old link text, "Play on Railway", named the host rather than the game. Railway still builds and runs the service, so the release steps still need to name it. Files: `README.md`. To reverse, edit the two sentences.
- **README is not reformatted.** README.md on main already fails `prettier --check`. Running `--write` would only reflow lines this change doesn't touch, and it would make L2's rebase harder. The two changed lines are hand-edited. `social.js`, `tests/social.mjs` and `tests/social.test.js` pass `prettier --check`. Files: `README.md`. To reverse, run `npx prettier --write README.md` in a separate change.
- **A unit test now covers the origin inside `npm test`.** Until now, only the Playwright check `tests/social.mjs` read the origin, and it needs Chrome and a running server. The repo has no CI workflows. `tests/social.test.js` checks the canonical link, `og:url`, both image URLs and `noindex` on the two cards. It also checks that every absolute URL in the cards is on `https://f1.ameeet.dev/`. With `social.js` pointed at another origin, three of its four tests fail. L2 may move it into `tests/unit/` along with the other `*.test.js` files. Files: `tests/social.test.js`. To reverse, delete the file.

## Needs a decision

- **Should the site publish `robots.txt` or a sitemap now that it has a permanent domain?**
  - Options: 1) Add nothing for now, and leave crawlers on the defaults plus the `noindex` already on invite pages. 2) Add a `public/robots.txt` that allows everything and points at a one-URL sitemap for `https://f1.ameeet.dev/`. 3) Add `robots.txt` only.
  - Recommendation: option 1 for this PR. The link-preview design doesn't call for either file, the game has one indexable URL, and the canonical link already names it. Adding files later is easy, and so is removing them.
  - Meanwhile: nothing was added. This is the easiest choice to reverse.

## Verification

Run with Node 24.22.0 at the branch head.

- `npm run build` succeeded. `npm test` passed 163 of 163 tests, including the four in `tests/social.test.js`.
- With `PORT=5399 npm start`, `/` returns canonical and og:url `https://f1.ameeet.dev/`, and og:image and twitter:image `https://f1.ameeet.dev/social/sepang-v1.jpg`. `/?room=ABCDE` returns `noindex`, no canonical and no og:url, and og:image and twitter:image `https://f1.ameeet.dev/social/invite-v1.jpg`.
- `URL=http://127.0.0.1:5399 node tests/social.mjs` passed. It covers 13 request paths under four encodings, the parsed tags for both cards, decoded 1200 × 630 JPEGs, and the copied invite opening on a phone context without auto-joining.
- `URL=http://127.0.0.1:5399 npm run test:assets` matched all 33 assets.
- `URL=https://f1.ameeet.dev npm run test:assets` fails before this PR deploys, as expected: `Unexpected bytes at https://f1.ameeet.dev/`. The live `index.html` still carries the old origin. With the old origin replaced by the new one, the live page is byte-identical to this build's `dist/index.html`, so that is the only difference. Re-run it after the merge deploys.
- A `git grep` for the old Railway-generated hostname returns nothing.

## Follow-ups

- After this merges and deploys, re-run `URL=https://f1.ameeet.dev npm run test:assets`. Re-scrape both cards in the messaging apps that cached previews under the old origin.

## PR review

A native Claude subagent (claude-opus-5-5) reviewed head `9274ee8` read-only and found no correctness bugs. It reran criteria 1–5 and all of them held. It made four low-severity findings, and all four are fixed. Assumptions now give a reason, files and a reversal for each entry. The robots and sitemap question moved from Follow-ups to Needs a decision. The PR description now repeats these sections in full. `tests/social.test.js` adds coverage of the origin to `npm test`.
