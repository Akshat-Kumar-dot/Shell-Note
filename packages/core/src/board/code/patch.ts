// A change made on the board by hand, carried into the code that is shown beside it: only the statements it makes untrue
// are written again, and what is new comes after the others. Everything else stays as it was typed: its spaces, its
// comments, its order. What comes out reads as the board does; when some odd code cannot be mended so, the whole is
// written again.
import type { CodeChart, CodeLink, CodeNode } from './change.js'
import { readCode } from './mean.js'
import { ownArea, ownHead, ownLink, ownStep, readOwn, writeOwn, type OwnLine } from './own.js'
import type { LinkRef, Statement, StepRef } from './parse.js'
import { FLOW_CODE, linkText, stepText, writeCode } from './write.js'

interface Edit {
  from: number
  to: number
  text: string
}
type Chain = Extract<Statement, { kind: 'chain' }>

const pairOf = (link: { from: string; to: string }): string => `${link.from}>${link.to}`
const sameLook = (a: CodeLink, b: CodeLink): boolean => a.label === b.label && a.line === b.line && a.head === b.head
const sameStep = (a: CodeNode, b: CodeNode): boolean => a.shape === b.shape && a.md === b.md

/** Whether two charts say the same, whatever the order they say it in. `places`: their places, sizes, colours, curves and areas too. */
export function sameChart(a: CodeChart, b: CodeChart, places = false): boolean {
  if (a.nodes.length !== b.nodes.length || a.links.length !== b.links.length) return false
  const [nodes, links] = [new Map(b.nodes.map((node) => [node.key, node])), new Map(b.links.map((link) => [pairOf(link), link]))]
  const sameSpot = (x: CodeNode, y: CodeNode): boolean => x.color === y.color && (!x.at || !y.at || (x.at.x === y.at.x && x.at.y === y.at.y)) && (!x.size || !y.size || (x.size.w === y.size.w && x.size.h === y.size.h))
  return (
    a.nodes.every((node) => nodes.has(node.key) && sameStep(node, nodes.get(node.key)!) && (!places || sameSpot(node, nodes.get(node.key)!))) &&
    a.links.every((link) => links.has(pairOf(link)) && sameLook(link, links.get(pairOf(link))!) && (!places || link.path === links.get(pairOf(link))!.path)) &&
    (!places || JSON.stringify((a.areas ?? []).map(ownArea).sort()) === JSON.stringify((b.areas ?? []).map(ownArea).sort()))
  )
}

/** The text with each edit made; edits do not lie on one another. */
function edited(src: string, edits: readonly Edit[]): string {
  let out = ''
  let at = 0
  for (const { from, to, text } of [...edits].sort((a, b) => a.from - b.from || a.to - b.to)) {
    out += src.slice(at, from) + text
    at = to
  }
  return out + src.slice(at)
}

/** Where a line of the text begins and ends, its line break left out of the end. */
const lineStart = (src: string, at: number): number => Math.max(src.lastIndexOf('\n', at - 1), src.lastIndexOf('\r', at - 1)) + 1
function lineEnd(src: string, at: number): number {
  const found = /[\r\n]/u.exec(src.slice(at))
  return found ? at + found.index : src.length
}
const breakOf = (src: string): string => /\r\n|\r|\n/u.exec(src)?.[0] ?? '\n'

/** The edit that takes a statement out: its line with it when it is alone there, else the ; that parted it from the others. */
function without(src: string, { from, to }: { from: number; to: number }): Edit {
  const [start, end] = [lineStart(src, from), lineEnd(src, to)]
  if (src.slice(start, from).trim() === '' && /^\s*;?\s*$/u.test(src.slice(to, end))) {
    const after = /^(?:\r\n|\r|\n)/u.exec(src.slice(end))?.[0].length ?? 0
    // The last line goes with the break before it.
    const before = after === 0 ? (/(?:\r\n|\r|\n)$/u.exec(src.slice(0, start))?.[0].length ?? 0) : 0
    return { from: start - before, to: end + after, text: '' }
  }
  const after = /^\s*;[^\S\r\n]*/u.exec(src.slice(to, end))?.[0].length ?? 0
  return { from, to: to + after, text: '' }
}

/** What came in, changed and went between two charts, for their steps and their links. */
function differences(before: CodeChart, after: CodeChart) {
  const [wasNode, isNode] = [new Map(before.nodes.map((node) => [node.key, node])), new Map(after.nodes.map((node) => [node.key, node]))]
  const [wasLink, isLink] = [new Map(before.links.map((link) => [pairOf(link), link])), new Map(after.links.map((link) => [pairOf(link), link]))]
  return { wasNode, isNode, wasLink, isLink }
}

/**
 * The code of a Mermaid flowchart after the board changed from `before`, the chart the code last meant, to `after`.
 * Code with a mistake in it keeps the mistake, and is mended round it.
 */
export function patchCode(src: string, before: CodeChart, after: CodeChart, most?: number): string {
  if (sameChart(before, after)) return src
  const reading = { ...(most === undefined ? {} : { most }), empty: true }
  const { tree, problems, chart } = readCode(src, reading)
  /** The code meant what the board was: then it must mean what the board is, once mended. Typed on since, it need not. */
  const inStep = problems.length === 0 && sameChart(chart, before)
  const { wasNode, isNode, wasLink, isLink } = differences(before, after)
  const chains = tree.statements.filter((each): each is Chain => each.kind === 'chain')
  if (chains.length === 0 && problems.length === 0) return writeCode(after)
  const refs = chains.flatMap((chain) => chain.groups.flat())
  const edits: Edit[] = []
  const dropped = new Set<Statement>()

  // The words and shape of a step are those of the last place that gives them.
  const said = new Map<string, StepRef[]>()
  for (const ref of refs) said.set(ref.key, [...(said.get(ref.key) ?? []), ref])
  /** What stands in the text for a step now, by where it stood; and by its name, when no place says its words yet. */
  const anew = new Map<StepRef, string>()
  const bare = new Map<string, StepRef>()
  for (const [key, node] of isNode) {
    const was = wasNode.get(key)
    const places = said.get(key)
    if (!was || sameStep(was, node) || !places) continue
    const giving = places.filter((ref) => ref.shape !== undefined)
    const ref = giving.at(-1) ?? places[0]!
    if (giving.length === 0) bare.set(key, ref)
    anew.set(ref, stepText(node, giving.length > 1) + (/:::[\w-]+$/u.exec(src.slice(ref.from, ref.to))?.[0] ?? ''))
  }
  /** A step written once more: words another place says over again after it are left out. */
  const textOf = (ref: StepRef): string => {
    const last = said.get(ref.key)!.findLast((each) => each.shape !== undefined && each.words !== undefined)
    return anew.get(ref) ?? (last && last !== ref && last.from > ref.from ? ref.key : src.slice(ref.from, ref.to))
  }

  /** The links one arrow makes between two groups, each as the board has it now: kept, changed, or gone. */
  const joins = (chain: Chain, i: number): { a: StepRef; b: StepRef; now: CodeLink | undefined; kept: boolean }[] => {
    const link = chain.links[i]!
    if (link.hidden) return []
    return chain.groups[i]!.flatMap((a) =>
      chain.groups[i + 1]!.flatMap((b) => {
        const ways: [StepRef, StepRef][] = link.back ? [[b, a]] : link.both ? [[a, b], [b, a]] : [[a, b]]
        return ways.filter(([x, y]) => x.key !== y.key).map(([x, y]) => {
          const pair = `${x.key}>${y.key}`
          const [was, now] = [wasLink.get(pair), isLink.get(pair)]
          // One the board never had was typed since, and stays.
          return { a: x, b: y, now, kept: was === undefined || (now !== undefined && sameLook(was, now)) }
        })
      }),
    )
  }
  const written = (link: LinkRef): string => src.slice(link.from, link.to)

  /** How many places still name each step: the last one to go is written on its own. */
  const mentioned = new Map<string, number>()
  for (const { key } of refs) mentioned.set(key, (mentioned.get(key) ?? 0) + 1)

  for (const chain of chains) {
    const parts = chain.links.map((_, i) => joins(chain, i))
    const lost = chain.groups.flat().some((ref) => wasNode.has(ref.key) && !isNode.has(ref.key))
    const mended = parts.map((pairs, i) => {
      if (pairs.every((pair) => pair.kept)) return undefined
      const [pair] = pairs
      return pairs.length === 1 && pair!.now && !chain.links[i]!.back ? linkText(pair!.now) : null
    })
    if (!lost && mended.every((each) => each !== null)) {
      for (const ref of chain.groups.flat()) if (anew.has(ref)) edits.push({ from: ref.from, to: ref.to, text: anew.get(ref)! })
      for (const [i, text] of mended.entries()) if (text != null) edits.push({ from: chain.links[i]!.from, to: chain.links[i]!.to, text })
      continue
    }

    // Written again, in as many statements as it takes: each step whole the first time.
    const [start, end] = [lineStart(src, chain.from), lineEnd(src, chain.to)]
    const alone = src.slice(start, chain.from).trim() === '' && src.slice(chain.to, end).trim() === ''
    const between = alone ? breakOf(src) + src.slice(start, chain.from) : '; '
    const whole = new Set<StepRef>()
    const once = new Set<string>()
    const here = new Set(chain.groups.flat())
    const name = (ref: StepRef): string => {
      if (whole.has(ref) || (once.has(ref.key) && ref.shape === undefined)) return ref.key
      const first = bare.get(ref.key)
      whole.add(ref)
      once.add(ref.key)
      return textOf(first && here.has(first) ? first : ref)
    }
    const left = chain.groups.map((group) => group.filter((ref) => isNode.has(ref.key) || !wasNode.has(ref.key)))
    const out: string[] = []
    let piece = ''
    let joined = false
    /** The statement so far, and the links of its last steps that are written apart. A step joined to nothing here is still said when it says its words here, or is said nowhere else. */
    const finish = (group: readonly StepRef[], pairs: readonly { a: StepRef; b: StepRef; now: CodeLink | undefined }[] = []): void => {
      if (joined) out.push(piece)
      piece = ''
      joined = false
      const linked = pairs.filter((pair) => pair.now)
      const inLink = new Set(linked.flatMap(({ a, b }) => [a, b]))
      const saying = group.filter((ref) => !whole.has(ref) && !inLink.has(ref) && (ref.shape !== undefined || (anew.has(ref) && !once.has(ref.key))))
      if (saying.length > 0) out.push(saying.map(name).join(' & '))
      for (const { a, b, now } of linked) out.push(`${name(a)} ${linkText(now!)} ${name(b)}`)
      const last: StepRef[] = []
      for (const ref of group) {
        if (once.has(ref.key)) continue
        const places = mentioned.get(ref.key)!
        if (places === 1) last.push(ref)
        else mentioned.set(ref.key, places - 1)
      }
      if (last.length > 0) out.push(last.map(name).join(' & '))
    }
    for (const [i, group] of left.entries()) {
      const pairs = i === 0 ? [] : parts[i - 1]!.filter((pair) => left[i - 1]!.includes(pair.a) || left[i - 1]!.includes(pair.b)).filter((pair) => group.includes(pair.a) || group.includes(pair.b))
      const link = chain.links[i - 1]
      if (link && group.length > 0 && left[i - 1]!.length > 0 && pairs.every((pair) => pair.kept)) {
        if (!joined && piece === '') piece = left[i - 1]!.map(name).join(' & ')
        piece += ` ${written(link)} ${group.map(name).join(' & ')}`
        joined = true
        continue
      }
      if (i > 0) finish(left[i - 1]!, pairs)
    }
    finish(left.at(-1)!)
    if (out.length === 0) {
      dropped.add(chain)
      edits.push(without(src, chain))
    }
    else edits.push({ from: chain.from, to: chain.to, text: out.join(between) })
  }

  // What is new, after the last line of steps, links or groups.
  const fresh = new Map([...isNode].filter(([key]) => !wasNode.has(key) && !said.has(key)))
  const named = (key: string): string => {
    const node = fresh.get(key)
    fresh.delete(key)
    return node ? stepText(node) : key
  }
  const known = new Set(chains.flatMap((chain) => chain.links.flatMap((_, i) => joins(chain, i).map(({ a, b }) => `${a.key}>${b.key}`))))
  const more = [...isLink].flatMap(([pair, link]) => (wasLink.has(pair) || known.has(pair) ? [] : [`${named(link.from)} ${linkText(link)} ${named(link.to)}`]))
  more.push(...[...fresh.keys()].map(named))
  if (more.length > 0) {
    const last = tree.statements.filter((each) => !dropped.has(each) && (each.kind === 'chain' || each.kind === 'group' || each.kind === 'head' || (each.kind === 'other' && src.slice(each.from, each.to) === 'end'))).at(-1)
    const at = last ? lineEnd(src, last.to) : src.trimEnd().length
    const [example] = chains
    const indent = example ? (/^[^\S\r\n]*/u.exec(src.slice(lineStart(src, example.from), example.from))?.[0] ?? '') : '  '
    edits.push({ from: at, to: at, text: more.map((line) => `${breakOf(src)}${indent}${line}`).join('') })
  }
  const out = edited(src, edits)
  if (!inStep) return out
  const check = readCode(out, reading)
  return check.problems.length === 0 && sameChart(check.chart, after) ? out : writeCode({ ...after, flow: check.chart.flow })
}

/** The way a flowchart runs, written into its code: in its first line, or in one before all others. */
export function turnCode(src: string, chart: CodeChart): string {
  const head = readCode(src, { empty: true }).tree.statements.find((each) => each.kind === 'head')
  if (!head) return `flowchart ${FLOW_CODE[chart.flow]}${breakOf(src)}${src}`
  const first = /^\S+/u.exec(src.slice(head.from, head.to))![0]
  return edited(src, [{ from: head.from, to: head.to, text: `${first} ${FLOW_CODE[chart.flow]}` }])
}

/** ShellNote's own code after the board changed: each line that is no longer true written again, or taken out. */
export function patchOwn(src: string, before: CodeChart, after: CodeChart, most?: number): string {
  if (sameChart(before, after, true) && before.flow === after.flow) return src
  const { lines, problems, chart } = readOwn(src, most)
  const inStep = problems.length === 0 && sameChart(chart, before, true)
  const edits: Edit[] = []
  const dropped = new Set<OwnLine>()
  const drop = (line: OwnLine): void => {
    dropped.add(line)
    edits.push(without(src, line))
  }
  if (lines.length === 0 && problems.length === 0) return writeOwn(after)
  const { wasNode, isNode, wasLink, isLink } = differences(before, after)
  const said = { steps: new Set<string>(), links: new Set<string>() }
  const areas = [...(after.areas ?? [])]
  const areaLines: Extract<(typeof lines)[number], { kind: 'area' }>[] = []
  const rewrite = (line: { from: number; to: number }, text: string): void => {
    if (src.slice(line.from, line.to) !== text) edits.push({ from: line.from, to: line.to, text })
  }
  for (const line of lines) {
    if (line.kind === 'head') {
      if (line.flow !== after.flow) rewrite(line, ownHead(after.flow))
    } else if (line.kind === 'step') {
      const { node } = line
      const now = isNode.get(node.key)
      said.steps.add(node.key)
      if (!now) {
        if (wasNode.has(node.key)) drop(line)
        continue
      }
      // A place or a size it does not say stays unsaid.
      const { at, size, ...rest } = now
      const next: CodeNode = { ...rest, ...(node.at && at ? { at } : {}), ...(node.size && size ? { size } : {}) }
      if (ownStep(node) !== ownStep(next)) rewrite(line, ownStep(next))
    } else if (line.kind === 'link') {
      const { link } = line
      const pairs = line.both ? [link, { ...link, from: link.to, to: link.from }] : [link]
      const kept = pairs.flatMap((pair) => isLink.get(pairOf(pair)) ?? (wasLink.has(pairOf(pair)) ? [] : [pair]))
      for (const pair of pairs) said.links.add(pairOf(pair))
      if (kept.length === 0) drop(line)
      else if (kept.length !== pairs.length || kept.some((pair, i) => ownLink(pair) !== ownLink(pairs[i]!))) rewrite(line, kept.map(ownLink).join(breakOf(src) + src.slice(lineStart(src, line.from), line.from)))
    } else areaLines.push(line)
  }
  // Areas have no names of their own: each line's is the one of its name, else the next there is.
  const same = areaLines.map(({ area }) => {
    const i = areas.findIndex((each) => ownArea(each) === ownArea(area))
    return i < 0 ? undefined : areas.splice(i, 1)[0]
  })
  const byName = areaLines.map(({ area }, i) => {
    const j = same[i] ? -1 : areas.findIndex((each) => each.name === area.name)
    return same[i] ?? (j < 0 ? undefined : areas.splice(j, 1)[0])
  })
  for (const [i, line] of areaLines.entries()) {
    const now = byName[i] ?? areas.shift()
    if (now) {
      if (ownArea(now) !== ownArea(line.area)) rewrite(line, ownArea(now))
    } else drop(line)
  }

  const more = (kind: 'step' | 'link' | 'area', texts: readonly string[]): void => {
    if (texts.length === 0) return
    const order = ['head', 'step', 'link', 'area']
    const last = lines.filter((line) => !dropped.has(line) && order.indexOf(line.kind) <= order.indexOf(kind)).at(-1)
    const at = last ? lineEnd(src, last.to) : 0
    edits.push({ from: at, to: at, text: last ? texts.map((text) => `${breakOf(src)}${text}`).join('') : texts.map((text) => `${text}${breakOf(src)}`).join('') })
  }
  more('step', [...isNode.values()].filter((node) => !said.steps.has(node.key) && !wasNode.has(node.key)).map(ownStep))
  more('link', [...isLink].filter(([pair]) => !said.links.has(pair) && !wasLink.has(pair)).map(([, link]) => ownLink(link)))
  more('area', areas.map(ownArea))
  const out = edited(src, edits)
  if (!inStep) return out
  const check = readOwn(out, most)
  return check.problems.length === 0 && sameChart(check.chart, after, true) ? out : writeOwn(after)
}
