// Pictures of every page of the interface with the simulated engine, for looking at the design.
//   npm run build && node scripts/page-shot.mjs [page,page,...] [scale]
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'

const here = dirname(fileURLToPath(import.meta.url))
const dist = join(here, '..', 'dist'), out = join(here, '..', 'check-out')
mkdirSync(out, { recursive: true })
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.glb': 'model/gltf-binary', '.ttf': 'font/ttf', '.png': 'image/png' }
const server = createServer((req, res) => {
  let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname))
  if (path === '/' || path === '\\') path = '/index.html'
  const file = join(dist, path)
  if (!file.startsWith(dist) || !existsSync(file)) { res.writeHead(404); res.end(); return }
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }); res.end(readFileSync(file))
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${server.address().port}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
// "Tone:Saturation+Stereo,FX:Delay+Reverb" also takes a picture of each named tool on a page with a rail
const toolsOf = {}
const pages = (process.argv[2] ?? 'Overview,EQ,Dynamics,Tone,Tune,FX,Master,Presets,Learn,Setup').split(',').map((p) => { const [name, tools] = p.split(':'); if (tools) toolsOf[name] = tools.split('+'); return name })
const scale = Number(process.argv[3] ?? 1)
const robot = process.argv[4] !== 'norobot'

const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--window-size=1180,720'] })
const page = await browser.newPage()
await page.setViewport({ width: 1180, height: 720, deviceScaleFactor: scale })
page.on('pageerror', (e) => console.log('page error:', String(e)))
page.on('console', (m) => { if (m.type() === 'error') console.log('console error:', m.text()) })
await page.goto(`${base}/?mock=play&governor=off${process.env.SESSION ? '&session=1' : ''}`, { waitUntil: 'load' })
await page.waitForSelector('.unit[data-ready="yes"]', { timeout: 30000 })
if (!robot) await page.click('.strip .segment button:nth-child(2)')
else await page.waitForSelector('.diag[data-webgl="ok"]', { timeout: 30000 }).catch(() => {})
for (const name of pages) {
  await page.$$eval('.nav-key', (keys, n) => keys.find((k) => k.textContent === n)?.click(), name)
  await sleep(robot ? 1800 : 700)
  if (name === 'Learn') { await page.$$eval('.play-key', (b) => b[0]?.click()); await sleep(900) }
  await page.screenshot({ path: join(out, `page-${name.toLowerCase()}.png`) })
  console.log('shot', name)
  // pages with a rail: also each tool named after the page, as Page:Tool,Tool
  for (const tool of (toolsOf[name] ?? [])) {
    await page.$$eval('.rail-key', (keys, n) => keys.find((k) => k.textContent === n)?.click(), tool)
    await sleep(900)
    await page.screenshot({ path: join(out, `page-${name.toLowerCase()}-${tool.toLowerCase().replace(/[^a-z]+/g, '-')}.png`) })
    console.log('shot', name, tool)
  }
}
await browser.close(); server.close()
