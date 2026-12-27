// The footer: first the name alone; half a second after it comes into view the wave runs up over it, and it stands at
// the water's edge from then on.
import { createSea } from './sea.js'
import { things } from './shore.js'

const $ = s => document.querySelector(s)
const root = document.documentElement
const box = $('.tide')
const canvas = $('.tide canvas')
const rest = $('.tide .rest')
const quiet = matchMedia('(prefers-reduced-motion:reduce)')
const narrow = matchMedia('(max-width:760px)')
// the water comes from below here: the same shore upside down, measured from the bottom of the page
const none = { x: -9000, y: 100, size: 1, pen: 4 }
const TIDE = { tongues: [[-1500, 128, 1.9, 120, .45], [-1180, 150, 2, 150, .3], [-860, 126, 1.7, 176, .18], [-560, 158, 2.1, 196, .06], [-240, 136, 2.2, 204, 0], [70, 160, 2, 190, .1], [380, 132, 2.3, 200, .04], [690, 154, 1.8, 170, .22], [1010, 130, 1.8, 140, .4], [1330, 150, 1.9, 120, .5]], words: none, mark: null, calm: [0, -900, 10, 10], sea: 470, sand: [-20, 440] }
let sea
let night = root.classList.contains('night')
let shade = +night
let from = shade
let since = 0
let loop = 0
let last = 0
let seen = false
let playing = false
let asked = false
let slow = 0
let dry = false
let held = false
let timer = 0
const WAIT = 500
const unit = () => {
  const p = document.createElement('i')
  p.style.cssText = 'position:absolute;visibility:hidden;width:calc(100*var(--u))'
  box.append(p)
  const w = p.getBoundingClientRect().width / 100
  p.remove()
  return w
}
const shape = () => {
  if (!narrow.matches) return TIDE
  const k = canvas.unit
  const up = 72 / k
  return { ...TIDE, tongues: TIDE.tongues.map(([x, y, n, r, t]) => [x, y + up - 34, n, r, t]), sea: 440 + 84 / k, sand: [-20, 440 + 74 / k] }
}
const set = () => {
  canvas.unit = unit()
  sea.coast = shape()
  sea.size()
  sea.settle()
}
// no water until the name has been in sight for half a second
const wait = () => {
  clearTimeout(timer)
  dry = true
  box.classList.add('dry')
  sea.dry()
  arrive()
}
const arrive = () => {
  clearTimeout(timer)
  if (sea && dry && held && !document.hidden)
    timer = setTimeout(() => {
      sea.draw()
      dry = false
      box.classList.remove('dry')
      go()
    }, WAIT)
}
const say = () => {
  box.classList.toggle('paused', !playing)
  rest.title = playing ? 'Pause the waves' : 'Play the waves'
  rest.setAttribute('aria-label', rest.title)
}
const go = () => {
  if (sea && !loop && seen && !document.hidden && (!dry || shade !== +night)) {
    last = performance.now()
    loop = requestAnimationFrame(frame)
  }
}
const frame = now => {
  loop = 0
  if (!seen || document.hidden) return
  const gap = now - last
  if (gap < 12.5) {
    loop = requestAnimationFrame(frame)
    return
  }
  last = now
  if (shade !== +night) {
    const s = Math.min(1, (now - since) / (quiet.matches ? 1 : 1100))
    shade = s === 1 ? +night : from + (night - from) * s * s * (3 - 2 * s)
    sea.night = shade
  }
  if (playing && !dry) {
    sea.step(Math.min(gap, 50) / 1000)
    slow = gap > 24 && gap < 400 ? slow + 1 : Math.max(0, slow - .5)
    if (slow > 24) {
      slow = 0
      if (sea.scale > .55) sea.scale = Math.max(.5, sea.scale * .8)
      else {
        playing = false
        say()
      }
    }
  }
  sea.draw()
  if (playing && !dry || shade !== +night) loop = requestAnimationFrame(frame)
}
const begin = async () => {
  const [foam, sand] = await things()
  canvas.unit = unit()
  const s = createSea(canvas, { shore: shape(), strokes: { words: [[[0, 0], [4, 0]]] }, foam, sand, clear: true })
  if (!s) return
  for (let i = 0; !s.ready(); i++) {
    if (i > 1500) return
    await new Promise(r => setTimeout(r, 16))
  }
  s.start()
  sea = s
  shade = +night
  sea.night = shade
  set()
  sea.at(13.2, 40)
  sea.draw()
  playing = !quiet.matches && !navigator.connection?.saveData
  if (playing) wait()
  box.classList.add('live')
  say()
  go()
}
new IntersectionObserver(e => {
  if (!asked && e.at(-1).isIntersecting && window.WebGL2RenderingContext) {
    asked = true
    begin().catch(() => box.classList.remove('live'))
  }
}, { rootMargin: '140% 0px' }).observe(box)
new IntersectionObserver(e => {
  seen = e.at(-1).isIntersecting
  if (!seen && sea && playing && !dry) wait()
  go()
}).observe(box)
new IntersectionObserver(e => {
  held = e.at(-1).isIntersecting
  if (held) arrive()
  else clearTimeout(timer)
}, { threshold: .7 }).observe($('.tide .name'))
const under = new Set()
const strip = new IntersectionObserver(l => {
  for (const e of l) under[e.isIntersecting ? 'add' : 'delete'](e.target)
  root.classList.toggle('reads', under.size > 0)
}, { rootMargin: '0px 0px -88% 0px' })
strip.observe($('.end'))
strip.observe($('.yours .past'))
root.addEventListener('sky', () => {
  const to = root.classList.contains('night')
  if (to === night) return
  night = to
  from = shade
  since = performance.now()
  go()
})
document.addEventListener('visibilitychange', () => {
  arrive()
  go()
})
let wide = innerWidth
addEventListener('resize', () => {
  if (!sea || innerWidth === wide) return
  wide = innerWidth
  set()
  if (dry) wait()
  else sea.draw()
})
rest.onclick = () => {
  playing = !playing
  say()
  go()
}
canvas.addEventListener('webglcontextlost', e => {
  e.preventDefault()
  cancelAnimationFrame(loop)
  loop = 0
  sea = null
  box.classList.remove('live')
})
say()
