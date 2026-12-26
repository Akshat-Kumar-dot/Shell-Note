import { mergeConfig } from 'vitest/config'
import every from './vitest.config.js'

// The tests to run at every commit (pnpm test:quick): all but the slow ones, and random cases for a second each. Every
// test runs in full with pnpm test, and on GitHub for every push.
export default mergeConfig(every, {
  test: {
    tagsFilter: ['!slow'],
    setupFiles: ['packages/core/test/quick.ts'],
  },
})
