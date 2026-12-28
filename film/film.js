// One timeline, in seconds. The music has 120 beats a minute, so a bar is 2 seconds.
const { boxes, steps, dots, results } = window.facts
const $ = (query) => document.querySelector(query)
const film = gsap.timeline({ paused: true, defaults: { duration: 0.6, ease: 'power3.out' } })
const cues = []
const captions = []
const sound = (name, at, volume = 1) => cues.push({ name, at, volume })
const show = (what, at) => film.set(what, { visibility: 'visible' }, at)
const hide = (what, at) => film.to(what, { autoAlpha: 0, duration: 0.35, ease: 'none' }, at)

for (const image of document.querySelectorAll('[data-shot]')) image.src = `${window.facts.shots}/${image.dataset.shot}.png`

/** A headline. Each word slides up into place, and the whole line leaves upwards. */
function say(text, from, to, light) {
  const line = document.createElement('p')
  line.className = light ? 'light' : ''
  line.innerHTML = text.split(' ').map((word) => `<span><i>${word} </i></span>`).join('')
  $('#lines').append(line)
  const words = line.querySelectorAll('i')
  show(line, from)
  film.fromTo(words, { yPercent: 115 }, { yPercent: 0, stagger: 0.045, duration: 0.65 }, from)
  film.to(words, { yPercent: -115, stagger: 0.015, duration: 0.3, ease: 'power2.in' }, to - 0.45)
  film.set(line, { visibility: 'hidden' }, to)
  captions.push({ from, to, text })
}
/** Slide something in with a small rise. */
const enter = (what, at, more = {}) =>
  film.fromTo(what, { autoAlpha: 0, y: 50 }, { autoAlpha: 1, y: 0, ...more }, at)
const pop = (what, at, more = {}) =>
  film.fromTo(what, { autoAlpha: 0, scale: 0.4 }, { autoAlpha: 1, scale: 1, ease: 'back.out(2.2)', duration: 0.45, ...more }, at)

// 0–6: everything looks fine.
say('A shopper sees ₹799.', 0.3, 3)
say('Everything looks fine.', 3.1, 6)
show('#buy', 0)
film.fromTo('.shop', { autoAlpha: 0, y: 90, x: 460 }, { autoAlpha: 1, y: 0, duration: 0.9 }, 0.2)
film.to('.shop', { x: 0, duration: 0.7, ease: 'power3.inOut' }, 2.7)
const scale = 800 / boxes.card.width
gsap.set('#press', {
  left: (boxes.press.x - boxes.card.x) * scale - 10, top: (boxes.press.y - boxes.card.y) * scale - 10,
  width: boxes.press.width * scale + 20, height: boxes.press.height * scale + 20,
})
gsap.set('#placed, #press', { opacity: 0 })
film.fromTo('#press', { opacity: 1, scale: 1.12 }, { opacity: 1, scale: 1, duration: 0.18, immediateRender: false }, 2)
film.to('.shop', { scale: 0.985, duration: 0.09, yoyo: true, repeat: 1 }, 2)
film.to('#press', { opacity: 0, duration: 0.3 }, 2.35)
film.to('#placed', { opacity: 1, duration: 0.2 }, 2.5)
sound('click', 2)
sound('good', 2.5, 0.7)
gsap.utils.toArray('#buy li').forEach((item, i) => {
  enter(item, 3 + i / 2)
  pop(item.querySelector('b'), 3.1 + i / 2)
  sound('tick', 3.1 + i / 2, 0.8)
})

// 6–12: it is not.
say('But the order saved ₹999.', 6.2, 9.5, true)
say('Nobody was told.', 9.6, 12, true)
show('#night', 5.7)
film.fromTo('#night', { clipPath: 'inset(100% 0 0 0)' }, { clipPath: 'inset(0% 0 0 0)', duration: 0.55, ease: 'power4.inOut' }, 5.7)
sound('swish', 5.7)
film.set('#buy', { visibility: 'hidden' }, 6.3)
show('#saved', 6.3)
film.fromTo('#saved .label', { autoAlpha: 0 }, { autoAlpha: 1 }, 6.5)
film.fromTo('#wrong', { autoAlpha: 0, scale: 1.7 }, { autoAlpha: 1, scale: 1, duration: 0.3, ease: 'power4.in' }, 6.7)
film.to('#saved', { y: 9, duration: 0.05, yoyo: true, repeat: 3 }, 7)
sound('hit', 7)
film.fromTo('#gap > *', { autoAlpha: 0, x: 60 }, { autoAlpha: 1, x: 0, stagger: 0.25 }, 8)
sound('tick', 8, 0.6)
sound('tick', 8.5, 0.6)
hide('#saved', 11.5)

// 12–32: how an order moves. The dark screen shrinks into the Orders box.
const wires = {
  order: 'M400 500 H500 V400 H600', save: 'M900 400 H1080', see: 'M400 610 H500 V735 H600',
  saved: 'M1230 480 V640', seen: 'M900 735 H1080',
  wrong: 'M1380 735 H1455 V373 H1530', hidden: 'M1380 735 H1455 V523 H1530',
  match: 'M1380 735 H1455 V673 H1530', unknown: 'M1380 735 H1455 V823 H1530',
}
const svg = (parent, d) => {
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  path.setAttribute('d', d)
  $(parent).append(path)
  return path
}
const paths = Object.fromEntries(Object.entries(wires).map(([name, d]) => [name, { rail: svg('#wires', d), pulse: svg('#pulses', d) }]))
gsap.set('#pulses path', { opacity: 0 })

/** Send a labelled token down a wire. */
function send(name, text, at, colour = '#1649b7', duration = 0.7) {
  const { rail, pulse } = paths[name]
  const token = Object.assign(document.createElement('div'), { className: 'token', textContent: text })
  token.style.background = colour
  $('#map').append(token)
  const length = rail.getTotalLength()
  const along = { p: 0 }
  const place = () => {
    const { x, y } = rail.getPointAtLength(along.p * length)
    gsap.set(token, { x, y, xPercent: -50, yPercent: -50 })
  }
  place()
  film.fromTo(token, { autoAlpha: 0, scale: 0.5 }, { autoAlpha: 1, scale: 1, duration: 0.15 }, at)
  film.to(along, { p: 1, duration, ease: 'power2.inOut', onUpdate: place }, at)
  film.to(token, { autoAlpha: 0, scale: 0.5, duration: 0.15 }, at + duration)
  film.fromTo(pulse, { opacity: 1, stroke: colour, strokeDasharray: length, strokeDashoffset: length },
    { strokeDashoffset: 0, duration, ease: 'power2.inOut' }, at)
  film.to(pulse, { opacity: 0, duration: 0.6 }, at + duration + 0.4)
  sound('send', at, 0.45)
}
const write = (query, text, at, colour = '#172033') => {
  film.set(query, { textContent: text, color: colour }, at)
  film.fromTo(query, { scale: 1.3 }, { scale: 1, duration: 0.3, immediateRender: false }, at)
}
const wipe = (at) => {
  film.set('#judge output > *', { textContent: '' }, at)
  film.set('#page output', { textContent: '' }, at)
  film.to('.verdict', { backgroundColor: '#fff', color: '#172033', duration: 0.3 }, at)
  film.to('.verdict p', { color: '#49566b', duration: 0.3 }, at)
}
function verdict(name, wire, colour, at) {
  send(wire, $(`${name} h3`).textContent, at, colour, 0.6)
  film.to(name, { backgroundColor: colour, borderColor: colour, color: '#fff', duration: 0.15 }, at + 0.6)
  film.to(`${name} p`, { color: '#fff', duration: 0.15 }, at + 0.6)
  film.fromTo(name, { scale: 1.1 }, { scale: 1, duration: 0.35, immediateRender: false }, at + 0.6)
  sound('stamp', at + 0.6)
}
const RED = '#9f3416', GREEN = '#126042', GREY = '#49566b'

say('Observer compares both sides.', 12.2, 15.8)
say('They disagree. It gets caught.', 16, 19.8)
say('If they agree, the replay is deleted.', 20, 23.8)
say('Page says failed. Order went through.', 24, 27.8)
say('No proof? It never guesses.', 28, 31.8)
show('#map', 11.8)
film.to('#night', { clipPath: 'inset(370px 540px 550px 1080px round 18px)', duration: 0.8, ease: 'power4.inOut' }, 11.8)
film.set('#night', { visibility: 'hidden' }, 12.7)
film.set('#orders', { zIndex: 2 }, 0)
sound('swish', 11.8)
pop('#page', 12.4)
pop('#server', 12.6)
film.fromTo('#orders', { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.1 }, 12.6)
pop('#proof', 12.8)
pop('#judge', 13)
film.fromTo('.verdict', { autoAlpha: 0, x: 50 }, { autoAlpha: 1, x: 0, stagger: 0.08 }, 13.1)
Object.values(paths).forEach(({ rail }) => {
  const length = rail.getTotalLength()
  film.fromTo(rail, { strokeDasharray: length, strokeDashoffset: length }, { strokeDashoffset: 0, duration: 0.6 }, 13)
})

const YES = '#1649b7'
// A wrong total.
write('#page output', 'saw ₹799', 14)
sound('click', 14, 0.7)
send('order', 'order', 14.1)
send('see', 'saw ₹799', 14.5)
send('save', '₹999', 15, RED)
send('seen', '₹799', 16, YES)
write('#judge b:first-child', '₹799', 16.7)
send('saved', '₹999', 16.5, RED, 0.5)
write('#judge b:last-child', '₹999', 17, RED)
write('#judge i', '≠', 17.3, RED)
sound('knock', 17.3)
verdict('#v-wrong', 'wrong', RED, 18)
// A good order.
wipe(20)
write('#page output', 'saw ₹799', 20)
send('order', 'order', 20)
send('see', 'saw ₹799', 20.2)
send('save', '₹799', 20.7)
send('seen', '₹799', 20.9, YES, 0.5)
write('#judge b:first-child', '₹799', 21.4)
send('saved', '₹799', 21.4, YES, 0.4)
write('#judge b:last-child', '₹799', 21.8)
write('#judge i', '=', 22, GREEN)
sound('good', 22, 0.5)
verdict('#v-match', 'match', GREEN, 22.4)
// The reply gets lost.
wipe(24)
write('#page output', 'saw “failed”', 24, RED)
send('order', 'order', 24)
send('see', 'saw “failed”', 24.2)
send('save', '₹799', 24.7)
send('seen', 'failed', 24.9, RED, 0.5)
write('#judge b:first-child', 'failed', 25.4, RED)
send('saved', 'saved', 25.4, YES, 0.4)
write('#judge b:last-child', 'saved', 25.8)
write('#judge i', '≠', 26, RED)
sound('knock', 26)
verdict('#v-hidden', 'hidden', RED, 26.4)
// The page never reports.
wipe(28)
write('#page output', 'closed', 28, GREY)
send('order', 'order', 28)
send('save', '₹799', 28.7)
send('saved', 'saved', 29.4, YES, 0.4)
write('#judge b:first-child', '?', 29.8, GREY)
write('#judge b:last-child', 'saved', 29.8)
verdict('#v-unknown', 'unknown', GREY, 30.2)
hide('#map', 31.6)

// 32–42: the real app.
say('Open the order. See both numbers.', 32, 35)
say('Replay the exact moment.', 35, 38.8)
say('Ask why. It says where to look.', 38.9, 42)
const RATIO = 1554 / 1280
const [atCase, atShown, atSaid, atWhy] = gsap.utils.toArray('#lens img')
gsap.set([atShown, atSaid, atWhy], { opacity: 0 })
/** Move the window's camera so a part of the page fills it. */
const look = ({ x, y }, zoom, at, duration = 1) =>
  film.to('#lens', { x: -x * RATIO * zoom, y: -y * RATIO * zoom, scale: zoom, duration, ease: 'power3.inOut' }, at)
const ring = (box, at) => {
  film.set('#ring', { left: box.x * RATIO - 9, top: box.y * RATIO - 9, width: box.width * RATIO + 18, height: box.height * RATIO + 18 }, at)
  film.fromTo('#ring', { opacity: 1, scale: 1.12 }, { opacity: 1, scale: 1, duration: 0.2, immediateRender: false }, at)
  film.to('#ring', { opacity: 0, duration: 0.3 }, at + 0.45)
  sound('click', at, 0.8)
}
const swap = (image, at) => film.to(image, { opacity: 1, duration: 0.25 }, at)
show('#app', 31.9)
film.fromTo('.window', { autoAlpha: 0, y: 900 }, { autoAlpha: 1, y: 0, duration: 0.9 }, 31.9)
sound('swish', 31.9)
look({ x: 60, y: 60 }, 1.09, 32.9, 1.6)
look({ x: 70, y: 170 }, 1.55, 34.9)
ring(boxes.shown, 36)
swap(atShown, 36.2)
ring(boxes.said, 37.4)
swap(atSaid, 37.6)
look({ x: 672, y: 262 }, 2, 38.8)
ring(boxes.why, 40)
swap(atWhy, 40.2)
sound('good', 40.3, 0.5)
film.to('.window', { y: -1100, duration: 0.6, ease: 'power3.in' }, 41.5)
film.set('#app', { visibility: 'hidden' }, 42.1)
sound('swish', 41.7, 0.8)

// 42–48: two screens nobody can tell apart.
say('Two failed checkouts.', 42, 44)
say('Only one order exists.', 44.1, 48)
show('#twins', 42)
gsap.set('figcaption, #same', { autoAlpha: 0 })
film.fromTo('#twin-a', { x: -1400 }, { x: -430, duration: 0.8 }, 42)
film.fromTo('#twin-b', { x: 1400 }, { x: 430, duration: 0.8 }, 42)
film.to('#twin-a', { x: 0, duration: 0.6, ease: 'power3.inOut' }, 43.1)
film.to('#twin-b', { x: 0, duration: 0.6, ease: 'power3.inOut' }, 43.1)
sound('knock', 43.6)
film.to('#same', { autoAlpha: 1, duration: 0.2 }, 43.6)
film.to('#same', { autoAlpha: 0, duration: 0.2 }, 44.9)
film.to('#twin-a', { x: -430, duration: 0.7, ease: 'power3.inOut' }, 45)
film.to('#twin-b', { x: 430, duration: 0.7, ease: 'power3.inOut' }, 45)
sound('swish', 45, 0.7)
film.fromTo('#twin-a figcaption', { autoAlpha: 0, scale: 1.5 }, { autoAlpha: 1, scale: 1, duration: 0.3 }, 46)
film.fromTo('#twin-b figcaption', { autoAlpha: 0, scale: 1.5 }, { autoAlpha: 1, scale: 1, duration: 0.3 }, 46.5)
sound('stamp', 46)
sound('good', 46.5, 0.6)
film.to('#twins', { scale: 0.3, autoAlpha: 0, transformOrigin: '50% 55%', duration: 0.5, ease: 'power3.in' }, 47.6)

// 48–54: the wrong order becomes a test.
say('One wrong order becomes a test.', 48, 54)
$('#file').textContent = JSON.stringify(steps, null, 2)
show('#test', 48)
gsap.set('.build p', { autoAlpha: 0 })
film.fromTo('#file', { autoAlpha: 0, scale: 0.3 }, { autoAlpha: 1, scale: 1, duration: 0.7, ease: 'back.out(1.4)' }, 48)
sound('paper', 48)
film.fromTo('#broken', { autoAlpha: 0, x: 200 }, { autoAlpha: 1, x: 0 }, 49.5)
film.fromTo('#fixed', { autoAlpha: 0, x: -200 }, { autoAlpha: 1, x: 0 }, 49.5)
sound('swish', 49.5, 0.6)
film.to('#broken', { borderColor: RED, duration: 0.2 }, 51)
film.fromTo('#broken p', { autoAlpha: 0, scale: 1.5 }, { autoAlpha: 1, scale: 1, duration: 0.3 }, 51)
sound('stamp', 51)
film.to('#fixed', { borderColor: GREEN, duration: 0.2 }, 52)
film.fromTo('#fixed p', { autoAlpha: 0, scale: 1.5 }, { autoAlpha: 1, scale: 1, duration: 0.3 }, 52)
sound('good', 52, 0.8)
hide('#test', 53.6)

// 54–64: 10,000 real test orders, one dot each. See render.mjs for the letters.
say('10,000 test orders. 100 broken.', 54, 57.8)
say('Error alerts find 30.', 58, 60.8)
say('Observer finds all 100.', 61, 65)
const field = { shown: 0, broken: 0, alerts: 0, observer: 0 }
const canvas = $('canvas').getContext('2d')
function draw() {
  canvas.clearRect(0, 0, 1680, 420)
  for (let i = 0; i < dots.length; i++) {
    const column = Math.floor(i / 50)
    const reached = (progress) => column < progress * 200
    if (!reached(field.shown)) break
    const kind = dots[i]
    const broken = kind === 'm' || kind === 'f'
    let colour = '#c5cddb', size = 2.6
    if (broken && field.broken) [colour, size] = [RED, 2.6 + 2.6 * field.broken]
    if (field.observer) {
      if (broken && reached(field.observer)) [colour, size] = [YES, 6.5]
    } else if (reached(field.alerts)) {
      if (kind === 'f') [colour, size] = [YES, 6.5]
      if (kind === 'a') [colour, size] = ['#d99a2b', 4]
    }
    canvas.fillStyle = colour
    canvas.beginPath()
    canvas.arc(column * 8.4 + 4.2, (i % 50) * 8.4 + 4.2, size, 0, 7)
    canvas.fill()
  }
}
const count = (query, to, at, duration) => film.fromTo(query, { textContent: 0 },
  { textContent: to, snap: { textContent: 1 }, duration, ease: 'none' }, at)
const tally = (kinds) => [...dots].filter((kind) => kinds.includes(kind)).length
show('#numbers', 54)
gsap.set('#score, #numbers .note', { autoAlpha: 0 })
film.to(field, { shown: 1, duration: 1.4, ease: 'power1.inOut', onUpdate: draw }, 54.1)
sound('swish', 54.1, 0.8)
film.to(field, { broken: 1, duration: 0.4, onUpdate: draw }, 56)
sound('hit', 56, 0.7)
film.set('#score .label', { textContent: 'Error alerts' }, 58)
enter('#score', 58, { duration: 0.3 })
film.to(field, { alerts: 1, duration: 1.5, ease: 'none', onUpdate: draw }, 58.3)
count('#found', tally('f'), 58.3, 1.5)
count('#false', tally('a'), 58.3, 1.5)
film.set('#score strong', { color: RED }, 58)
sound('knock', 59.8)
film.set('#score .label', { textContent: 'Observer' }, 61)
film.set('#score strong', { color: YES }, 61)
film.to(field, { observer: 1, duration: 1.5, ease: 'none', onUpdate: draw }, 61.2)
count('#found', tally('mf'), 61.2, 1.5)
film.set('#false', { textContent: 0 }, 61)
sound('good', 62.7)
film.to('#numbers .note', { autoAlpha: 1 }, 63)
hide('#numbers', 64.7)

// 65–69: storage.
const megabytes = (bytes) => `${(bytes / 1e6).toFixed(1)} MB`
const kept = results.stored_kept_bytes / results.stored_all_bytes
$('#storage div:first-child strong').textContent = megabytes(results.stored_all_bytes)
$('#storage div:nth-child(2) strong').textContent = megabytes(results.stored_kept_bytes)
gsap.set('#bar-kept', { width: 1300 * kept })
say(`And it stores ${Math.floor(100 - 100 * kept)}% less replay.`, 65, 69)
show('#storage', 65)
gsap.set('#storage .note, #storage strong', { autoAlpha: 0 })
film.fromTo('#storage p', { autoAlpha: 0 }, { autoAlpha: 1, stagger: 0.3 }, 65.1)
film.fromTo('#bar-all', { scaleX: 0 }, { scaleX: 1, duration: 0.9 }, 65.4)
film.to('#storage div:first-child strong', { autoAlpha: 1 }, 66)
film.fromTo('#bar-kept', { scaleX: 0 }, { scaleX: 1, duration: 0.4 }, 66.4)
film.to('#storage div:nth-child(2) strong', { autoAlpha: 1 }, 66.6)
sound('swish', 65.4, 0.6)
sound('tick', 66.6)
film.to('#storage .note', { autoAlpha: 1 }, 67)
hide('#storage', 68.6)

// 69–74: the end.
show('#end', 69)
film.fromTo('#end > *', { autoAlpha: 0, y: 60 }, { autoAlpha: 1, y: 0, stagger: 0.18, duration: 0.8 }, 69)
sound('hit', 69, 0.5)
captions.push({ from: 69, to: 74, text: 'Observer. What the shopper saw. What you saved.' })
film.set({}, {}, 74)

window.film = {
  duration: film.duration(), cues, captions,
  seek: (at) => { film.seek(at, false); draw() },
}
