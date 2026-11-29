// Takes close pictures of the robot's bay from the built page, for judging the character by eye.
//   node scripts/bay-shot.mjs [mock modes, comma separated] [scale]
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'

const here = dirname(fileURLToPath(import.meta.url))
const dist = join(here, '..', 'dist')
const out = join(here, '..', 'check-out')
mkdirSync(out, { recursive: true })
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.glb': 'model/gltf-binary', '.ttf': 'font/ttf', '.png': 'image/png' }
const server = createServer((req, res) => {
  let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname))
  if (path === '/' || path === '\\') path = '/index.html'
  const file = join(dist, path)
  if (!file.startsWith(dist) || !existsSync(file)) { res.writeHead(404); res.end(); return }
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' })
  res.end(readFileSync(file))
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${server.address().port}`
const modes = (process.argv[2] ?? 'play').split(',')
const scale = +(process.argv[3] ?? 2)
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', headless: true,
  args: process.platform === 'linux' ? ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] : [],
})
for (const mode of modes) {
  const page = await browser.newPage()
  await page.setViewport({ width: 1180, height: 720, deviceScaleFactor: scale })
  await page.goto(`${base}/?mock=${mode}&governor=off${process.env.GFX ? '&gfx=' + process.env.GFX : ''}`)
  await page.waitForSelector('.bay-canvas')
  await new Promise((r) => setTimeout(r, +(process.env.WAIT ?? 9000)))
  const bay = await page.$('.bay-view')
  await bay.screenshot({ path: join(out, `bay-${mode}.png`) })
  console.log('wrote', `check-out/bay-${mode}.png`)
  await page.close()
}
await browser.close(); server.close()
