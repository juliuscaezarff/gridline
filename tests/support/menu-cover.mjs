// Resizing across the portrait breakpoint swaps the picture source.
// Decoding the outgoing request can reject when the browser replaces it.
export async function menuCover(page) {
  await page.waitForFunction(() => {
    const image = document.querySelector('#cover img')
    const source = document.querySelector('#cover source')
    const portrait = matchMedia(source.media).matches
    const expected = portrait ? new URL(source.srcset, location.href).href : image.src
    return image.complete && image.currentSrc === expected
  })
  await page.locator('#cover img').evaluate(async (image) => {
    await document.fonts.ready
    await image.decode()
  })
}
