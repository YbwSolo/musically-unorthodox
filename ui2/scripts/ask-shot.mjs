import { createServer } from 'node:http'
import { existsSync, readFileSync } from 'node:fs'
import { extname, join, normalize } from 'node:path'
import puppeteer from 'puppeteer-core'
const dist = '/home/claude/musically-unorthodox/ui2/dist'
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.glb': 'model/gltf-binary', '.ttf': 'font/ttf', '.png': 'image/png' }
const server = createServer((req, res) => { let p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)); if (p === '/') p = '/index.html'; const f = join(dist, p); if (!existsSync(f)) { res.writeHead(404); res.end(); return } res.writeHead(200, { 'content-type': types[extname(f)] ?? 'application/octet-stream' }); res.end(readFileSync(f)) })
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const page = await browser.newPage(); await page.setViewport({ width: 1180, height: 720, deviceScaleFactor: 1.5 })
await page.goto(`http://127.0.0.1:${server.address().port}/?mock=play&governor=off`); await page.waitForSelector('.ask-input'); await new Promise((r) => setTimeout(r, 7000))
await page.type('.ask-input', 'more compression and ratio 6'); await page.keyboard.press('Enter'); await new Promise((r) => setTimeout(r, 1200))
const lines = await page.$$eval('.ask-plan li', (e) => e.map((x) => x.textContent))
console.log('plan:', JSON.stringify(lines))
await page.screenshot({ path: '/home/claude/musically-unorthodox/ui2/check-out/ask.png' })
await browser.close(); server.close()
