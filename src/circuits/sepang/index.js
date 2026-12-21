import * as track from './track.js'
import * as pitlane from './pitlane.js'
import * as line from './line.js'

// Keep the simulation data separate from Three.js and browser-only assets.
export const sepang = Object.freeze({
  id: 'sepang',
  name: 'Sepang',
  displayName: 'Sepang International Circuit',
  country: 'Malaysia',
  flag: '/malaysia.svg',
  textures: Object.freeze({
    sky: '/sky.jpg',
    clouds: '/selangor.jpg',
    asphalt: '/asphalt.jpg',
    normal: '/normal.jpg',
    grit: '/tarmac.webp',
    grass: '/grass.webp',
    gravel: '/gravel.webp',
    crowd: '/crowd.webp',
    staff: '/track-crew.webp',
    trees: '/trees.webp',
  }),
  mapChevrons: Object.freeze([1000, 2900, 4400]),
  track,
  pitlane,
  line,
  leaderboardFloorMs: Object.freeze({ beginner: 116000, intermediate: 105000, hard: 105000 }),
  crowdRanges: Object.freeze([
    [-360, 210, false],
    [4093, 4733, true],
  ]),
  apex: Object.freeze([
    383, 480, 724, 1299, 1654, 1945, 2279, 2390, 2881, 2994, 3234, 3553, 3814, 3926, 4858,
  ]),
  reflections: Object.freeze({
    paddock: -96,
    back: 4530,
    park: 812,
    stadium: 2417,
    paddockEnd: 250,
    backStart: 4100,
    paddockStart: 4975,
    stadiumStart: 1860,
    stadiumEnd: 3000,
  }),
  loadScenery: () => import('./scenery.js'),
  loadTrackdayStage: () => import('../../trackday/stages.js').then((module) => module.sepang),
})
