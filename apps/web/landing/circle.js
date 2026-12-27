// The features: the picture of the app leaves the beach and lands in a circle of eight windows; scrolling turns the
// circle and opens one window after the other, each playing its film. The words are the page's own (index.html).
import './shore.js'

const $ = (s, e = document) => e.querySelector(s)
const root = document.documentElement
const quiet = matchMedia('(prefers-reduced-motion:reduce)')
const small = matchMedia('(max-width:899px),(max-height:479px),(max-aspect-ratio:6/5)')
const upright = matchMedia('(max-width:899px) and (min-height:480px),(max-aspect-ratio:6/5)')
// each window: its film, and the part of the picture that the small window shows: from the left, from the top, how much
const F = [
  ['pendulum', [0, 0, 1]],
  ['when', [.03, .03, .94]],
  ['invitation', [0, 0, 1]],
  ['rain', [760 / 1536, 278 / 1024, 776 / 1536]],
  ['friday', [.045, .012, .905]],
  ['beach', [.126, 0, .748]],
  ['costs', [.02, .05, .95]],
  ['home', [0, 0, 1]],
]
const N = F.length
const mix = (a, b, t) => a + (b - a) * t
const clamp = (t, a = 0, b = 1) => Math.min(b, Math.max(a, t))
const ease = t => t * t * (3 - 2 * t)
const part = $('.round')
const stage = $('.stage')
const app = $('.app')
const h2 = $('h2')
const big = $('h2 b')
const TITLE = big.textContent
const line = $('h2 span')
const dial = $('.dial')
const nav = $('nav')
// a small film for the ring, already cut to its part, lies over the large one, which is fetched when its turn comes near
const film = (name, theme, s) => {
  const v = document.createElement('video')
  v.muted = v.loop = v.playsInline = true
  v.preload = 'none'
  v.disablePictureInPicture = true
  v.tabIndex = -1
  if (s)
    v.poster = `/films/${name}-${theme}-s.webp`
  v.src = `/films/${name}-${theme}${s ? '-s' : ''}.webm`
  return v
}
const fetchFilm = v => {
  if (v.preload === 'none') {
    v.preload = 'auto'
    v.load()
  }
}
const S = [...$('.said').children]
const W = F.map(([name, crop], i) => {
  const title = $('h3', S[i]).textContent
  const a = document.createElement('a')
  a.className = 'win'
  a.href = '#' + name
  a.setAttribute('aria-label', title)
  a.innerHTML = '<div class="pane"></div><i class="rim"></i>'
  $('.wins').append(a)
  return { i, a, title, crop, name, pane: a.firstChild, rim: a.lastChild }
})
let night = root.classList.contains('night')
let awake = 0
let calm = 0
// the first window is the picture of the app on page 1. The whole of it stands on the beach; on its way it closes in on the page that
// is open in it, and that is the picture its film ends with. PAGE: where that page is in the whole, from the left, from the top, how much
const PAGE = [344 / 1170, 135 / 780, 792 / 1170]
const one = W[0]
const make = (tag, name) => {
  const e = document.createElement(tag)
  e.className = name
  return e
}
const whole = make('div', 'whole')
const cast = make('i', 'cast')
const soft = make('i', 'soft')
const rest = make('div', 'others')
one.a.after(rest)
rest.append(...W.slice(1).map(w => w.a))
one.a.classList.add('one')
one.a.prepend(soft, cast)
one.pane.append(whole)
whole.append(...[...app.querySelectorAll('img')].map(i => {
  const n = new Image()
  n.src = i.src
  n.alt = ''
  return n
}))
// the fade in the sand grows up from its lower edge and is whole there at once, so that the edge is never seen
const veil = make('i', 'veil')
const melt = $('.melt')
const hero = $('.first .words')
const pause = $('.first .rest')
veil.innerHTML = '<i></i>'.repeat(5)
whole.append(veil)
// day turns into night in DUSK; the pictures change with it, and the films, which take the graphics chip a while to open, begin again after it
const DUSK = 1900
const dress = w => {
  const theme = night ? 'dark' : 'light'
  const s = document.createElement('div')
  const old = w.set
  s.className = 'set'
  w.big = film(w.name, theme)
  w.tiny = film(w.name, theme, true)
  s.append(w.big, w.tiny)
  w.pane.prepend(s)
  w.set = s
  w.run = w.lives = w.fade = undefined
  // in the ring every picture is finished at first; once it is at rest they begin again, one after the other
  const t = w.tiny
  t.addEventListener('loadedmetadata', () => { t.currentTime = Math.max(0, t.duration - .6) }, { once: true })
  if (quiet.matches)
    w.big.addEventListener('loadedmetadata', () => { w.big.currentTime = Math.max(0, w.big.duration - 1.2) }, { once: true }) // nothing moves: the finished picture
  if (!old) return
  let done = false
  const go = () => {
    if (done) return
    done = true
    old.classList.add('gone')
    setTimeout(() => {
      for (const v of old.children) v.pause()
    }, 850)
    setTimeout(() => {
      for (const v of old.children) {
        v.removeAttribute('src')
        v.load()
      }
      old.remove()
    }, DUSK + w.i * 60)
  }
  const p = new Image()
  p.onload = p.onerror = go
  p.src = t.poster
  setTimeout(go, 900)
}
// the small films are fetched one after the other, and only while nothing moves: on the beach, or once the circle is at rest
const wake = () => {
  clearTimeout(wake.t)
  wake.on = true
  const wait = calm - performance.now()
  if (wait > 0) wake.t = setTimeout(wake, wait)
  else if (awake < N && (scrollY < 12 || rested > 0)) {
    fetchFilm(W[awake++].tiny)
    films()
    wake.t = setTimeout(wake, 140)
  }
}
const svg = n => document.createElementNS('http://www.w3.org/2000/svg', n)
const marks = F.map(() => {
  const g = svg('g')
  const r = svg('rect')
  for (const [k, v] of Object.entries({ x: -6.6, y: -4.4, width: 13.2, height: 8.8, rx: 2.2 })) r.setAttribute(k, v)
  g.append(r)
  dial.append(g)
  return r
})
// the measures: an oval with even steps along it, where a window stands when it is open, and where the first one stands on page 1 (H)
const LEAD = .55
const STEP = .85
const AIR = .9
let u, vw, vh, G, H, path, top, edge
const fit = () => {
  const w = stage.clientWidth
  const h = stage.clientHeight
  u = upright.matches ? Math.min(w / 390, h / 700) : Math.min(w / 1440, h / 800)
  vw = w / u
  vh = h / u
  if (upright.matches) {
    const wb = Math.min(vw - 32, vh * .47 * 1.5)
    const yr = vh * .39
    const left = vw / 2 - wb / 2 + 4
    G = { w: 122, ax: clamp(vw / 2 - 85, 186, 330), by: clamp(vh / 2 - 112, 200, 300), cy: vh / 2 + 20, wb, xr: 0, yr, font: 66, left, col: vw - left - 20, sy: yr + wb / 3 + 29, mid: 0, dial: [left, vh - 78], off: 1.5 }
  } else {
    const ax = Math.min(612, vw / 2 - 165)
    G = { w: Math.min(286, ax * .467), ax, by: clamp(vh / 2 - 126, 220, 350), cy: vh / 2 + 2, wb: Math.min(900, vw * .56, (vh - 200) * 1.5), yr: vh / 2 + 30, left: 96, mid: 1, off: 0 }
    G.xr = vw / 2 - 76 - G.wb / 2
    G.col = vw / 2 + G.xr - G.wb / 2 - G.left - 44
    G.sy = G.yr
    G.font = Math.min(150, (G.ax - G.w / 2 - 44) * 2 / 6.5)
    G.dial = [G.left + 2, G.yr + G.wb / 3 - 46]
  }
  part.style.height = `${(1 + LEAD + STEP * N) * 100}svh`
  top = part.offsetTop
  edge = top - nav.offsetTop - nav.offsetHeight / 2
  // on page 1: its place on the screen when it leaves (start), its width, how high it is for its width, and the part of the whole it shows
  const a = app.getBoundingClientRect()
  const i = app.firstElementChild.getBoundingClientRect()
  const start = Math.max(0, top - innerHeight)
  const tall = small.matches ? a.height / a.width : 2 / 3
  H = { start, px: a.width, r: parseFloat(getComputedStyle(app).borderTopLeftRadius), tall, w: a.width / u, x: (a.left + a.width / 2) / u, y: (a.top + scrollY - start + a.width * tall / 2) / u, crop: [(a.left - i.left) / i.width, 0, a.width / i.width] }
  const W1 = G.wb * u
  for (const v of W) {
    v.base = v === one ? H.px : W1
    v.a.style.width = v.base + 'px'
    v.a.style.height = v.base / 1.5 + 'px'
    v.a.style.setProperty('--r', v.base * .036 + 'px')
    v.a.style.setProperty('--hair', Math.max(1, v.base / u / G.w * .9))
  }
  one.high = one.round = undefined
  h2.style.fontSize = G.font * u + 'px'
  S.forEach(s => {
    s.style.width = G.col * u + 'px'
    s.half = s.offsetHeight / 2
  })
  h2.half = [h2.offsetWidth / 2, h2.offsetHeight / 2]
  h2.mid = (big.offsetHeight - h2.offsetHeight) / 2 / u + 4 + G.font * .025
  path = []
  let s = 0
  let last
  for (let i = 0; i <= 720; i++) {
    const o = i / 720 * 2 * Math.PI
    const p = [G.ax * Math.sin(o), -G.by * Math.cos(o)]
    if (last) s += Math.hypot(p[0] - last[0], p[1] - last[1])
    path.push([s, ...p])
    last = p
  }
  marks.forEach((m, i) => {
    const p = at((i + 2) / N)
    m.parentNode.setAttribute('transform', `translate(${(p[0] / G.ax * 38).toFixed(2)} ${(p[1] / G.by * 18).toFixed(2)})`)
  })
  nav.style.setProperty('--out', ((small.matches ? w : w - 28 * u) - nav.offsetWidth) / 2)
  nav.style.setProperty('--down', 14 * u - nav.offsetTop)
}
const at = f => {
  f = (f % 1 + 1) % 1 * path.at(-1)[0]
  let a = 0
  let b = 720
  while (b - a > 1) {
    const m = a + b >> 1
    if (path[m][0] < f) a = m
    else b = m
  }
  const p = path[a]
  const r = path[b]
  const k = (f - p[0]) / (r[0] - p[0])
  return [mix(p[1], r[1], k), mix(p[2], r[2], k)]
}
// o: 0 is the whole ring, 1 the first window open, 2 the second. fly: the first window's way from the beach to its place in the ring.
// born: the others come out from behind it and go round to their places, both ways. Nothing moves that does not go somewhere: at rest the
// ring stands still, whatever the pointer does, and an open window stands still until the next one comes
const draw = (o, fly, born, told) => {
  const e = ease(clamp(o))
  const i0 = Math.max(0, o - 1)
  const Z = Math.exp(Math.log(G.wb / G.w) * e)
  const X = mix(G.ax, G.xr, e) - G.ax * Z
  const Y = mix(G.cy, G.yr, e)
  const spot = a => {
    const [x, y] = at((a + 2 + G.off * (1 - e) - i0) / N)
    return [vw / 2 + X + x * Z, Y + y * Z]
  }
  // up with the sand at first, at the sand's own pace, until the line of the big words runs through its middle; then along that line, and
  // it uncovers them. It keeps to the line until the others come out, and goes to its place in the ring with them
  const [hx, hy] = spot(0)
  const t = clamp(fly)
  const g = ease(clamp(t / .86))
  const back = Math.max(0, H.start - scrollY) / u
  const fx = mix(H.x, hx, G.mid ? ease(clamp((t - .3) / .7)) : ease(t))
  const from = H.y + back + D.x
  const row = Y + h2.mid
  const r = clamp(t / .6)
  const m = clamp(AIR * vh * .6 / Math.max(1, H.y - row), 0, 3)
  const fy = G.mid ? mix(mix(from, row, m * (r ** 3 - 2 * r * r + r) + ease(r)), hy, ease(clamp(born))) : mix(from, hy, 1 - (1 - t) ** 2.4)
  const fw = mix(H.w, Z * G.w, g)
  for (const w of W) {
    const d = w.i > N / 2 ? w.i - N : w.i
    const out = w.i ? Math.max(0, Math.min(1, born * 1.04) * N / 2 - (N / 2 - Math.abs(d))) : 0
    const b = w.i ? clamp(out) : 1
    const k = ease(clamp(1 - Math.abs(w.i - i0) * 1.4)) * e
    const p = w.i ? spot(Math.sign(d) * out) : [fx, fy]
    if (w.i) {
      p[0] += (fx - hx) * (1 - b)
      p[1] += (fy - hy) * (1 - b)
    }
    const wide = (w.i ? mix(fw * .62, Z * G.w, b) : fw) * (1 + (w.up ?? 0) * .07 * (1 - e))
    const s = wide * u / w.base
    const [x, y] = p
    const hw = wide / 2
    const hh = w.i ? hw / 1.5 : hw * mix(H.tall, 2 / 3, g)
    const early = w.i ? b <= .001 : !aloft && t < 1
    const show = (w.i ? !early || w.i * 2 < lined : !early || rehearsing) && x + hw > -30 && x - hw < vw + 30 && y + hh > -30 && y - hh < vh + 90
    if (show !== w.show) {
      w.show = show
      w.a.style.visibility = show ? '' : 'hidden'
    }
    if (!show) continue
    w.a.style.transform = `translate3d(${(x - hw) * u}px,${(y - hh) * u}px,0) scale(${s})`
    if (w.i) w.a.style.zIndex = Math.round(k * 20) * 10 + (w.up ? 9 : 0) + 4 - Math.abs(d)
    // both films stay on the same part of the picture while it widens, so that one can give way to the other
    const c = w.crop
    const cx = mix(c[0], 0, k)
    const cy = mix(c[1], 0, k)
    const cw = mix(c[2], 1, k)
    const W1 = w.base
    const H1 = W1 / 1.5
    const a = 1 - clamp(k * 3.4 - .3)
    if (c[2] < 1) {
      w.big.style.transform = `translate(${-cx / cw * W1}px,${-cy / cw * H1}px) scale(${1 / cw})`
      w.tiny.style.transform = `translate(${(c[0] - cx) / cw * W1}px,${(c[1] - cy) / cw * H1}px) scale(${c[2] / cw})`
    }
    if (a !== w.fade) {
      w.fade = a
      w.tiny.style.opacity = a
      if (w.i) w.rim.style.opacity = a
    }
    if (!w.i) carry(t, g, a)
    // a neighbour is gone once the open one has come to rest
    const here = (w.i === Math.round(i0) ? 1 : mix(1, clamp((.93 - Math.abs(w.i - i0)) * 5), clamp(e * 1.6 - .6)))
    if (here !== w.here) {
      w.here = here
      w.a.style.opacity = here
    }
  }
  // until they come out the others are drawn too faint to be seen, all on one sheet; and the open window is the one on top
  const out = born > .001
  const front = i0 > .5
  if (out !== rest.out) {
    rest.out = out
    rest.style.opacity = out ? 1 : .004
  }
  if (front !== rest.front) {
    rest.front = front
    rest.style.zIndex = front ? 3 : 1
  }
  // the words come one after the other
  const seen = clamp(1.36 - o * 3.5)
  const hs = 1 + (Z - 1) * .55
  h2.style.opacity = seen
  h2.style.visibility = seen > .002 && t > .4 ? '' : 'hidden'
  h2.style.transform = `translate3d(${(vw / 2 + X) * u - h2.half[0]}px,${(Y + 4) * u - h2.half[1]}px,0) scale(${hs})`
  if (told !== h2.told) {
    h2.told = told
    const t = 1 - (1 - clamp(told)) ** 3
    line.style.opacity = t
    line.style.transform = `translateY(${(1 - t) * .9}em)`
  }
  // the window's left edge uncovers the words, of which only the first has to come up by itself; on a phone they come one after the other
  if (t !== h2.t || big.firstChild !== h2.first) {
    h2.t = t
    h2.first = big.firstChild
    const left = (fx - fw / 2 - vw / 2 - X + 24) * u + h2.half[0]
    const words = [...big.children]
    big.style.clipPath = G.mid && t < .999 ? `inset(-30% ${2 * h2.half[0] - left}px -30% -10%)` : ''
    words.forEach((w, j) => {
      const p = t > .999 ? 1 : G.mid ? j ? 1 : clamp((t - .46) / .14) : clamp((t - .55) * 3.4 - j * .24)
      const v = p * (2 - p)
      w.style.opacity = v
      w.style.transform = G.mid ? '' : `translateY(${(1 - v) * .38}em)`
    })
  }
  S.forEach((s, i) => {
    const z = i - i0
    const on = clamp(1 - Math.abs(z) * 2.9) * clamp((o - .5) / .4)
    if (on !== s.on) {
      s.on = on
      s.style.opacity = on
    }
    if (on) {
      s.style.transform = `translate3d(${G.left * u}px,${(G.sy + z * 170) * u - (G.mid ? s.half : 0)}px,0)`
    }
  })
  dial.style.opacity = clamp((o - .6) / .4)
  dial.style.transform = `translate3d(${G.dial[0] * u}px,${G.dial[1] * u}px,0)`
  const now = Math.round(i0)
  if (now !== marks.now) {
    marks.now = now
    marks.forEach((p, i) => p.classList.toggle('now', i === now))
  }
  // the scroll is answered here: the mark of the next window darkens as it comes nearer
  if (near1 !== marks.near) {
    marks.near = near1
    marks.forEach((p, i) => { p.style.fill = near1 && i === n ? `color-mix(in srgb,var(--ink) ${Math.round(near1 * 45)}%,var(--faint))` : '' })
  }
}
// what the first window has with it on its way: the whole app, which gives way to its film at the end, and its shadow, first the one on
// the sand and then the soft one all windows have
const carry = (t, g, a) => {
  const W1 = one.base
  const [x, y, w] = H.crop.map((v, i) => mix(v, PAGE[i], g))
  const high = W1 * mix(H.tall, 2 / 3, g)
  const round = Math.round(mix(H.r, W1 * .036, g) * 2) / 2
  if (high !== one.high) {
    one.high = high
    one.a.style.height = high + 'px'
  }
  if (round !== one.round) {
    one.round = round
    one.a.style.setProperty('--r', round + 'px')
  }
  if (t !== one.t) {
    one.t = t
    const o = clamp((1 - t) * 11)
    whole.style.visibility = o ? '' : 'hidden'
    whole.style.opacity = o
    veil.style.opacity = ease(clamp((t - .04) / .3))
    whole.style.transform = `translate(${-x / w * W1}px,${-y / w * W1 / 1.5}px) scale(${1 / w})`
    const on = clamp(1 - t * 3)
    cast.style.visibility = on ? '' : 'hidden'
    cast.style.opacity = on
    soft.style.opacity = clamp(t * 3)
  }
  const rim = a * clamp(t * 3) * mix(.3, 1, g * g)
  if (rim !== one.edge) {
    one.edge = rim
    one.rim.style.opacity = rim
  }
}
// the scroll asks for a whole step at a time; the page follows it like a weight on a spring
const spring = (x, w) => ({
  x, v: 0, to: x, w, step(h) {
    this.v += (this.w * this.w * (this.to - this.x) - 2 * this.w * this.v) * h
    this.x += this.v * h
  }, set(x) {
    this.x = this.to = x
    this.v = 0
  }, get still() { return Math.abs(this.to - this.x) < 4e-4 && Math.abs(this.v) < 4e-4 }
})
const O = spring(0, 5.2)
const T = spring(0, 9)
const B = spring(0, 4.2)
const L = spring(0, 5)
const D = spring(0, 11)
const all = [O, T, B, L, D]
// aloft: the first window has taken the place of the picture on page 1. near: it is on its way or beyond. lined: until the others come
// out they get ready one after the other behind it, too faint to be seen
let n = 0
let want = 0
let near1 = 0
let aloft = false
let ready = false
let rehearsing = false
let near = false
let lined = 0
let rested = 0
let last = 0
let loop = 0
let was = scrollY
let speed = 0
const ask = () => {
  const y = (scrollY - top) / innerHeight
  const f = (y - LEAD) / STEP
  const r = f < 0 ? clamp(1 + f * STEP / LEAD) : clamp(f - Math.min(N - 1, Math.floor(f)))
  n = f < 0 ? 0 : Math.min(N, 1 + Math.floor(f))
  near = scrollY > H.start + 1
  want = n || r * r * .1
  near1 = n && n < N ? clamp(r * 2 - 1) : 0
  const to = clamp((scrollY - H.start) / (AIR * innerHeight))
  T.w = to < T.x ? 14 : 9
  T.to = to
  turn()
  if (quiet.matches) settle0()
  go()
}
// one after the other: the first window arrives, the others come out, and only then does one of them open
const turn = () => {
  const out = T.x > .88 && scrollY >= edge - .12 * innerHeight ? 1 : T.x < .8 || scrollY < edge - .17 * innerHeight ? 0 : B.to
  if (!out && name.now) name()
  B.to = out
  B.w = out ? 5 : 9
  L.to = out && B.x > .3 ? 1 : 0
  L.w = out ? 4.4 : 15
  O.to = B.x > .45 || !out ? want : 0
}
const settle0 = () => {
  T.set(quiet.matches ? 1 : T.to)
  const out = T.x > .88 && scrollY >= edge - .12 * innerHeight ? 1 : 0
  B.set(out)
  L.set(out)
  O.set(quiet.matches ? n : want)
}
// on a phone page 1 is longer than the screen: until the picture leaves, it is page 1's own and goes with the sand
const rise = () => {
  const up = !quiet.matches && ready && (H.start < 1 || scrollY > H.start || T.x > .002)
  if (up === aloft) return
  aloft = up
  root.classList.toggle('aloft', up)
  D.set(0)
  if (up && T.x < .1) {
    D.x = Math.min(0, H.start - scrollY) / u
    D.v = D.x && -Math.min(1800, speed) / u
  }
}
// the bar turns plain when the edge of this page has passed under it, or once the others come out, as it would lie over the upper ones
const bar = () => {
  const plain = (scrollY > edge || B.to === 1)
  if (plain !== bar.plain) {
    bar.plain = plain
    nav.classList.toggle('plain', plain)
  }
}
const films = () => {
  const x = O.x
  for (const w of W) {
    if (n > 0 && w.i === n - 1 || performance.now() >= calm && (n > 0 ? Math.abs(n - 1 - w.i) <= 1 : w.i === 0 && B.x > .6)) fetchFilm(w.big)
    const run = near && n - 1 === w.i && Math.abs(x - n) < .34 && !quiet.matches
    if (run !== w.run) {
      w.run = run
      if (run) {
        if (w.big.currentTime > .04) w.big.currentTime = 0
        w.big.play().catch(() => {})
      } else w.big.pause()
    }
    const lives = B.to && awake > w.i && x < .8 && (w.lives || rested > .7 + w.i * .45) && w.show && !quiet.matches && !document.hidden
    if (lives !== w.lives) {
      w.lives = lives
      if (lives) w.tiny.play().catch(() => {})
      else w.tiny.pause()
    }
  }
}
const paint = () => {
  bar()
  rise()
  const gone = clamp((scrollY - H.start) / innerHeight / .4)
  if (gone !== melt.gone) {
    melt.gone = gone
    part.classList.toggle('over', gone > 0)
    melt.style.transform = `scaleY(${1 - (1 - clamp(gone / .65)) ** 2})`
    hero.style.opacity = 1 - clamp((scrollY / innerHeight - .06) / (small.matches ? .5 : .3))
    pause.style.opacity = gone ? .72 * (1 - gone) : ''
    pause.style.visibility = gone === 1 ? 'hidden' : ''
  }
  const out = B.x > .9
  if (out !== stage.out) {
    stage.out = out
    stage.classList.toggle('out', out)
  }
  draw(O.x, T.x, B.x, L.x)
  films()
}
const go = () => {
  if (!loop && !document.hidden && u) {
    last = performance.now()
    loop = requestAnimationFrame(frame)
  }
}
const frame = t => {
  loop = 0
  const dt = Math.min(.05, Math.max(0, t - last) / 1000)
  last = t
  if (dt) speed = Math.max(0, scrollY - was) / dt
  was = scrollY
  turn()
  for (let k = 0; k < 4; k++) for (const x of all) x.step(dt / 4)
  for (const w of W) {
    const to = w.hot ? 1 : 0
    const x = w.up ?? 0
    w.up = Math.abs(x - to) < .002 ? to : x + (to - x) * (1 - Math.exp(-dt * 12))
  }
  if (scrollY > 2) lined = Math.min(2 * N, lined + 1)
  else if (T.x < .002 && B.x < .001) lined = 0
  const r = rested
  rested = near && n === 0 && T.x > .985 && B.x > .985 && O.x < .12 ? r + dt : O.x > .8 || !near ? 0 : r
  if (!r && rested && !quiet.matches) wake()
  paint()
  const rests = all.every(x => x.still) && W.every(w => w.up === (w.hot ? 1 : 0)) && (n > 0 || !near || rested > 5) && (scrollY < 3 || lined === 2 * N)
  if (!rests && !quiet.matches && !document.hidden) loop = requestAnimationFrame(frame)
}
// a window the pointer moves onto says its own name in the middle, one that only slides under a resting pointer does not; a click opens it
const name = t => {
  if (t === name.now) return
  name.now = t
  h2.classList.add('turn')
  clearTimeout(name.t)
  name.t = setTimeout(() => {
    big.innerHTML = t ?? TITLE.split(' ').map(w => `<i>${w}</i>`).join(' ')
    h2.classList.toggle('named', !!t)
    h2.half = [h2.offsetWidth / 2, h2.half[1]]
    h2.classList.remove('turn')
    go()
  }, 150)
}
const over = (w, on) => {
  w.hot = on
  clearTimeout(over.t)
  over.t = setTimeout(() => name(W.find(w => w.hot)?.title), on ? 40 : 170)
  go()
}
const place = i => top + (LEAD + STEP * (i + .5)) * innerHeight
for (const w of W) {
  w.a.addEventListener('pointermove', e => {
    if (e.pointerType === 'mouse' && !w.hot && n === 0 && B.x > .9) over(w, true)
  })
  w.a.addEventListener('pointerleave', () => over(w, false))
  w.a.addEventListener('click', e => {
    e.preventDefault()
    if (e.detail && B.x < .5) return
    if (w.hot) over(w, false)
    scrollTo({ top: place(w.i), behavior: quiet.matches ? 'auto' : 'smooth' })
  })
}
$('.more').addEventListener('click', e => {
  e.preventDefault()
  scrollTo({ top: top + LEAD * .12 * innerHeight, behavior: quiet.matches ? 'auto' : 'smooth' })
})
root.addEventListener('sky', () => {
  const to = root.classList.contains('night')
  if (to === night) return
  night = to
  root.classList.add('turning')
  clearTimeout(dress.t)
  dress.t = setTimeout(() => root.classList.remove('turning'), 1400)
  for (const w of W) dress(w)
  calm = performance.now() + DUSK
  if (wake.on) {
    awake = 0
    wake()
  }
  if (u) {
    paint()
    go()
  }
})
big.innerHTML = TITLE.split(' ').map(w => `<i>${w}</i>`).join(' ')
for (const w of W) dress(w)
const settle = () => {
  root.classList.toggle('flies', !quiet.matches)
  ask()
  settle0()
  rise()
  D.set(0)
  paint()
}
fit()
settle()
document.fonts.ready.then(() => {
  fit()
  paint()
})
addEventListener('scroll', ask, { passive: true })
addEventListener('resize', () => {
  fit()
  ask()
  paint()
})
document.addEventListener('visibilitychange', () => {
  films()
  go()
})
// whatever is drawn for the first time makes the graphics chip stop and get ready for it. So everything is drawn once at the start,
// behind the still picture of the beach and far too faint to be seen
const rehearse = async () => {
  const f = [W[0].tiny, W[0].big]
  const next = () => new Promise(requestAnimationFrame)
  f.forEach(fetchFilm)
  await Promise.race([Promise.all(f.map(v => v.readyState > 1 || new Promise(r => v.addEventListener('loadeddata', r, { once: true })))), new Promise(r => setTimeout(r, 1500))])
  if (scrollY < 2 && !document.hidden) {
    stage.classList.add('faint')
    melt.style.opacity = .004
    melt.style.transform = 'none'
    rehearsing = true
    await Promise.all([...whole.querySelectorAll('img')].map(i => i.decode().catch(() => {})))
    for (const [o, t, b] of [[0, 0, 0], [0, .2, 0], [0, .6, .1], [0, 1, .4], [0, 1, 1], [.35, 1, 1], [.7, 1, 1], [1, 1, 1], [1.5, 1, 1], [2, 1, 1]])
      for (let k = 0; k < 2 && scrollY < 2; k++) {
        draw(o, t, b, b)
        await next()
      }
    rehearsing = false
    melt.gone = undefined
    melt.style.opacity = ''
    stage.classList.remove('faint')
  }
  ready = true
  ask()
  paint()
  setTimeout(wake, 700)
}
if (!quiet.matches && !navigator.connection?.saveData && scrollY < 2) rehearse()
else {
  ready = true
  settle()
}
