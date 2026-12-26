import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.{ts,tsx}', 'apps/web/test/**/*.test.{ts,tsx}', 'apps/mcp-server/test/**/*.test.ts'],
    // A note's blocks in parts compared by what they hold (packages/core/test/setup.ts).
    setupFiles: ['packages/core/test/setup.ts'],
    // Every file runs at once, one worker each: on a test laptop four tests that take 0.4 to 1.3 s alone passed the
    // default 5 s in a full run (24 October 2026). A real hang still fails, at 20 s.
    testTimeout: 20_000,
    // A test that takes seconds and tries no random cases is tagged slow, and left out of the quick tests
    // (vitest.quick.config.ts).
    tags: [{ name: 'slow', description: 'Not run at every commit: only in the full run' }],
    // A test may read a stylesheet's text (?raw), to check it agrees with the code.
    css: { include: [/theme\.css/u] },
  },
})
