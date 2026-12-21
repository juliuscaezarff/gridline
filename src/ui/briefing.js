import './briefing.css'
import { logo } from './welcome.js'
import { icon } from './interface.js'
import { launch, corner, wheel } from './briefing-art.js'
import { picker } from './guide-hints.js'
import { buttons } from './controller-layout.js'

const slides = [
  {
    title: 'Launch at<br> lights out',
    copy: 'Hold the clutch and gas. When all five red lights go out, release only the clutch.',
    padCopy: ({ launch, clutch, gas }, family) =>
      family === 'both'
        ? `Hold ${buttons.playstation.launch} on PlayStation. When all five red lights go out, release only ${buttons.playstation.clutch}.`
        : `Hold ${launch}. When all five red lights go out, release only ${clutch}. Keep holding ${gas}.`,
    padNote: (family) =>
      family === 'both'
        ? `On Xbox / EvoFox, hold ${buttons.xbox.launch}. Release only ${buttons.xbox.clutch}.`
        : 'Use the bottom face button and the right trigger.',
    note: 'One finger? Tap Clutch alone, then press Gas at GO.',
    art: launch,
    describe: ({ clutch, gas }) =>
      `On red hold ${clutch} and ${gas}. At GO release ${clutch} and keep holding ${gas}.`,
  },
  {
    title: 'Brake before<br> the bend',
    copy: 'Brake in a straight line. Ease off as you steer towards the inside kerb. Accelerate as you straighten up.',
    padCopy: ({ brake, gas }) =>
      `Brake with ${brake} in a straight line. Ease off as you turn with the left stick. Squeeze ${gas} as you straighten up.`,
    art: corner,
    describe: ({ brake, steer, gas }) => `Brake with ${brake}, steer with ${steer}, accelerate with ${gas}.`,
  },
  {
    title: 'Shift at<br> high revs',
    copy: 'In Manual, shift up when the rev lights fill. Shift down as you slow.',
    note: 'Automatic shifts for you. Choose it in the Garage on any difficulty.',
    padCopy: ({ up, down }) =>
      `In Manual, shift up with ${up} as rev lights fill, down with ${down} as you slow.`,
    art: wheel,
    describe: ({ down, up }) => `In Manual, shift from second to third with ${up}. Shift down with ${down}.`,
  },
]

export function showBriefing(app, index, destination, hints) {
  const { title, note, art } = slides[index]
  const last = index === slides.length - 1
  const done = destination === 'home' ? 'Main menu' : 'Done'
  app.innerHTML = `<section class="briefing" aria-label="Driving guide">
    <header>${logo}
      <button class="back" data-a="briefing-skip" ${index ? '' : 'data-pad-back'}>Skip ${icon('right')}</button>
    </header>
    <div class="brief-body">
      ${picker}
      <div class="brief-copy">
        <h2 id="brief-title">${title}</h2>
        <p id="brief-copy"></p>
        ${note ? `<p id="brief-note"></p>` : ''}
        ${last ? `<button class="cmd" data-a="tutorial"><b>Try the controls</b>${icon('right')}</button>` : ''}
      </div>
      <svg class="brief-art" data-slide="${index}" viewBox="0 0 640 430" role="img" aria-labelledby="brief-description">
        <title id="brief-description"></title>${art()}
      </svg>
    </div>
    <footer>
      <div class="brief-progress">
        <span aria-hidden="true">0${index + 1} <span>/ 0${slides.length}</span></span>
        <span class="brief-sr" id="brief-step">Slide ${index + 1} of ${slides.length}</span>
        ${slides.map((_, i) => `<i class="${i === index ? 'current' : ''}"></i>`).join('')}
      </div>
      ${index ? `<button class="back" data-a="briefing-prev" data-pad-back>${icon('left')} Back</button>` : ''}
      <button class="cmd red" data-pad-default data-a="briefing-${last ? 'finish' : 'next'}"
        aria-describedby="brief-step brief-title brief-copy brief-description${note ? ' brief-note' : ''}">
        <b>${last ? done : 'Next'}</b>${icon('arrow')}
      </button>
    </footer>
  </section>`
  updateHints(app, hints)
  app.querySelector('[data-pad-default]').focus({ preventScroll: true })
}

// Switching input should leave the current slide, animation and focus intact.
export function updateHints(app, hints) {
  const drawing = app.querySelector('.brief-art')
  if (!drawing) return
  const device = hints.device()
  if (drawing.dataset.device === device && drawing.dataset.layout === hints.layout.family) return
  drawing.dataset.device = device
  drawing.dataset.layout = hints.layout.family
  const { copy, note, padCopy, padNote, describe } = slides[drawing.dataset.slide]
  const labels = hints.paint(device)
  app.querySelector('#brief-copy').textContent =
    device === 'pad' ? padCopy(labels, hints.layout.family) : copy
  if (note)
    app.querySelector('#brief-note').textContent =
      device === 'pad' && padNote ? padNote(hints.layout.family) : note
  drawing.querySelector('title').textContent = describe(labels)
}
