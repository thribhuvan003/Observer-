// Draws every frame of the film, and writes the captions and the sound mix for ffmpeg.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'

const { SHOTS = '/shots', OUT = '/out', FPS = '30', AT = '' } = process.env
const PAGES = 4
const here = import.meta.dirname

/** One letter per test order: m missed by alerts, f found by them, a false alarm, c clean. */
function letters() {
  const orders = new Map()
  for (const line of readFileSync(`${SHOTS}/scores.jsonl`, 'utf8').trim().split('\n')) {
    const { index, strategy, expected, observed } = JSON.parse(line)
    if (!orders.has(index)) orders.set(index, { broken: expected !== 'match' })
    if (strategy === 'A') orders.get(index).alert = observed !== 'quiet'
    if (strategy === 'C' && observed !== expected) throw new Error(`Observer was wrong about order ${index}`)
  }
  const sorted = [...orders.keys()].sort((a, b) => a - b).map((index) => orders.get(index))
  return sorted.map(({ broken, alert }) => (broken ? (alert ? 'f' : 'm') : alert ? 'a' : 'c')).join('')
}

const read = (name) => JSON.parse(readFileSync(`${SHOTS}/${name}.json`, 'utf8'))
const results = read('results')
const dots = letters()
const seen = { orders: dots.length, broken: dots.match(/[mf]/g).length, alerts: dots.match(/f/g).length }
if (seen.orders !== results.checkouts || seen.broken !== results.planted || seen.alerts !== results.found[0].count) {
  throw new Error('The dots do not match the published results')
}
const facts = { ...read('facts'), results, dots, shots: `file://${SHOTS}` }
const browser = await chromium.launch()
const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } })
await context.addInitScript((value) => { window.facts = value }, facts)

async function open() {
  const page = await context.newPage()
  page.on('pageerror', (error) => { throw error })
  await page.goto(`file://${here}/index.html`)
  await page.evaluate(() => Promise.all([document.fonts.load('700 80px "Schibsted Grotesk Variable"', '₹A'),
    ...[...document.images].map((image) => image.decode())]))
  return page
}

const pages = await Promise.all(Array.from({ length: PAGES }, open))
const { duration, cues, captions } = await pages[0].evaluate(() => ({ ...window.film, seek: undefined }))
const times = AT ? AT.split(',').map(Number) : Array.from({ length: Math.round(duration * FPS) }, (_, i) => i / FPS)
mkdirSync(`${OUT}/frames`, { recursive: true })
await Promise.all(pages.map(async (page, first) => {
  for (let i = first; i < times.length; i += PAGES) {
    await page.evaluate((at) => window.film.seek(at), times[i])
    await page.screenshot({ path: `${OUT}/frames/${String(i).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 95 })
  }
}))
await browser.close()

const clock = (at) => new Date(at * 1000).toISOString().slice(11, 23)
const lines = captions.map(({ from, to, text }) => `${clock(from)} --> ${clock(to)}\n${text}`)
writeFileSync(`${OUT}/checkout.en.vtt`, `WEBVTT\n\n${lines.join('\n\n')}\n`)

// Input 0 is the picture, 1 is the music, then one input per sound.
const inputs = cues.map(({ name }) => `sounds/${name}.mp3`)
const parts = cues.map(({ at, volume }, i) => `[${i + 2}]volume=${volume},adelay=${Math.round(at * 1000)}:all=1[s${i}]`)
parts.unshift(`[1]atrim=0:${duration},volume=1.6,afade=t=out:st=${duration - 3}:d=3[s]`)
writeFileSync(`${OUT}/inputs.txt`, inputs.join('\n') + '\n')
writeFileSync(`${OUT}/mix.txt`, `${parts.join(';\n')};\n[s]${cues.map((_, i) => `[s${i}]`).join('')}amix=inputs=${cues.length + 1}:normalize=0:duration=first,
aformat=sample_rates=48000:channel_layouts=stereo,loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000[a]\n`)
