# The Gridline grid

Open **Garage → Inspect car**. Drag to rotate or tilt the parked car, then scroll or pinch to zoom. Use the six buttons along the bottom to frame the car, nose, front wheel, sidepod, helmet or rear wing. The arrows beside the team change constructors at the same camera angle. Return to the garage to confirm your seat or back out to discard edits.

## Artwork and references

The 11 cars use original Three.js geometry and separately drawn liveries. The game uses real names and selected sponsor marks for identification. Artwork, placements and relative sizes are interpretations, with some marks simplified or hand-lettered for small surfaces. Special race liveries and changes to the season's partner lists are outside this set. Gridline is independent, with no official team or sponsor endorsement.

The team's own launch and partner pages, the [FIA team profiles](https://www.fia.com/sites/default/files/media_kit_2026_gb_03.06_1.pdf#page=32) and the [US Grand Prix media kit](https://circuitoftheamericas.com/wp-content/uploads/2026_F1_USGP_Official_Media_Kit_A4_FINAL.pdf#page=69) informed the paintwork. The table lists a few marks to look for in each game livery.

| Team | Details on the model | References |
| --- | --- | --- |
| Ferrari | White upper cowling, HP roundels, Shell, CEVA and UniCredit | [SF-26 team profile](https://www.fia.com/sites/default/files/media_kit_2026_gb_03.06_1.pdf#page=35), [Shell](https://www.ferrari.com/content/dam/ferrari-fcom/old/pdf/FNV_PR_Shell_ENG_.pdf) |
| Mercedes | Silver nose, turquoise edge, PETRONAS, Microsoft and CrowdStrike | [Mercedes partners](https://www.mercedesamgf1.com/partners) |
| McLaren | Papaya and black panels, Mastercard, OKX, Gemini and Dell | [McLaren launch](https://www.mclaren.com/racing/formula-1/2026/mclaren-racing-reveal-livery-for-the-mclaren-mastercard-formula-1-teams-2026-challenger/), [Dell Technologies](https://www.mclaren.com/racing/latest-news/2026/mclaren-racing-extends-relationship-with-dell-technologies/) |
| Red Bull Racing | Deep blue shell, yellow airbox, charging bull, Oracle and Ford | [RB22](https://www.redbullracing.com/int-en/cars/rb22), [1Password](https://www.redbullracing.com/int-en/1password) |
| Aston Martin | Racing green with a lime pinstripe, Aramco, Honda and Coinbase | [Team launch](https://www.astonmartinf1.com/api/news/feature/13-quotes-to-take-from-opening-night), [Honda](https://www.astonmartinf1.com/api/news/announcement/aston-martin-aramcos-technical-partner-honda-reaches-milestone-of-500-f1-races) |
| Williams | Blue and white sidepods, Atlassian, Barclays and Komatsu | [Williams launch](https://www.williamsf1.com/articles/5363520c-1e22-4d62-a568-7f1c7b6ff529/atlassian-williams-f1-team-reveals-bold-new-racing-livery-for-2026) |
| Alpine | Blue with pink halo and fin accents, BWT, MSC and Eni | [Alpine partners](https://www.alpinef1.com/partners), [Mercado Libre](https://www.alpinef1.com/news/mercado-libre-renews-as-team-partner) |
| Racing Bulls | White with blue edges, Visa, Cash App and Hugo | [Car reveal](https://www.visacashapprb.com/int-en/2026-car-reveal), [Cash App](https://www.visacashapprb.com/int-en/partners/vcarb-cash-app-partner) |
| Audi | Silver, charcoal and red sections, Revolut, Castrol and Audi rings | [Team reveal](https://www.audi.com/en/media-releases/premiere-in-berlin-audi-revolut-f1-team-officially-unveiled-16997), [Team partners](https://www.audif1.com/en/partners) |
| Haas | White and red flanks with black Haas lettering, Toyota Gazoo Racing and Zoomex | [VF-26 design](https://www.haasf1team.com/news/tgr-haas-f1-team-reveals-vf-26-design-livery), [Zoomex](https://www.haasf1team.com/partners/zoomex) |
| Cadillac | Split black and white nose, Cadillac crest, TWG, IFS and Claro | [Team launch](https://www.cadillacf1team.com/news/cadillac-formula-1-r-teams-2026-livery-debuts-on-track), [Partners](https://www.cadillacf1team.com/partners) |

## Graphics credits

[Simple Icons 16.40.0](https://www.npmjs.com/package/simple-icons/v/16.40.0) provided the single-colour vectors for Ferrari, Ferrari NV, HP, Shell, Puma, Mercedes-AMG, Adidas, TeamViewer, AMD, McLaren, Google Gemini, OKX, Dropbox, Red Bull, Ford, Aston Martin, Honda, Coinbase, Atlassian, Barclays, Mercado Pago, Visa, Cash App, Audi, Revolut, Toyota, Cadillac and Snapdragon. The Mercado Libre treatment uses the related handshake symbol. The Chrome, IBM, Microsoft and Oracle shapes come from [SVG Logos](https://github.com/gilbarbara/logos) via [Iconify Logos 1.2.21](https://www.npmjs.com/package/@iconify-json/logos/v/1.2.21).

Both icon collections identify their packages as CC0-1.0. Brand marks and names belong to their respective owners. See the [Simple Icons disclaimer](https://github.com/simple-icons/simple-icons/blob/develop/DISCLAIMER.md). The game includes only the selected vector paths, with colours, outline treatments, lockups and lettering applied locally. Reference photographs and commercial game assets are absent from the build.

## How the graphics work

- [Team profiles](../src/car/car-shape.js) change nose width and height, intake edges, sidepod undercuts, engine cover, dorsal fin and wing shapes. Wheel positions, collision geometry and the simulation are shared. Setup and brake balance still affect handling.
- [Materials](../src/car/team-paint.js) vary the paint, metallic response, gloss and trim. [Brand artwork](../src/car/brands.js) is drawn onto [a single texture sheet](../src/car/car-atlas.js) per car when a seat changes. The game uses a 2048-pixel sheet for the player's car and 768 pixels for the other cars.
- [Side panels and helmets](../src/car/car-panels.js) and [bodywork](../src/car/car-livery.js) have separate left and right projections so lettering reads in the correct direction. The numbered helmets are original designs. The second car of each pair has a high-visibility camera band.
- [Wheels](../src/car/car-tyres.js) combine a common [Pirelli-style sidewall and tread](../src/car/car-tyre-art.js) with team-specific rims and hubs. Heat, pressure loss, rolling blur and wear remain tied to the simulated wheel state. Damaged panels retain their graphics when they move. The spare wing and crew uniforms follow the chosen team.
