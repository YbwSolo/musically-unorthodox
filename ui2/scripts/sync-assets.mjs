// Copies the fonts and the logo the plugin already carries into the page's public folder, so there is one copy
// of each in the repository and the page never reaches outside its own pack for them.
import { cpSync, mkdirSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const assets = join(here, '..', '..', 'Assets')
const pub = join(here, '..', 'public')
mkdirSync(join(pub, 'fonts'), { recursive: true })
mkdirSync(join(pub, 'img'), { recursive: true })
for (const f of readdirSync(join(assets, 'fonts'))) if (f.endsWith('.ttf')) cpSync(join(assets, 'fonts', f), join(pub, 'fonts', f))
cpSync(join(assets, 'mu_logo.png'), join(pub, 'img', 'mu_logo.png'))
console.log('assets copied')
