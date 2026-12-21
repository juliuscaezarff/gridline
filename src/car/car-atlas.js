// Regions on a single replaceable 2k sheet. Both the geometry and the
// paint shop refer to this table. Insets keep the mip levels from picking
// up a neighbour's ink along an edge.
export const panels = {
  palette: [0, 0, 2048, 40],
  halo: [0, 40, 2048, 110],
  port: [0, 150, 1280, 260],
  starboard: [0, 410, 1280, 260],
  coverL: [0, 670, 1280, 490],
  coverR: [0, 1160, 1280, 490],
  nose: [1280, 150, 768, 1500],
  rear: [0, 1650, 1024, 194],
  flap: [0, 1844, 1024, 120],
  blade: [0, 1964, 1024, 84],
  frontPlate: [1024, 1650, 460, 170],
  rearPlate: [1024, 1820, 315, 228],
  shoulder: [1339, 1820, 310, 228],
  mirror: [1484, 1650, 280, 100],
  brow: [1764, 1650, 284, 100],
  cheek: [1484, 1750, 564, 70],
  helmetL: [1649, 1820, 199, 228],
  helmetR: [1848, 1820, 200, 228],
}
const unit = (v) => Math.max(0, Math.min(1, v))
const margin = 3
export function uvPanel(name, u, v) {
  const [x, y, w, h] = panels[name]
  return [
    (x + margin + (w - margin * 2) * unit(u)) / 2048,
    1 - (y + margin + (h - margin * 2) * unit(v)) / 2048,
  ]
}
export function paintPanel(ctx, name, bg, width, height, draw) {
  const [x, y, w, h] = panels[name]
  ctx.save()
  ctx.translate(x, y)
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, w, h)
  ctx.beginPath()
  ctx.rect(0, 0, w, h)
  ctx.clip()
  ctx.translate(margin, margin)
  ctx.scale((w - margin * 2) / width, (h - margin * 2) / height)
  draw()
  ctx.restore()
}
// A common physical projection keeps the three parts of the engine cover
// in register. Separate left and right graphics avoid mirrored type.
export function coverUV(s, z, y) {
  const u = (z - 0.215) / 1.9
  return uvPanel(s < 0 ? 'coverL' : 'coverR', s < 0 ? u : 1 - u, (1.07 - y) / 0.8)
}
