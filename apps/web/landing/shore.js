// The first screen: the beach, the day and night switch, and the sand a visitor can write in with a mouse or a pen. A
// still picture shows at once; the same moment starts to move when the sea (sea.js) is ready, and it stays where that
// cannot run, is too slow, or a person has asked for less motion.
import { createSea } from './sea.js'
import written from './words.json'

const $ = s => document.querySelector(s)
const root = document.documentElement
const first = $('.first')
const canvas = $('.first canvas')
const sky = $('.sky')
const rest = $('.rest')
const small = matchMedia('(max-width:899px),(max-height:479px),(max-aspect-ratio:6/5)')
const quiet = matchMedia('(prefers-reduced-motion:reduce)')
const dark = matchMedia('(prefers-color-scheme:dark)')
// the mark: a line that curls up like a shell. The same line is drawn in the sand
const mark = []
for (let i = 0; i <= 150; i++) {
  const t = -2.35 * 2 * Math.PI * (1 - i / 150)
  const r = 17 * Math.exp(.1775 * t * 1.12)
  const a = t - Math.PI / 10
  mark.push([20 + r * Math.cos(a), 19.5 + r * Math.sin(a)])
}
const end = mark.at(-1)
const bend = [[end[0] + 3.4, end[1] + 7], [43, 35.5], [50, 35.5]]
for (let i = 1; i <= 30; i++) {
  const s = i / 30
  const v = 1 - s
  mark.push([0, 1].map(j => v ** 3 * end[j] + 3 * v * v * s * bend[0][j] + 3 * v * s * s * bend[1][j] + s ** 3 * bend[2][j]))
}
mark.push([62, 35.5])
// day and night: the visitor's own setting, until they choose
let chosen
try {
  chosen = localStorage.getItem('sky')
} catch {
  // Storage is off: the system's own setting.
}
let night = chosen ? chosen === 'night' : dark.matches
let shade = +night
let from = shade
let since = 0
const dress = () => {
  root.classList.toggle('night', night)
  sky.setAttribute('aria-checked', night)
  root.dispatchEvent(new Event('sky'))
}
const turn = to => {
  if (to === night) return
  night = to
  from = shade
  since = performance.now()
  dress()
  if (!live) shade = +night
  go()
}
sky.onclick = () => {
  turn(!night)
  try {
    localStorage.setItem('sky', night ? 'night' : 'day')
  } catch {
    // Storage is off: the choice lasts until the page closes.
  }
}
dark.addEventListener('change', e => {
  if (!chosen) turn(e.matches)
})
// the sea: a still picture first, and the same moment starts to move once everything is there
let sea
let live = false
let playing = false
let seen = true
let loop = 0
let last = 0
let gaps = []
let frames = 0
let poor = 0
let good = 0
let rose = false
let tried = false
let asked
const say = () => {
  first.classList.toggle('paused', !playing)
  const t = playing ? 'Pause the waves' : 'Play the waves'
  rest.setAttribute('aria-label', t)
  rest.title = t
}
const go = () => {
  if (live && !loop && seen && !document.hidden) {
    last = performance.now()
    loop = requestAnimationFrame(frame)
  }
}
const drop = () => {
  live = playing = false
  cancelAnimationFrame(loop)
  loop = 0
  first.classList.remove('live')
  shade = +night
  say()
}
// a hold-up that passes is no reason to stay coarse: after ten good seconds it is tried once more
const judge = pace => {
  if (pace > 21) {
    good = 0
    if (sea.scale > .6) {
      sea.scale = Math.max(.6, sea.scale * (pace > 36 ? .65 : .8))
      tried ||= rose
    } else return !(pace > 34 && ++poor > 1)
  } else {
    poor = 0
    if (sea.scale < 1 && !tried && ++good > 15) {
      good = 0
      rose = true
      sea.scale = Math.min(1, sea.scale / .8)
    }
  }
  return true
}
const frame = now => {
  loop = 0
  if (!live || !seen || document.hidden) return
  const gap = now - last
  if (gap < 12.5) {
    loop = requestAnimationFrame(frame)
    return
  }
  last = now
  if (shade !== +night) {
    const s = Math.min(1, (now - since) / (quiet.matches ? 1 : 1700))
    shade = s === 1 ? +night : from + (night - from) * s * s * (3 - 2 * s)
    sea.night = shade
  }
  if (playing) {
    sea.step(Math.min(gap, 50) / 1000)
    // slower than it should be: draw it smaller, and if that is not enough go back to the still picture
    if (gap < 400 && ++frames > 8) {
      gaps.push(gap)
      if (gaps.length === 30) {
        const pace = gaps.sort((a, b) => a - b).slice(0, 26).reduce((a, b) => a + b) / 26
        gaps = []
        frames = 0
        if (!judge(pace)) return drop()
      }
    }
  }
  sea.draw()
  if (playing || shade !== +night) loop = requestAnimationFrame(frame)
}
const picture = async (src) => {
  const i = new Image()
  i.src = src
  await i.decode()
  return i
}
const unit = () => {
  const p = document.createElement('i')
  p.style.cssText = 'position:absolute;visibility:hidden;width:calc(100*var(--u))'
  first.append(p)
  const w = p.getBoundingClientRect().width / 100
  p.remove()
  return w
}
const fit = () => {
  canvas.unit = unit()
  if (sea.tall !== small.matches) sea.tall = small.matches
  sea.size()
  sea.settle()
}
// what the sea is made of, for this beach and the one the page ends on
let goods
export const things = () => goods ??= Promise.all([picture('/pictures/foam.webp'), picture('/pictures/sand.webp')])
const wait = ms => new Promise(r => setTimeout(r, ms))
const begin = async () => {
  if (!sea) {
    const [foam, sand] = await things()
    canvas.unit = unit()
    const s = createSea(canvas, { tall: small.matches, strokes: { words: written, mark: [mark.map(p => [p[0] - 32, p[1] - 20])] }, foam, sand })
    if (!s) return false
    for (let i = 0; !s.ready(); i++) {
      if (i > 1500) return false
      await wait(10)
    }
    s.start()
    sea = s
  }
  shade = +night
  sea.night = shade
  fit()
  sea.draw()
  live = true
  first.classList.add('live')
  return true
}
const play = async () => {
  if (!live) {
    asked ??= begin().catch(() => false).finally(() => { asked = null })
    if (!await asked) {
      first.classList.remove('can')
      return
    }
    await wait(quiet.matches ? 0 : 500)
  }
  playing = true
  gaps = []
  frames = poor = 0
  say()
  go()
}
rest.onclick = () => {
  if (playing) {
    playing = false
    say()
  } else play()
}
// the sand is there to be written in: with a mouse or a pen, as a finger has to scroll
let writing = false
const spot = e => {
  if (!live || e.pointerType === 'touch' || !(writing || e.target.closest?.('.first') && !e.target.closest('a,button,nav,.app'))) return null
  const b = first.getBoundingClientRect()
  return sea.sand(e.clientX - b.left, e.clientY - b.top)
}
first.addEventListener('pointerdown', e => {
  const p = e.button === 0 && spot(e)
  if (!p) return
  writing = true
  first.setPointerCapture(e.pointerId)
  first.classList.add('writing')
  sea.write(p, true)
  if (!playing) sea.draw()
})
first.addEventListener('pointermove', e => {
  if (!writing) {
    first.classList.toggle('sand', !!spot(e))
    return
  }
  for (const c of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) {
    const p = spot(c.clientX === undefined ? e : { clientX: c.clientX, clientY: c.clientY, pointerType: e.pointerType, target: first })
    if (p) sea.write(p, writing === 'lifted')
    writing = p ? true : 'lifted'
  }
  if (!playing) sea.draw()
})
for (const n of ['pointerup', 'pointercancel'])
  first.addEventListener(n, () => {
    writing = false
    first.classList.remove('writing')
  })
first.addEventListener('mousedown', e => {
  if (writing) e.preventDefault()
})
let wide = innerWidth
addEventListener('resize', () => {
  if (!live || (small.matches && innerWidth === wide)) return
  wide = innerWidth
  fit()
  sea.draw()
})
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) go()
})
new IntersectionObserver(e => {
  seen = e.at(-1).isIntersecting
  go()
}).observe(first)
canvas.addEventListener('webglcontextlost', e => {
  e.preventDefault()
  drop()
  sea = null
  first.classList.remove('can')
})
dress()
if (window.WebGL2RenderingContext) first.classList.add('can')
if (!quiet.matches && !navigator.connection?.saveData) (window.requestIdleCallback ?? setTimeout)(play)
