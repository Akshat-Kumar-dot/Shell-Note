// Run before every test file. A note's blocks kept in parts are equal to another's, or to a plain object of blocks,
// when they hold the same blocks under the same ids, as two plain objects of them would be.
import { expect } from 'vitest'
import { Blocks } from '../src/blocks.js'

expect.addEqualityTesters([
  function sameBlocks(a: unknown, b: unknown, testers) {
    const [left, right] = [a instanceof Blocks, b instanceof Blocks]
    if (!left && !right) return undefined
    return this.equals(left ? (a as Blocks).toJSON() : a, right ? (b as Blocks).toJSON() : b, testers)
  },
])
