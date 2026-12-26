// Before every test file of the quick tests (vitest.quick.config.ts). A test of many random cases tries them for a second
// at most, and passes with those it had time for: other cases each run, and as many as the computer's speed allows. The
// full run tries every one of them.
import fc from 'fast-check'

fc.installGlobalPlugin(fc.interruptAfterTimeLimit(1000))
