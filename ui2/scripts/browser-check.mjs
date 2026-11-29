// Opens the built page in a real (headless) Chrome with the simulated engine and checks that it works:
// the 3D view starts, the robot's model and clips load, controls change parameters, the EQ can be dragged,
// a hidden window stops drawing, and losing the graphics context is survived.
// This proves the page; it does not prove the plugin's web view, which only a Mac or Windows machine can.
//   npm run build && npm run check        (CHROME=/path/to/chrome to choose the browser)
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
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

const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME ?? '/usr/bin/google-chrome',
  headless: true,
  // a server has no graphics card, so there Chrome is told to draw 3D in software; a Mac or PC uses what it has
  args: process.platform === 'linux' ? ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--window-size=1180,720'] : ['--window-size=1180,720'],
})
const errors = []
async function open(query, governor = false) {
  const page = await browser.newPage()
  await page.setViewport({ width: 1180, height: 720, deviceScaleFactor: 1 })
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('requestfailed', (r) => errors.push('request failed: ' + r.url()))
  page.on('request', (r) => { if (!r.url().startsWith(base) && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) errors.push('request outside the pack: ' + r.url()) })
  await page.goto(`${base}/?mock=${query}${governor ? '' : '&governor=off'}`, { waitUntil: 'load' })
  return page
}
const diag = (page) => page.evaluate(() => { const d = document.querySelector('.diag'); return { webgl: d.dataset.webgl, fps: +d.dataset.fps, engineHz: +d.dataset.engineHz, text: d.textContent } })

try {
  // ---- a session with a beat playing
  const page = await open('play')
  await page.waitForSelector('.unit[data-ready="yes"]', { timeout: 30000 })
  check('the page greets the engine and is answered', true)
  await page.waitForSelector('.diag[data-webgl="ok"]', { timeout: 20000 }).catch(() => {})
  let d = await diag(page)
  check('the 3D view starts', d.webgl === 'ok', d.webgl)
  await sleep(4500)
  d = await diag(page)
  check('frames are being drawn', d.fps > 0, `${d.fps} a second in software rendering`)
  check('the engine is heard continuously', d.engineHz > 0, `${d.engineHz} messages a second reached the page (the simulated engine shares one thread with software 3D here)`)
  const scene = /(\d+) triangles in (\d+) draw calls; (\d+) joints, (\d+) clips/.exec(d.text)
  check('the model has a skeleton and all ten clips', !!scene && +scene[3] === 30 && +scene[4] === 10, scene ? `${scene[3]} joints, ${scene[4]} clips, ${scene[1]} triangles, ${scene[2]} draw calls` : d.text)
  // the controls under the EQ must be inside the window, and no canvas may take part in layout: a canvas in the
  // flow let the Mac web view size its box from the canvas's own pixel count, which pushed these out of sight
  const layout = await page.evaluate(() => {
    const inside = (sel) => [...document.querySelectorAll(sel)].map((e) => e.getBoundingClientRect()).every((r) => r.width > 20 && r.height > 20 && r.top >= 0 && r.bottom <= innerHeight)
    return { switches: document.querySelectorAll('.switch').length, knobs: document.querySelectorAll('.knob').length, inside: inside('.switch') && inside('.knob') && inside('.meters'),
             flowing: [...document.querySelectorAll('canvas')].filter((c) => getComputedStyle(c).position !== 'absolute').length }
  })
  check('four switches, four knobs and the meters are inside the window', layout.switches === 4 && layout.knobs === 4 && layout.inside)
  check('no canvas takes part in layout', layout.flowing === 0, `${layout.flowing} in the flow`)
  check('the robot says what it is doing', (await page.$eval('.bay-line', (e) => e.textContent)).includes('96 BPM'))
  await page.screenshot({ path: join(out, 'playing.png') })

  // ---- a knob is one gesture and changes the parameter
  const readout = () => page.$eval('.knobs .control:nth-child(1) .lcd', (e) => e.textContent)
  const before = await readout()
  const knob = await (await page.$('.knobs .control:nth-child(1) .knob')).boundingBox()
  await page.mouse.move(knob.x + knob.width / 2, knob.y + knob.height / 2)
  await page.mouse.down(); await page.mouse.move(knob.x + knob.width / 2, knob.y - 40, { steps: 8 }); await page.mouse.up()
  await sleep(200)
  check('dragging a knob changes its parameter', (await readout()) !== before, `${before} -> ${await readout()}`)

  // ---- a switch
  const lamp = () => page.$eval('.group .switch:nth-child(2) .switch-lamp', (e) => e.hasAttribute('data-lit'))
  const lit = await lamp()
  await page.click('.group .switch:nth-child(2)'); await sleep(200)
  check('a switch toggles its parameter', (await lamp()) !== lit)
  await page.click('.group .switch:nth-child(2)'); await sleep(150)

  // ---- the EQ: drag band 2 (200 Hz, -2.5 dB in the simulated session) up and to the right
  const box = await (await page.$('.display-canvas')).boundingBox()
  const x = box.x + (Math.log(200 / 20) / Math.log(1000)) * box.width
  const y = box.y + box.height / 2 - (-2.5 / 18) * (box.height / 2 - 14)
  await page.mouse.move(x, y); await sleep(120)
  const hoverText = await page.$eval('.display-read', (e) => e.textContent)
  check('the EQ finds the band under the pointer', hoverText.startsWith('Band 2'), hoverText)
  await page.mouse.down(); await page.mouse.move(x + 90, y - 60, { steps: 10 }); await sleep(120)
  const dragText = await page.$eval('.display-read', (e) => e.textContent)
  await page.mouse.up(); await sleep(250)
  check('dragging a band moves its frequency and gain', /Band 2\s+\d/.test(dragText) && dragText !== hoverText, dragText)
  await page.screenshot({ path: join(out, 'eq-dragged.png') })

  // ---- the window is hidden: drawing stops; shown again: it resumes
  const drawnFrames = async () => { const a = await page.evaluate(() => new Promise((r) => { const c = document.querySelector('.bay-canvas'); const g = c.getContext('webgl2'); r(g ? g.drawingBufferWidth : 0) })); return a }
  await page.evaluate(() => window.__muMockSend('mu:pause', { on: true }))
  await sleep(2600)
  await page.evaluate(() => { window.__muBefore = window.__muStats ? JSON.stringify(window.__muStats) : '' })
  await sleep(2600)
  const stoodStill = await page.evaluate(() => (window.__muStats ? JSON.stringify(window.__muStats) : '') === window.__muBefore)
  check('a hidden window draws nothing', stoodStill)
  await page.evaluate(() => window.__muMockSend('mu:pause', { on: false }))
  await sleep(2600)
  const moving = await page.evaluate(() => (window.__muStats ? JSON.stringify(window.__muStats) : '') !== window.__muBefore)
  check('drawing resumes when the window is shown again', moving)
  void drawnFrames

  // ---- the graphics context is lost and brought back
  await page.evaluate(() => window.__muLoseContext())
  await page.waitForSelector('.bay-note', { timeout: 5000 }).catch(() => {})
  check('losing the graphics context is reported, not fatal', (await diag(page)).webgl === 'lost' && !!(await page.$('.display-canvas')))
  await page.click('.bay-note .plate-button')
  await page.waitForSelector('.diag[data-webgl="ok"]', { timeout: 20000 }).catch(() => {})
  check('the 3D view comes back', (await diag(page)).webgl === 'ok')

  // ---- asking MU-01: a typed request becomes a plan in words, nothing changes until it is kept, and it can be undone
  {
    const ratioText = () => page.$$eval('.control', (els) => els.find((e) => e.querySelector('.legend')?.textContent === 'Ratio')?.querySelector('.lcd')?.textContent ?? '')
    const before = await ratioText()
    await page.type('.ask-input', 'compressor ratio 6'); await page.keyboard.press('Enter')
    await page.waitForSelector('.ask-plan li', { timeout: 5000 }).catch(() => {})
    const planned = await page.$$eval('.ask-plan li', (e) => e.map((x) => x.textContent))
    const untouched = (await ratioText()) === before
    await page.$$eval('.ask-keys button', (b) => b.find((x) => x.textContent === 'Keep')?.click()); await sleep(400)
    const kept = await ratioText()
    await page.$$eval('.ask-line button', (b) => b.find((x) => x.textContent === 'Undo')?.click()); await sleep(400)
    const undone = await ratioText()
    check('a typed request becomes a plan, changes nothing until kept, and can be undone', planned.length === 1 && untouched && kept.startsWith('6') && undone === before, `${planned[0] ?? 'no plan'}; kept ${kept}; undone ${undone}`)
    await page.type('.ask-input', 'compressor ratio 900'); await page.keyboard.press('Enter'); await sleep(500)
    const refused = await page.$eval('.ask-reply', (e) => e.textContent).catch(() => '')
    check('a value outside the range is refused with the reason', refused.includes('between') && (await ratioText()) === before, refused)
    // empty the line the same way on every system (the select-all key differs between Mac and the rest)
    await page.$eval('.ask-input', (el) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ''); el.dispatchEvent(new Event('input', { bubbles: true })) })
    await page.type('.ask-input', 'make it a hit'); await page.keyboard.press('Enter'); await sleep(500)
    check('what is not understood is said, not guessed', (await page.$eval('.ask-reply', (e) => e.textContent).catch(() => '')).includes('I did not catch'))
  }

  // ---- the robot can be switched off: no 3D context is left behind
  await page.click('.segment[aria-label="Robot"] button:nth-child(2)'); await sleep(300)
  check('switching the robot off removes the 3D view', !(await page.$('.bay-canvas')) && (await diag(page)).webgl === 'off')
  await page.click('.segment[aria-label="Robot"] button:nth-child(1)')
  await page.waitForSelector('.diag[data-webgl="ok"]', { timeout: 20000 }).catch(() => {})
  await page.close()

  // ---- clipping, and a stopped session
  const clip = await open('clip')
  await clip.waitForSelector('.diag[data-webgl="ok"]', { timeout: 20000 }).catch(() => {})
  let sawClip = false
  for (let i = 0; i < 100 && !sawClip; i++) { sawClip = (await clip.$eval('.bay-line', (e) => e.textContent)).includes('clipped'); await sleep(120) }
  check('the robot reacts to clipping', sawClip)
  await clip.screenshot({ path: join(out, 'clipping.png') })
  await clip.close()

  const silent = await open('silent')
  await silent.waitForSelector('.diag[data-webgl="ok"]', { timeout: 20000 }).catch(() => {})
  await sleep(1500)
  check('a stopped session leaves the robot standing by', (await silent.$eval('.bay-line', (e) => e.textContent)).includes('Standing by'))
  await silent.screenshot({ path: join(out, 'idle.png') })
  await silent.close()

  // ---- several windows at once, as several plugin instances would have
  const many = await Promise.all([open('play'), open('play'), open('play')])
  await Promise.all(many.map((p) => p.waitForSelector('.diag[data-webgl="ok"]', { timeout: 30000 }).catch(() => {})))
  const states = await Promise.all(many.map((p) => diag(p)))
  check('three pages run side by side', states.every((s) => s.webgl === 'ok'))
  await Promise.all(many.map((p) => p.close()))

  // ---- a newer test build exists: the page offers it, and one press installs it
  const upd = await open('update')
  await upd.waitForSelector('.update-plate', { timeout: 15000 }).catch(() => {})
  const offered = await upd.$eval('.update-plate', (e) => e.textContent).catch(() => '')
  await upd.click('.update-plate').catch(() => {})
  await upd.waitForSelector('.update-note', { timeout: 5000 }).catch(() => {})
  const after = await upd.$eval('.update-note', (e) => e.textContent).catch(() => '')
  check('a newer build is offered in the page and installed with one press', offered.includes('Update to build 9') && after.includes('installed'), `${offered} -> ${after}`)
  await upd.close()

  // ---- a computer too slow for 3D: the page steps down by itself instead of dragging the window down
  const slow = await open('play', true)
  await slow.waitForSelector('.diag[data-webgl="ok"]', { timeout: 30000 }).catch(() => {})
  await sleep(5000)
  const first = await diag(slow)
  let governor = 0
  for (let i = 0; i < 70 && governor < 3; i++) { await sleep(500); governor = +(await slow.$eval('.diag', (e) => e.dataset.governor)) }
  // the page steps down when it draws under half of the 60 it aims for; between 25 and 35 either outcome is fair
  // too slow at high graphics: it must step down. Low graphics may then keep up (and it stops there) or not (robot off, with a note).
  if (first.fps < 25) check('3D that cannot keep up is stepped down, and switched off with a note if low graphics cannot keep up either', governor === 1 || governor === 2 || (governor === 3 && (await slow.$eval('.bay-note', (e) => e.textContent)).includes('too slow')), `${first.fps} frames a second at first, safeguard level ${governor}`)
  else if (first.fps > 35) check('3D keeps up here, so the page leaves it alone', governor === 0, `${first.fps} frames a second`)
  else check('3D is borderline here; whatever the page decided, it is consistent', governor === 0 || !!(await slow.$('.bay-view')), `${first.fps} frames a second, safeguard level ${governor}`)
  await slow.close()

  check('nothing was requested from outside the pack and no errors were logged', errors.length === 0, errors.slice(0, 3).join(' | '))
} catch (e) {
  check('the check ran to the end', false, String(e) + (errors.length ? ' | page errors: ' + errors.slice(0, 5).join(' | ') : ''))
}

await browser.close()
server.close()
writeFileSync(join(out, 'report.json'), JSON.stringify(results, null, 1))
const failed = results.filter((r) => !r.ok).length
console.log(`\n${results.length - failed} of ${results.length} checks passed`)
process.exit(failed ? 1 : 0)
