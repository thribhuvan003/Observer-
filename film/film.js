// One timeline, in seconds. The music has 120 beats a minute, so a bar is 2 seconds.
const { boxes, dots } = window.facts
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

// 0–6: the page looks fine.
say('A shopper sees ₹799.', 0, 3)
say('The page says it worked.', 3, 5.8)
show('#buy', 0)
film.fromTo('.shop', { y: 40 }, { y: 0, duration: 0.9 }, 0)
const scale = 960 / boxes.card.width
gsap.set('#press', {
  left: (boxes.press.x - boxes.card.x) * scale - 10, top: (boxes.press.y - boxes.card.y) * scale - 10,
  width: boxes.press.width * scale + 20, height: boxes.press.height * scale + 20,
})
gsap.set('#placed, #press', { opacity: 0 })
film.fromTo('#press', { opacity: 1, scale: 1.08 }, { opacity: 1, scale: 1, duration: 0.18, immediateRender: false }, 2)
film.to('.shop', { scale: 0.985, duration: 0.09, yoyo: true, repeat: 1 }, 2)
film.to('#press', { opacity: 0, duration: 0.3 }, 2.35)
film.to('#placed', { opacity: 1, duration: 0.2 }, 3)
sound('click', 2)
sound('good', 3, 0.7)

// 6–12: it is not.
say('But the order saved ₹999.', 5.9, 9.5, true)
say('Nobody was told.', 9.6, 12, true)
show('#night', 5.7)
film.fromTo('#night', { clipPath: 'inset(100% 0 0 0)' }, { clipPath: 'inset(0% 0 0 0)', duration: 0.5, ease: 'power4.inOut' }, 5.6)
sound('swish', 5.6)
film.set('#buy', { visibility: 'hidden' }, 6.3)
show('#saved', 5.85)
film.fromTo('#saved .label', { autoAlpha: 0 }, { autoAlpha: 1 }, 5.9)
film.fromTo('#wrong', { autoAlpha: 0, scale: 1.7 }, { autoAlpha: 1, scale: 1, duration: 0.2, ease: 'power2.in' }, 5.85)
film.to('#saved', { y: 9, duration: 0.05, yoyo: true, repeat: 3 }, 6.05)
sound('hit', 6)
film.fromTo('#gap > *', { autoAlpha: 0, x: 60 }, { autoAlpha: 1, x: 0, stagger: 0.25 }, 8)
sound('tick', 8, 0.6)
sound('tick', 8.5, 0.6)
hide('#saved', 11.7)

// 12–18: the dark screen shrinks into what the shop saved, next to what the shopper saw.
const RED = '#9f3416', BLUE = '#1649b7'
say('Observer compares both sides.', 12, 15.8)
say('It catches the difference.', 16, 17.8)
show('#compare', 11.8)
gsap.set('#differ, #flag', { autoAlpha: 0 })
film.to('#night', { clipPath: 'inset(290px 100px 370px 1060px round 24px)', duration: 0.7, ease: 'power4.inOut' }, 11.8)
film.set('#night', { visibility: 'hidden' }, 12.5)
sound('swish', 11.8)
film.fromTo('#saw', { x: -900 }, { x: 0, duration: 0.7 }, 11.9)
pop('#differ', 14)
sound('knock', 14)
film.fromTo('#flag', { autoAlpha: 0, scale: 1.5 }, { autoAlpha: 1, scale: 1, duration: 0.3, ease: 'power4.in' }, 15.8)
sound('stamp', 16)

// 18–24: the real replay, then closer to the total.
say('Replay what the shopper saw.', 17.8, 23.7)
const ratio = 1200 / boxes.player.width
const height = boxes.player.height * ratio
const inPlayer = ({ x, y, width, height: tall }) => ({
  left: (x - boxes.player.x) * ratio, top: (y - boxes.player.y) * ratio, width: width * ratio, height: tall * ratio,
})
gsap.set('.window', { height })
gsap.set('#ring', inPlayer(boxes.play))
const [, shown, said] = gsap.utils.toArray('#lens img')
gsap.set([shown, said], { opacity: 0 })
show('#app', 17.6)
film.fromTo('.window', { y: 900 }, { y: 0, duration: 0.7 }, 17.6)
film.set('#compare', { visibility: 'hidden' }, 18.3)
film.to('#compare', { opacity: 0, duration: 0.25 }, 17.9)
sound('swish', 17.7)
film.fromTo('#ring', { opacity: 1, scale: 1.3 }, { opacity: 0, scale: 1.7, duration: 0.5, immediateRender: false }, 19.5)
sound('click', 19.5)
film.to(shown, { opacity: 1, duration: 0.25 }, 19.7)
const total = inPlayer(boxes.total)
const zoom = 2.1
film.to('#lens', {
  scale: zoom, duration: 1, ease: 'power3.inOut',
  x: 725 - (total.left - 60) * zoom, y: Math.min(0, height * 0.55 - total.top * zoom),
}, 20)
film.to(said, { opacity: 1, duration: 0.2 }, 22)
sound('good', 22, 0.6)
film.to('.window', { y: -1100, duration: 0.4, ease: 'power3.in' }, 23.4)
film.set('#app', { visibility: 'hidden' }, 24.1)
sound('swish', 23.5, 0.8)

// 24–36: 10,000 real test orders, one dot each. See render.mjs for the letters.
say('10,000 test orders. 100 broken.', 23.7, 27.9)
say('Error alerts find 30.', 28, 31.9)
say('Observer finds all 100.', 32, 36)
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
      if (broken && reached(field.observer)) [colour, size] = [BLUE, 6.5]
    } else if (reached(field.alerts)) {
      if (kind === 'f') [colour, size] = [BLUE, 6.5]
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
show('#numbers', 23.7)
gsap.set('#score, #numbers .note', { autoAlpha: 0 })
film.fromTo(field, { shown: 0.3 }, { shown: 1, duration: 1, ease: 'power1.inOut', onUpdate: draw }, 23.7)
film.to(field, { broken: 1, duration: 0.4, onUpdate: draw }, 26)
sound('hit', 26, 0.7)
film.set('#score .label', { textContent: 'Error alerts' }, 28)
film.set('#score strong', { color: RED }, 28)
enter('#score', 28, { duration: 0.3 })
film.to(field, { alerts: 1, duration: 1.5, ease: 'none', onUpdate: draw }, 28.5)
count('#found', tally('f'), 28.5, 1.5)
sound('knock', 30)
film.set('#score .label', { textContent: 'Observer' }, 32)
film.set('#score strong', { color: BLUE }, 32)
film.to(field, { observer: 1, duration: 1.5, ease: 'none', onUpdate: draw }, 32.5)
count('#found', tally('mf'), 32.5, 1.5)
sound('good', 34)
film.to('#numbers .note', { autoAlpha: 1 }, 34)
film.set('#numbers', { visibility: 'hidden' }, 36)
film.set('#score, #numbers .note', { visibility: 'hidden' }, 36)

// 36–40: the end.
show('#end', 36)
film.fromTo('#end > *', { y: 60 }, { y: 0, stagger: 0.1, duration: 0.7 }, 36)
sound('hit', 36, 0.5)
captions.push({ from: 36, to: 40, text: 'Observer. What the shopper saw. What the shop saved.' })
film.set({}, {}, 40)

window.film = {
  duration: film.duration(), cues, captions,
  seek: (at) => { film.seek(at || 0.001, false); draw() },
}
