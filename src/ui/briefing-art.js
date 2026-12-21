import { gearInfo, revLightOn } from '../sim/transmission.js'

// The drawings share a 640 × 430 frame. Keep device labels as live SVG text.
const repeat = (count, draw) => Array.from({ length: count }, (_, i) => draw(i)).join('')
const hint = (name, x, y) => `<text class="binding" data-hint="${name}" x="${x}" y="${y}"></text>`

function pedals(x, go) {
  const control = (name, offset, release) => `<g transform="translate(${offset} ${release ? -12 : 0})">
    <rect x="-70" y="2" width="140" height="${release ? 76 : 64}" rx="11" fill="${release ? '#344253' : '#8c9eb4'}"/>
    <rect x="-70" width="140" height="59" rx="10" stroke="#ffffffcc" stroke-width="2" fill="${release ? '#101926' : '#f6fbff'}"/>
    <g fill="${release ? 'white' : '#0f1725'}">${hint(name, 0, 39)}</g>
    <g transform="translate(0 ${release ? 114 : 102})" fill="${release ? '#fec75c' : 'white'}">
      <path transform="translate(${release ? -56 : -43} -9) scale(1 ${release ? -1 : 1})" d="M0 -11V9m-9-9 9 10L9 0" fill="none" stroke="currentColor" stroke-width="4" stroke-linejoin="round" style="color:${release ? '#fec75c' : 'white'}"/>
      <text x="14" class="action">${release ? 'Release' : 'Hold'}</text>
    </g>
  </g>`
  return `<g transform="translate(${x} 280)">
    <text class="callout" x="${go ? -56 : -68}" y="-41" fill="${go ? '#6cf3bd' : 'white'}">${go ? 'GO' : 'On red'}</text>
    ${repeat(5, (i) => `<circle cx="${(go ? -5 : 15) + i * 23}" cy="-53" r="9" fill="${go ? '#101620' : '#ff342c'}" stroke="${go ? '#8c9eb4' : '#ff6e64'}" stroke-width="2"/>`)}
    ${control('clutch', -77, go)}${control('gas', 77, false)}
  </g>`
}

export function launch() {
  return `<defs>
    <pattern id="diodes" width="7" height="7" patternUnits="userSpaceOnUse">
      <circle cx="3.5" cy="3.5" r="2.4" fill="#ffb097"/>
    </pattern>
    <radialGradient id="red-lens">
      <stop stop-color="#ff4936"/><stop offset=".76" stop-color="#ff1e11"/><stop offset="1" stop-color="#b50e13"/>
    </radialGradient>
    <g id="housing">
      <rect x="-57" y="-68" width="114" height="136" rx="14" fill="#101825" stroke="#5d6d80" stroke-width="2"/>
      <path d="M-47 57H47M-47-57H47" stroke="#35404d" stroke-width="3" stroke-dasharray="5 84"/>
      <circle r="51" fill="#030609" stroke="#35404d" stroke-width="3"/>
      <circle r="44" fill="#251923"/>
    </g>
    <g id="lamp">
      <circle r="45" fill="url(#red-lens)" stroke="#ff3028" stroke-width="2"/>
      <circle r="42" fill="url(#diodes)" opacity=".65"/>
    </g>
  </defs>
  <path d="M8 65H632M8 153H632" stroke="#8494a6" stroke-width="12"/>
  <path d="M8 67H632M8 155H632" stroke="#465262" stroke-width="8"/>
  ${repeat(
    5,
    (i) => `<g transform="translate(${72 + 124 * i} 109)">
    <use href="#housing"/>
    <use class="brief-lamp" href="#lamp"/>
  </g>`,
  )}
  ${pedals(155, false)}${pedals(485, true)}
  <path d="M294 226h52m-12-12 12 12-12 12" fill="none" stroke="white" stroke-width="5" stroke-linejoin="round"/>`
}

// Overhead right-hander. Brake bars precede turn-in and chevrons point
// along the exit. The white path is an example of the driver's steering.
export function corner() {
  return `<defs>
    <path id="bend" d="M96 443V276A191 191 0 0 1 287 85H650"/>
    <pattern id="grass" width="54" height="54" patternUnits="userSpaceOnUse" patternTransform="rotate(30)">
      <rect width="54" height="54" fill="#18433d"/><rect width="27" height="54" fill="#1b4a44"/>
    </pattern>
    <linearGradient id="runoff"><stop stop-color="white" stop-opacity="0"/><stop offset=".08" stop-color="white"/><stop offset=".86" stop-color="white"/><stop offset="1" stop-color="white" stop-opacity="0"/></linearGradient>
    <linearGradient id="entry" x2="0" y2="1"><stop stop-color="white" stop-opacity="0"/><stop offset=".05" stop-color="white"/><stop offset=".9" stop-color="white"/><stop offset="1" stop-color="white" stop-opacity="0"/></linearGradient>
    <mask id="fade"><rect width="640" height="430" fill="url(#runoff)"/></mask>
    <mask id="edges"><rect width="640" height="430" fill="url(#entry)"/></mask>
  </defs>
  <g mask="url(#fade)"><g mask="url(#edges)" fill="none">
    <use href="#bend" stroke="url(#grass)" stroke-width="220"/>
    <use href="#bend" stroke="#0b7c72" stroke-width="172"/>
    <use href="#bend" stroke="#e7e8da" stroke-width="150"/>
    <use href="#bend" stroke="#e03835" stroke-dasharray="17 17" stroke-width="150"/>
    <use href="#bend" stroke="#ffffff" stroke-width="124"/>
    <use href="#bend" stroke="#424a54" stroke-width="117"/>
    <path d="M53 415V270M78 415V270" stroke="#191f29" stroke-width="8" opacity=".6"/>
    <path d="M65 390V286C65 199 184 123 268 123S425 49 575 49" stroke="#f4f7ff" stroke-width="5"/>
    <path transform="translate(126 179) rotate(-39)" d="M-16-16 0 0-16 16" stroke="white" stroke-width="6"/>
    <path transform="translate(250 124) rotate(-7)" d="M-16-16 0 0-16 16" stroke="white" stroke-width="6"/>
    <path d="M40 255h51m-51 15h51m-51 15h51" stroke="#ff3a35" stroke-width="10"/>
    <path d="M44 307h17m8 0h17" stroke="#fec75c" stroke-width="8"/>
    ${repeat(4, (i) => `<path transform="translate(${411 + i * 42} ${[78, 66, 57, 50][i]}) rotate(${-18 + i * 5})" d="M-12-21 8 0-12 21" stroke="#32ed98" stroke-width="11"/>`)}
  </g></g>
  <g transform="translate(65 360)">
    <path d="M-17-19 0 0 17-19M-20 27 0 16 20 27" stroke="#0a0e14" stroke-width="6"/>
    ${repeat(
      2,
      (i) => `<g transform="scale(${i ? 1 : -1} 1)">
      <rect x="12" y="-29" width="13" height="22" rx="3" fill="#090c13" stroke="#788592"/>
      <rect x="13" y="16" width="14" height="24" rx="3" fill="#090c13" stroke="#788592"/>
    </g>`,
    )}
    <path d="M-24-44H24V-34L6-31 8-12 17-6 11 13 7 30H-7L-11 13-17-6-8-12-6-31-24-34Z" fill="#fa2621" stroke="#ff8a7c" stroke-width="2"/>
    <path d="M0-43V-12M-19 40H19" stroke="#fff" stroke-width="5"/>
    <ellipse rx="7" ry="10" fill="#121823" stroke="#d81b1b" stroke-width="3"/>
    <circle r="4" fill="#fec75c"/>
    <path d="M-19 31H19V40H-19Z" fill="#101622"/>
    <path d="M-20-40H-7M20-40H7M-14 36H14" stroke="#d6dce4" stroke-width="2"/>
    <path d="M-10-4 0 21 10-4" fill="none" stroke="#ad1419" stroke-width="2"/>
  </g>
  <g stroke="#c8d8e8" stroke-width="2" fill="none">
    <path d="M105 270h64l34 42h38M266 137l38 68h20M511 85v128h11"/>
    <g fill="white"><circle cx="105" cy="270" r="4"/><circle cx="266" cy="137" r="4"/><circle cx="511" cy="85" r="4"/></g>
  </g>
  ${[
    ['brake', 'Brake', 252, 324],
    ['steer', 'Steer', 334, 217],
    ['gas', 'Gas', 530, 225],
  ]
    .map(
      ([control, label, x, y]) => `<g transform="translate(${x} ${y})" class="corner-label">
    <text class="callout">${label}</text>${hint(control, 0, 34)}
  </g>`,
    )
    .join('')}`
}

// Use the lesson's 151 km/h upshift, including the drop in RPM in third.
function dashboard(gear) {
  const speed = 42
  const { rpm } = gearInfo(speed, gear)
  return `<g class="gear-${gear}">
    ${repeat(15, (i) => {
      const color = ['#39e28e', '#ff473a', '#899bff'][Math.floor(i / 5)]
      return `<circle cx="${194 + 18 * i}" cy="111" r="7" fill="${revLightOn(rpm, i) ? color : '#253042'}"/>`
    })}
    <text x="320" y="218" font-size="99" font-weight="600">${gear}</text>
    <text x="400" y="207" font-size="31">${rpm}</text>
  </g>`
}

function grip(right) {
  return `<g transform="${right ? 'translate(640) scale(-1 1)' : ''}">
    <path d="M98 138H46Q18 138 14 174V257Q14 298 46 298H150V233H76V186H148Z" stroke="#778ca2" stroke-width="3" fill="#182332"/>
    <path d="M78 137H48Q17 137 14 172L10 247Q13 301 48 302H86L70 264Q55 255 62 222L72 178 93 165Z" stroke="#5c7188" stroke-width="4" fill="#0a1019"/>
    <path d="M45 154Q30 163 30 180L24 255Q26 279 41 286" stroke="#273342" stroke-width="10" fill="none" stroke-dasharray="3 4"/>
    <path d="M63 131L77 70 144 61 166 119 118 164H80Z" fill="${right ? '#fec75c' : '#33455d'}" stroke="${right ? '#ffecab' : '#8194aa'}" stroke-width="3"/>
    <path d="M88 106h32${right ? 'm-16-16v32' : ''}" stroke="${right ? '#101521' : '#f1f5fc'}" stroke-width="6"/>
    <path d="M190 97H148L101 169V281L167 344H220" stroke="#768699" fill="url(#weave)" stroke-width="3"/>
    ${repeat(3, (i) => `<circle cx="140" cy="${163 + i * 45}" r="16" fill="${['#fa4842', '#67baff', '#a2b2bf'][i]}" stroke="#02070f" stroke-width="5"/>`)}
    <path d="M71 215H108M71 225H108" stroke="#8493a2" stroke-width="5"/>
  </g>`
}

export function wheel() {
  return `<defs>
    <pattern id="weave" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
      <rect width="8" height="8" fill="#192433"/><path stroke="#233041" stroke-width="4" d="M0 0v8"/>
    </pattern>
  </defs>
  <g transform="translate(0 30)">
  ${grip(false)}${grip(true)}
  <path d="M172 92Q320 68 468 92L470 311 433 355H207L170 311Z" stroke="#8192a7" stroke-width="3" fill="url(#weave)"/>
  <rect x="183" y="96" width="274" height="30" rx="8" fill="#060c12"/>
  <rect x="185" y="134" width="270" height="119" rx="6" fill="#02080e" stroke="#475969" stroke-width="2"/>
  <g font-family="Barlow Condensed, sans-serif">
    <path d="M276 147V218M364 147V218" stroke="#384760" stroke-width="2"/>
    <g font-size="21" fill="#a7bace"><text x="236" y="172">KM/H</text><text x="400" y="172">RPM</text></g>
    <text x="236" y="207" font-size="31">151</text>
    <text x="320" y="246" font-size="26" fill="#fec75c">2 → 3</text>
    ${dashboard(2)}${dashboard(3)}
  </g>
  ${repeat(
    3,
    (i) => `<g transform="translate(${227 + i * 93} 302)">
    <circle r="31" fill="none" stroke="#94a3b7" stroke-width="7" stroke-dasharray="2 7"/>
    <circle r="22" fill="#0c131e" stroke="${['#ffc65f', '#ed3b35', '#44e29f'][i]}" stroke-width="4"/>
    <path transform="rotate(${[42, -30, 12][i]})" stroke="#dce9f5" stroke-width="6" d="M0 -16V8"/>
  </g>`,
  )}
  <path d="M108 33v27M532 33v27" stroke="#acc0d4" stroke-width="2"/>
  <g class="callout"><text x="108" y="28">Down</text><text x="532" y="28" fill="#fec75c">Up</text></g>
  ${hint('down', 199, 28)}${hint('up', 596, 28)}</g>
  `
}
