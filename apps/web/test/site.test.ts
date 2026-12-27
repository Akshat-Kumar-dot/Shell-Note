// The check the website's workflow runs on every built page before publishing it (scripts/check-site.mjs): a page
// must say its encoding once and early, carry its content security policy before anything that loads or runs, take
// scripts from the site alone, and hold no script of its own but JSON-LD, data that a browser never runs.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { PAGES, problemsOf, problemsOfSite } from '../../../scripts/check-site.mjs'
import { LANDING_POLICY } from '../landing/vite.config.js'
import { websitePolicy } from '../vite.config.js'

const encoding = '<meta charset="UTF-8">'
const page = (head: string, body = '<div id="root"></div>'): string => `<!doctype html><html lang="en"><head>${encoding}${head}</head><body>${body}</body></html>`
const policy = (content = websitePolicy()): string => `<meta http-equiv="Content-Security-Policy" content="${content}">`
const app = '<script type="module" crossorigin src="/assets/index-abc.js"></script><link rel="stylesheet" crossorigin href="/assets/index-abc.css">'
const data = (words: string): string => `<script type="application/ld+json">${words}</script>`
const site = '{"@context":"https://schema.org","@type":"WebSite","name":"Example","url":"https://example.com/"}'

describe('the built website, before it is published', () => {
  it('passes as the build makes it: the encoding, the policy, then the app', () => {
    expect(problemsOf(page(`${policy()}<script defer src="/no-compiled-checks.js"></script><title>ShellNote</title>${app}`))).toEqual([])
    // The build writes each quote in the tag as &#39;, which a browser reads back as the quote.
    expect(problemsOf(page(`${policy(websitePolicy().replaceAll("'", '&#39;'))}${app}`))).toEqual([])
    // Another meta tag before it changes nothing: only what could load or run counts.
    expect(problemsOf(page(`<meta name="viewport" content="width=device-width">${policy()}${app}`))).toEqual([])
  })

  it('lets a JSON-LD block through, as data a browser never runs, and nothing else written in a script tag', () => {
    expect(problemsOf(page(`${policy()}${app}${data(site)}`))).toEqual([])
    // What looks like a handler inside its words is data too.
    expect(problemsOf(page(`${policy()}${app}${data('{"description":"a onclick=b"}')}`))).toEqual([])
    expect(problemsOf(page(`${policy()}${app}${data('window.x = 1')}`))[0]).toMatch(/^a script is written into the page/u)
    expect(problemsOf(page(`${policy()}${app}${data('{"name":"<b>x</b>"}')}`))[0]).toMatch(/^a script is written into the page/u)
    expect(problemsOf(page(`${policy()}${app}<script type="text/plain">{}</script>`))[0]).toMatch(/^a script is written into the page/u)
    // Still a script tag: the policy comes before it too.
    expect(problemsOf(page(`${data(site)}${policy()}${app}`))[0]).toMatch(/^the policy comes after <script/u)
  })

  it('refuses a page that does not say its encoding, says it twice, or says it after its first 1024 bytes', () => {
    expect(problemsOf(`<!doctype html><html lang="en"><head>${policy()}${app}</head><body></body></html>`)).toEqual(['the page does not say its character encoding'])
    expect(problemsOf(page(`${policy()}${encoding}${app}`))).toEqual(['the page says its character encoding more than once'])
    const late = `<!doctype html><html lang="en"><head>${policy()}<title>${'x'.repeat(1024)}</title>${encoding}${app}</head><body></body></html>`
    expect(problemsOf(late)).toEqual(['the page says its character encoding after its first 1024 bytes'])
  })

  it('refuses a page with no policy, or one that comes after a script or a stylesheet', () => {
    expect(problemsOf(page(app))).toEqual(['the page has no content security policy'])
    expect(problemsOf(page(`${app}${policy()}`))[0]).toMatch(/^the policy comes after <script/u)
    expect(problemsOf(page(`<link rel="stylesheet" href="/a.css">${policy()}${app}`))[0]).toMatch(/^the policy comes after <link/u)
  })

  it('refuses a policy that lets scripts in from elsewhere, or code made at run time', () => {
    const wider = websitePolicy().replace("script-src 'self'", "script-src 'self' https://www.youtube.com")
    expect(problemsOf(page(`${policy(wider)}${app}`))).toEqual(["script-src is 'self' https://www.youtube.com: it must be 'self' alone"])
    const made = websitePolicy().replace("script-src 'self'", "script-src 'self' 'unsafe-eval'")
    expect(problemsOf(page(`${policy(made)}${app}`))).toContain('the policy allows code made at run time')
    expect(problemsOf(page(`${policy("default-src 'self'")}${app}`)).length).toBeGreaterThan(0)
  })

  it('refuses a script written into the page, one from another site, a handler in a tag, a base address', () => {
    expect(problemsOf(page(`${policy()}${app}<script>window.x = 1</script>`))[0]).toMatch(/^a script is written into the page/u)
    expect(problemsOf(page(`${policy()}${app}<script src="https://example.com/a.js"></script>`))).toEqual(['a script comes from another site: https://example.com/a.js'])
    expect(problemsOf(page(`${policy()}${app}<script src="//example.com/a.js"></script>`))).toEqual(['a script comes from another site: //example.com/a.js'])
    expect(problemsOf(page(`${policy()}${app}`, '<div id="root" onclick="x()"></div>'))).toEqual(['a tag of the page has a handler written into it'])
    expect(problemsOf(page(`${policy()}<base href="https://example.com/">${app}`))).toContain('the page sets a base address')
  })
})

describe('the pages beside the app, which share its address and so could read the notes', () => {
  it('pass with the main page’s own policy, or with one that refuses everything', () => {
    expect(problemsOf(page(`${policy(LANDING_POLICY)}${app}`), { closed: true })).toEqual([])
    expect(problemsOf(page(policy("default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'"), ''), { closed: true })).toEqual([])
  })

  it('are refused with the app’s policy, or any that lets another site in', () => {
    expect(problemsOf(page(`${policy()}${app}`), { closed: true })).toEqual(expect.arrayContaining([expect.stringMatching(/^connect-src is/u), expect.stringMatching(/^frame-src is/u)]))
    const wider = LANDING_POLICY.replace("default-src 'self'", "default-src 'self'; img-src 'self' https://example.com")
    expect(problemsOf(page(`${policy(wider)}${app}`), { closed: true })).toEqual(['the policy of a page beside the notes lets in https://example.com'])
  })
})

describe('the built site as a whole', () => {
  let folder = ''
  afterEach(() => rmSync(folder, { recursive: true, force: true }))

  /** A small site with every page it must have, and the files changed as asked (undefined: left out). */
  const site = (changed: Record<string, string | undefined> = {}): string => {
    folder = mkdtempSync(join(tmpdir(), 'shellnote-site-'))
    const plain = page(policy(LANDING_POLICY), '<a href="/">Home</a>')
    const files: Record<string, string | undefined> = {
      ...Object.fromEntries(PAGES.map((name) => [name, plain])),
      'index.html': page(`${policy(LANDING_POLICY)}<script src="/old-links.js"></script>`, '<a href="/app/">Open</a>'),
      'app/index.html': page(policy()),
      'old-links.js': '',
      ...changed,
    }
    for (const [name, text] of Object.entries(files)) {
      if (text === undefined) continue
      mkdirSync(dirname(join(folder, name)), { recursive: true })
      writeFileSync(join(folder, name), text)
    }
    return folder
  }

  it('passes with every page in place, and checks the app’s page by the app’s rules', () => {
    expect(problemsOfSite(site())).toEqual([])
  })

  it('says which page is missing, or which is not safe', () => {
    expect(problemsOfSite(site({ 'terms.html': undefined }))).toEqual(['terms.html: the page is missing'])
    rmSync(folder, { recursive: true, force: true })
    expect(problemsOfSite(site({ 'more/index.html': page('') }))).toEqual(['more/index.html: the page has no content security policy'])
  })

  it('says when a page asks for a file that is not there', () => {
    expect(problemsOfSite(site({ 'terms.html': page(policy(LANDING_POLICY), '<a href="/gone.html">x</a><a href="/privacy.html#a">y</a>') }))).toEqual(['terms.html: /gone.html is not there'])
  })

  it('says when a style asks for a picture or a font that is not there', () => {
    expect(problemsOfSite(site({ 'assets/a.css': 'a{background:url(/pictures/gone.webp)}@font-face{src:url("a/b.woff2")}b{background:url(../old-links.js)}' }))).toEqual([
      'assets/a.css: /pictures/gone.webp is not there',
      'assets/a.css: a/b.woff2 is not there',
    ])
  })

  it('wants the old links sent on before anything else of the main page', () => {
    const late = page(`${policy(LANDING_POLICY)}<script defer src="/old-links.js"></script>`)
    expect(problemsOfSite(site({ 'index.html': late }))).toEqual(['index.html: the first script must be /old-links.js, run at once'])
  })
})

it('the main page asks for the open notes by the name the app keeps them under', () => {
  const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8')
  const name = /const OPEN = '([^']+)'/u.exec(read('../src/shell/state.ts'))![1]!
  expect(read('../landing/public/visitor.js')).toContain(`kept('${name}')`)
})
