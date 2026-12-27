import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'

/**
 * The main page's policy, stricter than the app's. The page shares its address with the app, so a browser would let a
 * script on it read the notes kept there: nothing on it comes from another site, it talks to none, and it shows none.
 */
export const LANDING_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "connect-src 'none'",
  "frame-src 'none'",
  "worker-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ')

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url))

/** The page's encoding, then its policy, as its first tags (as the app's own page has them: ../vite.config.ts). Not while developing: the dev server writes a script of its own into the page. */
const policyFirst: Plugin = {
  name: 'shellnote:landing-policy',
  apply: 'build',
  transformIndexHtml: (html) => ({
    html: html.replace(/^[^\S\n]*<meta\s+charset\b[^>]*>[^\S\n]*\r?\n/imu, ''),
    tags: [
      { tag: 'meta', attrs: { charset: 'UTF-8' }, injectTo: 'head-prepend' },
      { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: LANDING_POLICY }, injectTo: 'head-prepend' },
    ],
  }),
}

/** The app's own icons, at the site's address too: a browser and a search engine look for them there. */
const icons: Plugin = {
  name: 'shellnote:landing-icons',
  apply: 'build',
  generateBundle() {
    for (const name of ['favicon.ico', 'favicon.svg', 'favicon-512.png']) this.emitFile({ type: 'asset', fileName: name, source: readFileSync(here(`../public/${name}`)) })
  },
}

/**
 * The website's main page, with the terms and the privacy policy, built into apps/web/dist. The app is built into
 * apps/web/dist/app after it (`pnpm build` does both). The desktop app has none of this.
 */
export default defineConfig({
  root: here('.'),
  plugins: [policyFirst, icons],
  build: {
    outDir: here('../dist'),
    emptyOutDir: true,
    // Every picture stays a file: the page's policy refuses one written into a style.
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
    rolldownOptions: { input: [here('./index.html'), here('./terms.html'), here('./privacy.html')] },
  },
  server: { port: 5195, strictPort: true },
  // `pnpm site`: the whole website as built, at the address of `pnpm dev`, whose notes it shows.
  preview: { port: 5190, strictPort: true },
  // A page that does not exist is said not to exist, as on the website.
  appType: 'mpa',
})
