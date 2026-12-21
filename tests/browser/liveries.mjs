// Local WebGL audit. The extra inspection angles exist only in this test,
// and never introduce an external camera in a race.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { drivers } from '../../src/race/roster.js'
const out = process.env.OUT || 'test-results/liveries'
fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch({
  channel: process.env.CHANNEL || 'chrome',
  args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
})
try {
  const page = await browser.newPage({
    viewport: { width: +process.env.W || 1512, height: +process.env.H || 850 },
  })
  const errors = []
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.log(e.message.slice(0, 240))
  })
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(-400))
  })
  await page.route('**/src/scene/scene.js*', async (r) => {
    const response = await r.fetch()
    const body = (await response.text()).replace(
      /return\s*\{\s*draw,?\s*}/,
      'return { draw, scene, player, renderer, lens, camera }',
    )
    await r.fulfill({ response, body })
  })
  await page.route('**/src/main.js*', (r) =>
    r.fulfill({
      contentType: 'text/javascript',
      body: `
      import {makeScene} from '/src/scene/scene.js'
      import {drivers,entry,grid} from '/src/race/roster.js'
      import {race} from '/src/race/race.js'
      import {makeCar} from '/src/sim/sim.js'
      import {teamPaint} from '/src/car/team-paint.js'
      import '/src/ui/style.css'
      document.querySelector('#cover').remove()
      document.querySelector('#app').innerHTML=''
      const canvas=document.querySelector('#world')
      const {draw,scene,player,renderer,lens,camera}=await makeScene(canvas)
      const views={
        port:[-7,.87,0,28.5], starboard:[7,1.03,0,28.5],
        front:[0,3.22,-6.65,30,.32,-.86], tail:[.2,1.18,5.9,22],
        hero:[-4.76,1.35,-5.52,26.8,.42,-.40], wing:[-1.06,1.81,-4.52,32,.25,-2.10],
        top:[-.001,7.5,-.023,27,.41,0,1,0,0],
        lid:[-1.55,2.56,-1.3,18,.751,.055],
        detail:[-3,.76,.11,28,.49,.45],
        quarter:[4.43,1.2,4.42,29], emblem:[-1.1,1.45,-2.67,42,.36,-.98],
      }
      const point=(x,y,z)=>player.position.clone().set(x,y,z).applyQuaternion(player.quaternion).add(player.position)
      window.capturePaint=(index,kind)=>{
        const d=drivers[index]
        const id=teamPaint(d.color).id
        const track=kind==='seat'||kind==='pack'
        const state=race(grid([entry('p',{driver:index})],true),1)
        const car=state.cars[track&&kind==='pack'?5:0]
        if(kind==='pack')state.cars[0].driver=car.driver
        Object.assign(car,makeCar(car.i),{driver:index,start:'away'})
        draw({driver:index,car:track?car:null,cars:track?state.cars:[],dt:0,time:0})
        if(views[kind]){
          const [x,y,z,fov,ty=.45,tz=-.09,ux=0,uy=1,uz=0]=views[kind]
          camera.clearViewOffset()
          camera.position.copy(point(x,y,z))
          camera.up.set(ux,uy,uz).applyQuaternion(player.quaternion)
          camera.lookAt(point(0,ty,tz))
          camera.fov=fov
          camera.updateProjectionMatrix()
          lens.render(scene,camera,null,0,true)
          camera.up.set(0,1,0)
        }
        if(player.name!=='Formula '+d.num)throw Error('Stale car '+player.name)
        const image=player.getObjectByName('paint').material.map.image
        const signature=image.getContext('2d').getImageData(130,20,1,1).data.slice(0,3).join(',')
        const source=kind==='atlas'?image:canvas
        return {id,signature,textures:renderer.info.memory.textures,buffers:renderer.info.memory.geometries,data:source.toDataURL('image/jpeg',.96).split(',')[1]}
      }
    `,
    }),
  )
  await page.goto(process.env.URL || 'http://localhost:5173')
  await page.waitForFunction(() => window.capturePaint)
  const indices = process.env.SEATS ? process.env.SEATS.split(',').map(Number) : drivers.map((_, i) => i)
  const kinds = process.argv.slice(2)
  const signatures = new Map()
  const stats = []
  for (const i of indices) {
    for (const view of kinds.length ? kinds : ['port', 'starboard', 'hero', 'seat']) {
      const { data, signature, id, textures, buffers } = await page.evaluate(
        ([i, v]) => window.capturePaint(i, v),
        [i, view],
      )
      if (signatures.has(id)) assert.equal(signature, signatures.get(id))
      signatures.set(id, signature)
      const bytes = Buffer.from(data, 'base64')
      assert.ok(bytes.length > 14000)
      fs.writeFileSync(out + '/' + id + '-' + drivers[i].num + '-' + view + '.jpg', bytes)
      stats.push({ textures, buffers })
    }
  }
  assert.equal(new Set(signatures.values()).size, signatures.size, 'A constructor kept another team’s paint')
  assert.deepEqual(errors, [])
  console.log(
    indices.length,
    'cars,',
    stats.length,
    'views,',
    signatures.size,
    'distinct paint schemes.',
    stats[0],
    stats.at(-1),
  )
} finally {
  await browser.close()
}
