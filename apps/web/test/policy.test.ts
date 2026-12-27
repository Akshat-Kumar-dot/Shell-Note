// The content security policy of the app's pages: one policy, kept in the desktop app's configuration, sent as a
// header by the app and carried by the website's own page in a meta tag (its host sends no header of the site's).
// These check what the policy must always say, whatever else changes: scripts from the app alone, none made at run
// time, no plug-ins, no base address, no form sent anywhere.
import { describe, expect, it } from 'vitest'
import { LANDING_POLICY } from '../landing/vite.config.js'
import { desktopPolicy, forWebsite, websitePolicy } from '../vite.config.js'

const directives = (policy: string): Map<string, string[]> => new Map(policy.split(';').map((part) => part.trim().split(/\s+/u)).map(([name, ...sources]) => [name!, sources]))

describe('the content security policy', () => {
  for (const [where, text] of [
    ['the desktop app', desktopPolicy()],
    ['the website', websitePolicy()],
  ] as const) {
    const policy = directives(text)

    it(`${where}: scripts come from the app itself and nowhere else, and none is made at run time`, () => {
      expect(policy.get('script-src')).toEqual(["'self'"])
      expect(policy.get('default-src')).toEqual(["'self'"])
      // No script-src-elem or script-src-attr of its own to widen it again.
      expect([...policy.keys()].filter((name) => name.startsWith('script-src'))).toEqual(['script-src'])
    })

    it(`${where}: no plug-ins, no base address, no form sent anywhere, fonts and media from the app`, () => {
      expect(policy.get('object-src')).toEqual(["'none'"])
      expect(policy.get('base-uri')).toEqual(["'none'"])
      expect(policy.get('form-action')).toEqual(["'none'"])
      expect(policy.get('font-src')).toEqual(["'self'"])
      // Pictures from the note itself, never from the web: one fetched tells its site the note was opened.
      expect(policy.get('img-src')).toEqual(["'self'", 'data:', 'blob:'])
      expect(policy.get('media-src')).toEqual(["'self'", 'blob:'])
      // A frame shows a page of the web, or a PDF kept in the note; never the app itself.
      expect(policy.get('frame-src')).toEqual(['blob:', 'https:', 'http:'])
    })

    it(`${where}: nothing unsafe but styles written into a tag, which run no code`, () => {
      const unsafe = [...policy].flatMap(([name, sources]) => sources.filter((source) => source.startsWith("'unsafe-") || source === '*' || source === "'wasm-unsafe-eval'").map((source) => `${name} ${source}`))
      expect(unsafe).toEqual(["style-src 'unsafe-inline'"])
    })
  }

  it('the desktop app: no other page may frame it, and its page reaches Rust', () => {
    const policy = directives(desktopPolicy())
    expect(policy.get('frame-ancestors')).toEqual(["'none'"])
    expect(policy.get('connect-src')).toEqual(expect.arrayContaining(['ipc:', 'http://ipc.localhost']))
  })

  it('a worker runs in the desktop app alone, from the app’s own files and never from what a page made', () => {
    expect(directives(desktopPolicy()).get('worker-src')).toEqual(["'self'"])
    expect(directives(websitePolicy()).get('worker-src')).toEqual(["'none'"])
  })

  it('the website: what a meta tag cannot say is left out, and there is no channel to Rust', () => {
    const policy = directives(websitePolicy())
    // A browser passes over the whole of frame-ancestors, report-uri and sandbox in a meta tag, and warns of each.
    for (const header of ['frame-ancestors', 'report-uri', 'report-to', 'sandbox']) expect(policy.has(header), header).toBe(false)
    expect(policy.get('connect-src')).not.toEqual(expect.arrayContaining(['ipc:']))
    expect(policy.get('connect-src')).not.toEqual(expect.arrayContaining(['http://ipc.localhost']))
    // No quote could end the tag's attribute early.
    expect(websitePolicy()).not.toMatch(/["<>]/u)
  })

  it('the website as built carries it in its page, after its encoding and before anything else, and only as built', () => {
    expect(forWebsite.apply).toBe('build')
    type Tag = { tag: string; attrs: Record<string, string | boolean>; injectTo: string }
    const build = forWebsite.transformIndexHtml as (html: string) => { html: string; tags: Tag[] }
    const { html, tags } = build('<!doctype html>\r\n<html lang="en">\r\n  <head>\r\n    <meta charset="UTF-8" />\r\n    <title>t</title>\r\n  </head>\r\n</html>')
    // The encoding first, moved from its place in the page, its line and all: HTML wants it within the first 1024 bytes.
    expect(tags[0]).toEqual({ tag: 'meta', attrs: { charset: 'UTF-8' }, injectTo: 'head-prepend' })
    expect(html).toBe('<!doctype html>\r\n<html lang="en">\r\n  <head>\r\n    <title>t</title>\r\n  </head>\r\n</html>')
    // Sharing a line with other tags, the tag alone goes.
    expect(build('<head><meta charset="utf-8"><title>t</title></head>').html).toBe('<head><title>t</title></head>')
    expect(tags[1]).toEqual({ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: websitePolicy() }, injectTo: 'head-prepend' })
    // Then Zod is told not to make code at run time, which the policy refuses (public/no-compiled-checks.js).
    expect(tags[2]).toMatchObject({ tag: 'script', attrs: { src: '/no-compiled-checks.js' }, injectTo: 'head-prepend' })
  })

  it('the app at /app/ finds the script that comes first beside it', () => {
    const learn = forWebsite.configResolved as unknown as (config: { base: string }) => void
    const build = forWebsite.transformIndexHtml as unknown as (html: string) => { tags: { attrs: Record<string, unknown> }[] }
    learn({ base: '/app/' })
    expect(build('<head></head>').tags[2]!.attrs.src).toBe('/app/no-compiled-checks.js')
    learn({ base: '/' })
    expect(build('<head></head>').tags[2]!.attrs.src).toBe('/no-compiled-checks.js')
  })

  it('the main page, which shares its address with the notes, reaches no other site at all', () => {
    const policy = directives(LANDING_POLICY)
    for (const name of ['connect-src', 'frame-src', 'worker-src', 'object-src', 'base-uri', 'form-action']) expect(policy.get(name), name).toEqual(["'none'"])
    expect(policy.get('script-src')).toEqual(["'self'"])
    expect(LANDING_POLICY).not.toMatch(/https?:|data:|blob:|\*|["<>]/u)
  })
})
