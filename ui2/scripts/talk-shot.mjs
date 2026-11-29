// A picture of the conversation with MU-01 (simulated engine).   npm run build && node scripts/talk-shot.mjs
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--window-size=1180,720'] })
const page = await browser.newPage()
await page.setViewport({ width: 1180, height: 720, deviceScaleFactor: Number(process.argv[2] ?? 1) })
page.on('pageerror', (e) => console.log('page error:', String(e)))
await page.goto(`http://127.0.0.1:${server.address().port}/?mock=play&governor=off`, { waitUntil: 'load' })
await page.waitForSelector('.diag[data-webgl="ok"]', { timeout: 30000 }).catch(() => {})
const say = async (t, wait) => { await page.type('.talk .ask-input', t); await page.keyboard.press('Enter'); await sleep(wait) }
await say('Can you analyse my vocal and tell me what could make it sound better?', 2400)
await say('Okay, make those changes, but keep the vocal sounding natural.', 700)
await say('I like it, but make it slightly warmer and reduce the reverb.', 1200)
await page.screenshot({ path: join(out, 'talk.png') })
await browser.close(); server.close()
