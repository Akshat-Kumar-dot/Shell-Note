// Zod is told, before it starts, not to make its checks into code at run time, which the app's policy refuses: what
// public/no-compiled-checks.js says to the page, said in the worker, which has a global of its own.
const zod = globalThis as { __zod_globalConfig?: object }
zod.__zod_globalConfig = { ...zod.__zod_globalConfig, jitless: true }
