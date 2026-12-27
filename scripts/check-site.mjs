// The website as built, every page of it, checked before it is published: a page carries the content security policy in
// a meta tag (its host sends no header of the site's own), before any script or stylesheet; the policy takes scripts
// from the site alone; the page has no script written into it and none from another site; and it says its character
// encoding once, within its first 1024 bytes, as HTML asks. One thing written in a script tag passes: a JSON-LD block,
// data for search engines, which a browser never runs.
//
// Every page but the app's own (app/) keeps to more: it reaches no other site at all. They share the app's address, so
// a browser would let a script on any of them read the notes. And what a page asks of the site is there.
//
//   node scripts/check-site.mjs apps/web/dist
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

/** The pages the site must have, each a file in its folder. */
export const PAGES = ['index.html', 'app/index.html', 'terms.html', 'privacy.html', '404.html']

/**
 * Whether a script tag holds JSON-LD alone: its type says so (a browser keeps a script of any type but JavaScript's as
 * data, and never runs it), it names no file, its words are JSON, and they hold no `<` that could close the tag early.
 */
function isJsonLd(attributes, body) {
  const type = /\btype\s*=\s*["']?([^"'\s>]+)/iu.exec(attributes)?.[1]
  if (type?.toLowerCase() !== 'application/ld+json' || /\bsrc\s*=/iu.test(attributes) || body.includes('<')) return false
  try {
    JSON.parse(body)
    return true
  } catch {
    return false
  }
}

/**
 * What is wrong with a built page, as sentences; none when it is as it should be. `closed`: a page that may reach no
 * other site, as every page but the app's.
 */
export function problemsOf(html, { closed = false } = {}) {
  const problems = []
  const head = /<head[^>]*>([\s\S]*?)<\/head>/iu.exec(html)?.[1] ?? ''
  const tags = [...head.matchAll(/<(meta|script|link|style|base)\b[^>]*>/giu)].map((match) => match[0])
  const policyAt = tags.findIndex((tag) => /http-equiv\s*=\s*["']?content-security-policy/iu.test(tag))
  if (policyAt === -1) return ['the page has no content security policy']
  const before = tags.slice(0, policyAt).filter((tag) => !/^<meta\b/iu.test(tag))
  if (before.length > 0) problems.push(`the policy comes after ${before[0]}: it holds only for what follows it`)
  // As a browser reads the tag: the build writes a quote inside it as &#39;.
  const policy = (/content\s*=\s*"([^"]*)"/iu.exec(tags[policyAt])?.[1] ?? '').replace(/&#39;|&#x27;|&apos;/giu, "'").replace(/&quot;/giu, '"').replace(/&amp;/giu, '&')
  const directive = (name) => policy.split(';').map((part) => part.trim().split(/\s+/u)).find((part) => part[0] === name)?.slice(1)
  const scripts = directive('script-src')
  // A page with nothing to run may refuse everything it does not name.
  const nothing = (directive('default-src') ?? []).join(' ') === "'none'"
  if (!(nothing && !scripts) && scripts?.join(' ') !== "'self'") problems.push(`script-src is ${scripts ? scripts.join(' ') : 'missing'}: it must be 'self' alone`)
  if (!nothing && (directive('default-src') ?? []).join(' ') !== "'self'") problems.push("default-src must be 'self'")
  if ((directive('object-src') ?? (nothing ? ["'none'"] : [])).join(' ') !== "'none'") problems.push("object-src must be 'none'")
  if ((directive('base-uri') ?? []).join(' ') !== "'none'") problems.push("base-uri must be 'none'")
  if (/'unsafe-eval'|'unsafe-hashes'|'wasm-unsafe-eval'/u.test(policy)) problems.push('the policy allows code made at run time')
  if (closed) {
    for (const name of ['connect-src', 'frame-src', 'worker-src']) {
      const sources = (directive(name) ?? directive('default-src') ?? []).join(' ')
      if (sources !== "'none'") problems.push(`${name} is ${sources || 'missing'}: a page beside the notes must have 'none'`)
    }
    // Every source named is a word in quotes: none is another site, a scheme or a star.
    const others = policy.split(';').flatMap((part) => part.trim().split(/\s+/u).slice(1)).filter((source) => !/^'[^']*'$/u.test(source))
    if (others.length > 0) problems.push(`the policy of a page beside the notes lets in ${others.join(', ')}`)
  }
  if (/<base\b/iu.test(html)) problems.push('the page sets a base address')
  for (const [whole, attributes, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/giu)) {
    if (isJsonLd(attributes, body)) continue
    const src = /\bsrc\s*=\s*["']([^"']*)["']/iu.exec(attributes)?.[1]
    if (src === undefined || body.trim() !== '') problems.push(`a script is written into the page: ${whole.slice(0, 80)}`)
    else if (/^(?:[a-z][a-z0-9+.-]*:)?\/\//iu.test(src)) problems.push(`a script comes from another site: ${src}`)
  }
  // A JSON-LD block's words are data, never a tag's, so they are left out of the look for handlers.
  const tagsOnly = html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/giu, (whole, attributes, body) => (isJsonLd(attributes, body) ? '' : whole))
  if (/\son[a-z]+\s*=/iu.test(tagsOnly.replace(/content\s*=\s*"[^"]*"/giu, ''))) problems.push('a tag of the page has a handler written into it')
  // HTML asks for the tag that says the encoding to end within the page's first 1024 bytes, and for one such tag.
  const encodings = [...html.matchAll(/<meta\b[^>]*\bcharset\s*=[^>]*>/giu)]
  if (encodings.length === 0) problems.push('the page does not say its character encoding')
  else if (encodings.length > 1) problems.push('the page says its character encoding more than once')
  else if (new TextEncoder().encode(html.slice(0, encodings[0].index + encodings[0][0].length)).length > 1024) problems.push('the page says its character encoding after its first 1024 bytes')
  return problems
}

/** The files of the site a page asks for or leads to, as paths from the site's folder. */
function asked(html) {
  const tags = html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/giu, '<script$1></script>')
  return [...tags.matchAll(/\s(?:src|href)\s*=\s*["'](\/(?!\/)[^"'#?]*)/giu)].map(([, path]) => decodeURIComponent(path))
}

/** What is wrong with the built site, each with the page it is on. */
export function problemsOfSite(folder) {
  const pages = readdirSync(folder, { recursive: true }).map((name) => String(name).replaceAll('\\', '/')).filter((name) => /\.html?$/iu.test(name))
  const problems = PAGES.filter((page) => !pages.includes(page)).map((page) => `${page}: the page is missing`)
  for (const page of pages) {
    const html = readFileSync(join(folder, page), 'utf8')
    for (const problem of problemsOf(html, { closed: !page.startsWith('app/') })) problems.push(`${page}: ${problem}`)
    for (const path of new Set(asked(html))) {
      const file = join(folder, path)
      if (!existsSync(file) || (statSync(file).isDirectory() && !existsSync(join(file, 'index.html')))) problems.push(`${page}: ${path} is not there`)
    }
  }
  // The pictures and the fonts the styles ask for.
  const styles = readdirSync(folder, { recursive: true }).map((name) => String(name).replaceAll('\\', '/')).filter((name) => /\.css$/iu.test(name))
  for (const style of styles) {
    for (const [, path] of readFileSync(join(folder, style), 'utf8').matchAll(/url\(\s*["']?(?!data:|#)([^"')]+)/giu)) {
      if (!existsSync(path.startsWith('/') ? join(folder, path) : join(folder, style, '..', path))) problems.push(`${style}: ${path} is not there`)
    }
  }
  // Links to the app from when it was at the site's own address go on their way before anything of the main page loads.
  if (pages.includes('index.html')) {
    const first = /<script\b[^>]*>/iu.exec(readFileSync(join(folder, 'index.html'), 'utf8'))?.[0] ?? ''
    if (!/\ssrc\s*=\s*["']\/old-links\.js["']/iu.test(first) || /\s(?:async|defer|type)\b/iu.test(first)) problems.push('index.html: the first script must be /old-links.js, run at once')
  }
  return problems
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const folder = process.argv[2]
  if (!folder) {
    console.error('Use: node scripts/check-site.mjs <the built site folder>')
    process.exit(1)
  }
  const problems = problemsOfSite(folder)
  if (problems.length > 0) {
    console.error(`The built site is not safe to publish:\n${problems.map((problem) => `- ${problem}`).join('\n')}`)
    process.exit(1)
  }
  console.log('Every page says its encoding early, carries its policy before any script or stylesheet, and takes scripts from the site alone. The pages beside the app reach no other site.')
}
