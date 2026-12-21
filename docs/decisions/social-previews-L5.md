# Redline GP link previews

## Goal

A link to the game should show a recognizable racing card. A friend receiving a private invitation should see a challenge and a clear instruction to press **Join**. Both previews must work before JavaScript runs. Opening a link must still load the same game.

## Plan

1. Match the menu’s invitation handling and identify which files supply the production page.
2. Render the game’s cars without controls or room data. Lay out and inspect two editable 1200 × 630 designs, then encode and check the shipped images at phone size.
3. Build the homepage with complete metadata and select the alternate head only for invitations. Preserve the existing scripts, preload hints, socket endpoint and asset cache.
4. Read raw production responses, decode the images and follow a copied link from a desktop host to a fresh phone session.

## Design and copy

The game card pairs the red car with the menu’s R mark and italic Anybody wordmark. The invitation pairs two cars with “Race me?” and a smaller version of the same mark. These are staged stills of the game meshes under presentation lighting. Neither implies a new driving camera or a playable lighting mode. The render, vector mark and editable type sit on separate layers in each design. Neither image contains a code, a player name or a live availability claim.

**Redline GP — Formula racing at Sepang**

Take on Sepang’s 15 turns from the cockpit. Race solo or challenge up to seven friends in your browser.

**Race me at Sepang — Redline GP**

Open the link and press Join to enter the private race room. Your code is already filled in.

The room server still decides whether a seat is available when the guest presses Join.

## Assumptions, files and reversals

- `social.js` owns two fixed sets of titles, descriptions, alt text and URLs. It uses the public HTTPS origin from the game’s deployment instructions. Change that constant and the independent expectation in `tests/social.mjs` together if the domain changes. Host, forwarded headers and query strings never supply markup.
- `index.html` places the metadata early in the head. `vite.config.js` fills it during development and the production build. The resulting static file is the homepage. `server.js` switches just that block for an invitation on `/` or `/index.html` before calculating compression and byte length. An HTML response never enters the immutable bundle cache. Use the Node server in production. A static-only host would always show the game card.
- The server mirrors `src/main.js`. It reads the first `room`, trims it, uppercases it and accepts five ASCII letters or digits after normalization. The generator uses a narrower alphabet to avoid lookalikes. Following the entry screen avoids mismatched cards without disclosing whether a given room exists. Update the matching check if the entry screen changes.
- The game identifies the clean root with a canonical link and `og:url`. [Open Graph](https://ogp.me/) defines that field as the permanent identity of an object. An invitation deliberately omits both overrides. Using the root risks merging the previews or dropping the room when a client follows that URL. Echoing a private code into the head would disclose it. Invite pages get `noindex` and `private,no-store`. A recipient and the service fetching the original shared link still see its query string.
- `public/social/` holds the versioned JPEGs. They are metadata only. No game script, CSS or preload fetches them. When changing artwork, use a new filename in `social.js` and the checks. Keep the previous files available for old shares. To undo the alternate card alone, serve the built game head for every request and remove the matching dev switch. Reverting the full change restores the original description and response behavior.

## Decision

No blocking decision. A common root canonical on every share is simpler, but it risks losing the distinction between the game and a private invitation. Keep the root identity on the game alone. Strict consumers that require every Open Graph field may ignore incomplete invitation metadata. Only a release and subsequent checks in the intended messaging apps can establish how those services cache, crop and open the cards.

## Reproducing the checks

Use Node 24 and a local Chrome installation. Run each check separately. During coordinated game testing use the shared test slot for each command and keep the temporary server and its check together.

1. Run `npm ci`, `npm test` and `npm run build` in that order.
2. Start the production server with `PORT=5399 npm start`. Run `URL=http://127.0.0.1:5399 npm run test:assets` and then `URL=http://127.0.0.1:5399 node tests/social.mjs`. Stop that server after testing.
3. The focused test compares the raw HTML to the build, checks invite selection and caching with plain and Brotli requests and spoofed host headers, then parses the delivered tags with JavaScript disabled. It maps the advertised image paths to the local server, compares their bytes and decodes the JPEGs in Chrome. The test only accepts a loopback origin.
4. The same test creates a local host, captures **Copy invite** without writing to the system clipboard and opens that exact link in a fresh phone context. It verifies the code, the wait for **Join**, both rosters and the absence of game requests for either social image. Add `CAPTURE=1` to save phone screenshots with the room identifier masked.
5. To review a replacement, center-crop each encoded JPEG to 320 × 168, 320 × 160 and 128, 96 and 64 px squares. Check the wordmark, invitation and car silhouettes with no zoom. Include the real page titles and descriptions under the wide crops.

## Local verification and limits

- Node 24.22.0 passed 110 tests. All 33 files served by the local production server matched the build byte for byte.
- The crawler check compared 13 request URLs across four encoding headers. The plain and decompressed pages matched the expected variants, including encoded values, invalid values and repeated keys. Spoofed host headers and arbitrary query content had no effect on the returned metadata. The icon, health check and missing-file response were preserved.
- Both JPEGs decoded at 1200 × 630. The game image is 169,445 bytes and the invitation is 172,585 bytes. They were encoded in sRGB from the original PNG exports with full chroma resolution. The wide crops preserve each full car. Centered squares cut the outer wings while retaining the cockpit or pair of drivers and the headline. At 64 px the invitation’s secondary name is small, so the page title also identifies the game.
- A local desktop host and a fresh 390 × 844 touch context passed the copy, prefill and join check. The guest opened no race socket until Join. Both clients saw the two seats afterward and neither fetched the social JPEGs.
- This is a local handoff. No public deployment, external preview submission or test of an actual messenger cache took place.
