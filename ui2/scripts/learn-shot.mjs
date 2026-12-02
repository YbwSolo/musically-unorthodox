import { createServer } from 'node:http'
import { existsSync, readFileSync } from 'node:fs'
import { extname, join, normalize } from 'node:path'
import puppeteer from 'puppeteer-core'
const dist = process.argv[2], out = process.argv[3]
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.glb': 'model/gltf-binary', '.ttf': 'font/ttf', '.png': 'image/png' }
const server = createServer((req, res) => { let p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)); if (p === '/') p = '/index.html'; const f = join(dist, p); if (!existsSync(f)) { res.writeHead(404); res.end(); return } res.writeHead(200, { 'content-type': types[extname(f)] ?? 'application/octet-stream' }); res.end(readFileSync(f)) })
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--window-size=1180,720'] })
const page = await browser.newPage(); await page.setViewport({ width: 1180, height: 720 })
await page.goto(`http://127.0.0.1:${server.address().port}/?mock=play&governor=off&session=1`, { waitUntil: 'load' })
await page.waitForSelector('.unit[data-ready="yes"]', { timeout: 30000 })
await page.$$eval('.nav-key', (k) => k.find((x) => x.textContent === 'Learn')?.click()); await sleep(1500)
const press = async (t) => { await page.$$eval('.mastering button', (b, t) => b.find((x) => x.textContent.startsWith(t))?.click(), t); await sleep(600) }
await page.$$eval('.rail-key', (k) => k.find((x) => x.textContent === 'Mixing')?.click()); await sleep(900)
await page.screenshot({ path: out })
await browser.close(); server.close()
