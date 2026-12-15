#!/usr/bin/env node
// The conformance runner an implementation points at itself (README, "Conformance"). It ships in
// the package, so Salt for Next.js and Salt for WordPress each run the contract they pin against
// their own adapter in their own CI, and both are held to the same five checks per section:
//
// 1. FIXTURES. Every case of every section is sent to the implementation's adapter (README, "The
//    adapter protocol"); its HTML and the case's expected HTML go through normalise() and must be
//    equal. A mismatch names the case and the first node that differs, by path.
// 2. FIELD PARITY. The implementation's committed field snapshot (Payload's payloadSnapshot, or
//    ACF's acfSnapshot) is checked with the emitter's own check*Snapshot, against the snapshot the
//    contract generates with the implementation's options. Each problem is filed under its section.
// 3. CLASSES. Every salt-* class in the adapter's output is one an element in contract/markup
//    carries.
// 4. STYLESHEET PIN. The CSS the implementation serves (a file it builds, or a URL on a running
//    site) is byte-identical to styles/salt.css, the one bundle both platforms serve. The package's
//    own copy is refused: comparing it with itself would prove nothing.
// 5. INLINE STYLES. No element in the adapter's output carries a style attribute
//    (section#no-inline-style, SC-029): a site's Content-Security-Policy need not allow inline
//    styles, and a browser that refuses them would draw the page without them. It runs with the
//    fixtures, on every case, and reads the adapter's raw output, before pageOf or normalising, so
//    it fails a case's file even where the fixture comparison would not see the attribute: an SVG
//    child, the page's body, an empty style="".
//
// The site chrome (site-header, site-footer) and the page views (post, service, archive, search,
// not-found; SC-018, and case-study; SC-021) have fixtures too. They have no fields of their own,
// so the runner holds each to the fixtures and class checks, reports it by file, and the run
// conforms only when every file it runs passes as well. In the archive and search views' cases the address of
// each pagination link is replaced by a placeholder on both sides before comparing (routedOf in
// normalise.mjs, SC-023): the links, their order, labels and current-page state are checked, and
// the shape of their URLs, which is routing (SC-003), is not.
//
// Five chrome cases draw a state only a page's script reaches (CLIENT_STATES, ID-4144, 3.1.0; the
// mega menu's open drawer, ID-4466). An
// implementation whose server render cannot draw one may meet it by a check after hydration
// instead: --client-states names a file of results, each the DOM its own check left once script
// brought the chrome to the case's state, named by that check. A case with a result is judged on it,
// through hydratedOf (normalise.mjs), and is not sent to the adapter; a case without one is sent,
// and a refusal fails it as before. A result for any other case is a usage error. One case is
// WordPress's alone (PLATFORM_CASES): another platform's run leaves it out and names it.
//
// An implementation conforms only when all five ran for every section it ships and all pass
// (SC-017): a run without a field snapshot or a stylesheet pin fails. A run that leaves a check or
// a section out is allowed only with --partial, and its report says "partial, not conforming".
// It writes a JSON report (the parity matrix's input) and a Markdown one, and exits 1 on any
// mismatch or partial run, 2 on a usage error. Plain Node, no dependencies.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { compare, hydratedOf, pageOf, parse, routedOf } from './normalise.mjs'
import { checkPayloadSnapshot } from './emit/payload.mjs'
import { checkAcfSnapshot } from './emit/acf.mjs'
import { isMainModule } from './emit/_contract.mjs'

const packageDir = path.dirname(fileURLToPath(import.meta.url))
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'))

export const REPORT_FORMAT = 'salt-conformance/1'
// The chrome components with fixtures; every view in contract/sections.json may have them too.
export const CHROME = ['site-header', 'site-footer']
// The files SC-018 requires of every implementation: a full run cannot declare them not shipped.
// The page skeleton (page.json), a kind of its own: its case is a whole document (SC-019).
export const PAGE = 'page'
// The views whose own routing builds their pagination's addresses, which the runner does not compare (SC-023).
export const ROUTED = ['archive', 'search']
// SC-018's chrome and views, the case study view (SC-021), and the page skeleton (SC-019).
export const REQUIRED_FILES = [...CHROME, 'post', 'service', 'case-study', 'archive', 'search', 'not-found', PAGE]
/** The kind of a chrome, view or page file: chrome, page or view. */
export const fileKind = (id) => (CHROME.includes(id) ? 'chrome' : id === PAGE ? 'page' : 'view')
// The chrome cases whose state only a page's script reaches, which a check after hydration may
// meet instead of the adapter (ID-4144): the open drawer, the open consent panel and the theme
// toggle's button form, in the header and the footer; and the open drawer over a mega menu (ID-4466).
export const CLIENT_STATES = ['site-header/drawer-open', 'site-header/mega-drawer-open', 'site-header/theme-toggle-button', 'site-footer/consent-panel-open', 'site-footer/theme-toggle-button']
export const CLIENT_STATES_FORMAT = 'salt-client-states/1'
// Cases only the named platforms run (ID-4144): maps is WordPress's own consent category (SC-030).
export const PLATFORM_CASES = { 'site-footer/consent-panel-maps': ['wordpress'] }

// ── Arguments ─────────────────────────────────────────────────────────────────────────────────

const FLAGS = ['--platform', '--adapter', '--endpoint', '--payload-snapshot', '--acf-snapshot', '--fields-options',
  '--styles', '--styles-url', '--sections', '--not-shipped', '--client-states', '--implementation-version', '--out', '--jobs', '--timeout']
// Flags that take no value.
const SWITCHES = ['--partial']

/**
 * The runner's arguments, as `parseEmitterArguments` reads an emitter's: every flag takes a value,
 * but the --partial switch, and an unknown flag, a missing or empty value, a flag given as a value
 * or a flag given twice throws, so a typo never runs as a different check. Returns the options runConformance takes.
 */
export function parseConformanceArguments(argv) {
  const values = {}
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i]
    if (!FLAGS.includes(flag) && !SWITCHES.includes(flag)) throw new Error(`unknown argument ${flag}`)
    if (flag in values) throw new Error(`${flag} is given twice`)
    if (SWITCHES.includes(flag)) { values[flag] = true; continue }
    const value = argv[i + 1]
    if (value === undefined) throw new Error(`${flag} needs a value`)
    // An empty value is most often an unset variable; read as absent, it would check the wrong thing.
    if (value === '') throw new Error(`${flag} needs a value, not an empty one`)
    if (value.startsWith('--')) throw new Error(`${flag} needs a value, not the flag ${value}`)
    values[flag] = value
    i++
  }
  const either = (a, b) => { if (values[a] && values[b]) throw new Error(`${a} and ${b} cannot be used together`) }
  either('--adapter', '--endpoint')
  either('--payload-snapshot', '--acf-snapshot')
  either('--styles', '--styles-url')
  if (!values['--platform']) throw new Error('--platform <name> is required (nextjs, wordpress …), to name the implementation in the report')
  if (!values['--adapter'] && !values['--endpoint']) throw new Error('pass --adapter <command> or --endpoint <url>')
  // A run of some sections says nothing of the rest, so it is partial by construction.
  if (values['--sections'] && !values['--partial']) throw new Error('--sections runs only some sections: pass --partial, and the run will not count as conforming')
  if (values['--fields-options'] && !values['--payload-snapshot'] && !values['--acf-snapshot']) {
    throw new Error('--fields-options needs --payload-snapshot or --acf-snapshot')
  }
  const list = (v) => (v === undefined ? undefined : v.split(',').map((s) => s.trim()).filter(Boolean))
  const whole = (flag, min) => {
    const v = values[flag]
    if (v === undefined) return undefined
    if (!/^\d+$/.test(v) || Number(v) < min) throw new Error(`${flag} must be a whole number of at least ${min}`)
    return Number(v)
  }
  return {
    platform: values['--platform'],
    adapter: values['--adapter'] ? { command: values['--adapter'] } : { endpoint: values['--endpoint'] },
    fields: values['--payload-snapshot'] ? { platform: 'payload', snapshot: values['--payload-snapshot'], options: values['--fields-options'] }
      : values['--acf-snapshot'] ? { platform: 'acf', snapshot: values['--acf-snapshot'], options: values['--fields-options'] }
        : undefined,
    styles: values['--styles'] ? { file: values['--styles'] } : values['--styles-url'] ? { url: values['--styles-url'] } : undefined,
    sections: list(values['--sections']),
    notShipped: list(values['--not-shipped']),
    clientStates: values['--client-states'],
    implementationVersion: values['--implementation-version'],
    partial: values['--partial'] === true,
    out: values['--out'],
    jobs: whole('--jobs', 1),
    timeout: whole('--timeout', 1),
  }
}

// ── The adapter ───────────────────────────────────────────────────────────────────────────────

const STDERR_LIMIT = 4000
const clip = (text) => (text.length > STDERR_LIMIT ? `${text.slice(0, STDERR_LIMIT)}…` : text)

/** One case through a command adapter: input on stdin, HTML on stdout; { html } or { error, stderr }. */
function runCommand(command, input, timeout) {
  return new Promise((resolve) => {
    const child = spawn(command, { shell: true, stdio: ['pipe', 'pipe', 'pipe'] })
    const out = []
    const err = []
    let timedOut = false
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL') }, timeout)
    child.stdout.on('data', (d) => out.push(d))
    child.stderr.on('data', (d) => err.push(d))
    // An adapter that exits without reading stdin closes the pipe; its exit status still decides.
    child.stdin.on('error', () => {})
    child.on('error', (e) => { clearTimeout(timer); resolve({ error: `the adapter could not be started: ${e.message}`, stderr: '' }) })
    child.on('close', (code, signal) => {
      clearTimeout(timer)
      const stderr = clip(Buffer.concat(err).toString('utf8'))
      if (timedOut) resolve({ error: `the adapter did not finish within ${timeout} ms`, stderr })
      else if (code !== 0) resolve({ error: `the adapter exited ${code ?? signal}`, stderr })
      else resolve({ html: Buffer.concat(out).toString('utf8'), stderr })
    })
    child.stdin.end(input)
  })
}

/** One case through an endpoint adapter: POST the input, expect 200 and the HTML. */
async function runEndpoint(url, input, timeout) {
  let res
  try {
    res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: input, signal: AbortSignal.timeout(timeout) })
  } catch (e) {
    return { error: `the endpoint could not be reached: ${e.cause?.message ?? e.message}`, stderr: '' }
  }
  const body = await res.text()
  if (res.status !== 200) return { error: `the endpoint answered ${res.status}`, stderr: clip(body) }
  return { html: body, stderr: '' }
}

// ── The first difference ──────────────────────────────────────────────────────────────────────

const elementsOf = (el) => el.children.filter((c) => c.type === 'element')
const classesOf = (el) => (el.attrs.find(([n]) => n === 'class')?.[1] ?? '').split(/[ \t\n\r\f]+/).filter(Boolean)
// A node, whole, as one string; memoised, since a sibling is compared with its neighbours too.
const wholes = new WeakMap()
const whole = (node) => {
  if (node.type === 'text') return JSON.stringify(node.value)
  if (!wholes.has(node)) wholes.set(node, `<${node.name}${JSON.stringify(node.attrs)}>${node.children.map(whole).join('')}</>`)
  return wholes.get(node)
}
const same = (x, y) => x !== undefined && y !== undefined && whole(x) === whole(y)

const texts = new WeakMap()
const textOf = (node) => {
  if (node.type === 'text') return node.value
  if (!texts.has(node)) texts.set(node, node.children.map(textOf).join(''))
  return texts.get(node)
}
const shapeOf = (node) => (node.type === 'element' ? `${node.name}.${classesOf(node).join('.')}` : '#text')
const kindOf = (node) => (node.type === 'element' ? node.name : '#text')

// How alike two nodes of one kind are, to choose among alignments pairing as many: the same
// classes, then the same text, then the same node whole.
const likeness = (x, y) => (shapeOf(x) === shapeOf(y) ? 4 : 0) + (textOf(x) === textOf(y) ? 2 : 0) + (same(x, y) ? 1 : 0)

/** A step of a path: tag and classes, with :nth-of-type(n) when the parent has more than one of the tag. */
function step(parent, el) {
  const same = elementsOf(parent).filter((c) => c.name === el.name)
  const nth = same.length > 1 ? `:nth-of-type(${same.indexOf(el) + 1})` : ''
  return `${el.name}${classesOf(el).map((c) => `.${c}`).join('')}${nth}`
}

const SNIPPET = 200
const startTag = (el) => {
  const tag = `<${el.name}${el.attrs.map(([n, v]) => (v === '' ? ` ${n}` : ` ${n}="${v}"`)).join('')}>`
  return tag.length > SNIPPET ? `${tag.slice(0, SNIPPET)}…` : tag
}
const show = (node) => (node === undefined ? null : node.type === 'text' ? `text ${JSON.stringify(node.value)}` : startTag(node))

/**
 * The pairs of a longest run of identical nodes common to two sibling lists, in order: the anchors
 * every other difference is read between. On a tie the expected node is the one left out, so a
 * moved node is the earlier one.
 */
function anchors(xs, ys) {
  const n = xs.length
  const m = ys.length
  const best = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) best[i][j] = same(xs[i], ys[j]) ? best[i + 1][j + 1] + 1 : Math.max(best[i + 1][j], best[i][j + 1])
  }
  const out = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (same(xs[i], ys[j]) && best[i][j] === best[i + 1][j + 1] + 1) out.push([i++, j++])
    else if (best[i + 1][j] === best[i][j]) i++
    else j++
  }
  return out
}

/**
 * The nodes of one gap between anchors aligned: the most pairs of one kind (tag, or text), in
 * order, and among alignments pairing as many, the most alike. Returns steps in document order:
 * ['match', i, j], ['missing', i] and ['unexpected', j], indexing the lists given.
 */
function alignGap(xs, ys) {
  const n = xs.length
  const m = ys.length
  // best[i][j]: [pairs, likeness] for xs from i against ys from j.
  const best = Array.from({ length: n + 1 }, () => new Array(m + 1).fill([0, 0]))
  const better = (p, q) => (p[0] !== q[0] ? p[0] > q[0] : p[1] > q[1])
  const paired = (i, j) => (kindOf(xs[i]) === kindOf(ys[j]) ? [best[i + 1][j + 1][0] + 1, best[i + 1][j + 1][1] + likeness(xs[i], ys[j])] : null)
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      let b = best[i + 1][j]
      if (better(best[i][j + 1], b)) b = best[i][j + 1]
      const p = paired(i, j)
      if (p && !better(b, p)) b = p
      best[i][j] = b
    }
  }
  const steps = []
  const equal = (p, q) => p[0] === q[0] && p[1] === q[1]
  let i = 0
  let j = 0
  while (i < n || j < m) {
    const p = i < n && j < m ? paired(i, j) : null
    if (p && equal(p, best[i][j])) { steps.push(['match', i++, j++]); continue }
    if (i < n && (j === m || equal(best[i + 1][j], best[i][j]))) { steps.push(['missing', i++]); continue }
    steps.push(['unexpected', j++])
  }
  // Within one gap, the nth node left out and the nth node found unmatched are one replaced by the
  // other, reported where the first of the two falls.
  const lost = steps.flatMap((st, k) => (st[0] === 'missing' ? [k] : []))
  const extra = steps.flatMap((st, k) => (st[0] === 'unexpected' ? [k] : []))
  const gone = new Set()
  for (let k = 0; k < Math.min(lost.length, extra.length); k++) {
    const [a, b] = [lost[k], extra[k]]
    steps[Math.min(a, b)] = ['element', steps[a][1], steps[b][1]]
    gone.add(Math.max(a, b))
  }
  return steps.filter((_, k) => !gone.has(k))
}

/**
 * Two sibling lists aligned, as steps in document order over their indices: ['same', i, j] for an
 * anchor; ['order', i, j] for an identical node at another position; then, in each gap between
 * anchors, ['match', i, j] to descend into, ['element', i, j] for one replaced by another,
 * ['missing', i] and ['unexpected', j].
 */
function align(xs, ys) {
  const pairs = anchors(xs, ys)
  const anchoredX = new Set(pairs.map(([i]) => i))
  const anchoredY = new Set(pairs.map(([, j]) => j))
  // Only an identical node is said to have moved; anything less is missing on one side and
  // unexpected on the other.
  const movedTo = new Map()
  const movedY = new Set()
  xs.forEach((x, i) => {
    if (anchoredX.has(i)) return
    const j = ys.findIndex((y, k) => !anchoredY.has(k) && !movedY.has(k) && same(x, y))
    if (j !== -1) { movedTo.set(i, j); movedY.add(j) }
  })
  const out = []
  let pi = 0
  let pj = 0
  for (const [ai, aj] of [...pairs, [xs.length, ys.length]]) {
    const gx = []
    for (let i = pi; i < ai; i++) if (!movedTo.has(i)) gx.push(i)
    const gy = []
    for (let j = pj; j < aj; j++) if (!movedY.has(j)) gy.push(j)
    const orders = []
    for (let i = pi; i < ai; i++) if (movedTo.has(i)) orders.push(i)
    // Each moved node is reported where it was expected, among the gap's own steps.
    const flush = (upTo) => { while (orders.length && orders[0] < upTo) { const i = orders.shift(); out.push(['order', i, movedTo.get(i)]) } }
    for (const [kind, p, q] of alignGap(gx.map((i) => xs[i]), gy.map((j) => ys[j]))) {
      if (kind === 'unexpected') { out.push([kind, gy[p]]); continue }
      flush(gx[p])
      out.push(kind === 'missing' ? [kind, gx[p]] : [kind, gx[p], gy[q]])
    }
    flush(Infinity)
    if (ai < xs.length) out.push(['same', ai, aj])
    pi = ai + 1
    pj = aj + 1
  }
  return out
}

/**
 * The first node at which two fragments differ once both are normalised, in document order, or
 * null when they are equivalent. Each element's children are aligned (align above) before they are
 * compared: identical nodes anchor the alignment, and the rest is aligned by tag between anchors,
 * so a dropped, added or moved sibling is reported as itself, not as every later one changed.
 * `path` is a CSS-like path to the node from the fragment's top
 * (`section.salt-section > … > a.salt-button:nth-of-type(2)`), and `kind` says what differs:
 * `missing` (expected, absent), `unexpected` (present, not expected), `order` (an identical node
 * elsewhere among its siblings, with `expectedAt` and `foundAt`, counted from 1), `element` (another element
 * or text in its place), `attribute` (with `name`; null for an absent side) or `text`.
 */
export function firstDifference(expectedHtml, actualHtml) {
  const { equal, expected, actual } = compare(expectedHtml, actualHtml)
  if (equal) return null
  const join = (p, s) => (p ? `${p} > ${s}` : s)
  const walk = (a, b, at) => {
    if (a.name !== '#root') {
      const names = [...new Set([...a.attrs, ...b.attrs].map(([n]) => n))].sort()
      for (const name of names) {
        const x = a.attrs.find(([n]) => n === name)?.[1] ?? null
        const y = b.attrs.find(([n]) => n === name)?.[1] ?? null
        if (x !== y) return { path: at, kind: 'attribute', name, expected: x, found: y }
      }
    }
    const xs = a.children
    const ys = b.children
    const here = (node, parent) => (node.type === 'element' ? join(at, step(parent, node)) : join(at, '#text'))
    for (const [kind, p, q] of align(xs, ys)) {
      if (kind === 'same') continue
      if (kind === 'order') return { path: here(xs[p], a), kind: 'order', expected: show(xs[p]), found: show(ys[q]), expectedAt: p + 1, foundAt: q + 1 }
      if (kind === 'missing') return { path: here(xs[p], a), kind: 'missing', expected: show(xs[p]), found: null }
      if (kind === 'unexpected') return { path: here(ys[p], b), kind: 'unexpected', expected: null, found: show(ys[p]) }
      if (kind === 'element') return { path: here(xs[p], a), kind: 'element', expected: show(xs[p]), found: show(ys[q]) }
      const x = xs[p]
      const y = ys[q]
      if (same(x, y)) continue
      if (x.type === 'text') return { path: here(x, a), kind: 'text', expected: x.value, found: y.value }
      return walk(x, y, here(x, a))
    }
    return null
  }
  const found = walk(parse(expected), parse(actual), '')
  if (found && expected === '') return { ...found, path: found.path || '(top)', note: 'the case renders nothing, and the adapter wrote HTML' }
  // The trees agree but the canonical strings do not: report the strings rather than claim a match.
  return found ?? { path: '(top)', kind: 'text', expected, found: actual }
}

// ── The contract ──────────────────────────────────────────────────────────────────────────────

/* Keys of a markup file that describe rather than draw (as check_salt_stylesheets.mjs reads them):
   a platform's former markup, a rule, a note, a hook's record, an omitted class. */
const NOT_ELEMENTS = new Set(['platforms', 'rules', 'notes', 'hooks', 'omitted'])

/** Every class an element in contract/markup carries. */
export function markupClasses(dir = packageDir) {
  const classes = new Set()
  const collect = (node) => {
    if (Array.isArray(node)) { node.forEach(collect); return }
    if (!node || typeof node !== 'object') return
    for (const [key, value] of Object.entries(node)) {
      if (NOT_ELEMENTS.has(key)) continue
      if (key === 'classes' && Array.isArray(value)) value.forEach((name) => classes.add(name))
      else collect(value)
    }
  }
  const markupDir = path.join(dir, 'contract', 'markup')
  for (const f of readdirSync(markupDir).filter((f) => f.endsWith('.json')).sort()) collect(readJson(path.join(markupDir, f)))
  return classes
}

/** For each class only one section's markup file draws, that section's id. */
function ownClasses(dir) {
  const markupDir = path.join(dir, 'contract', 'markup')
  const drawnBy = new Map()
  for (const f of readdirSync(markupDir).filter((f) => f.endsWith('.json'))) {
    const doc = readJson(path.join(markupDir, f))
    const classes = new Set()
    const collect = (node) => {
      if (Array.isArray(node)) { node.forEach(collect); return }
      if (!node || typeof node !== 'object') return
      for (const [key, value] of Object.entries(node)) {
        if (NOT_ELEMENTS.has(key)) continue
        if (key === 'classes' && Array.isArray(value)) value.forEach((name) => classes.add(name))
        else collect(value)
      }
    }
    collect(doc)
    for (const c of classes) drawnBy.set(c, [...(drawnBy.get(c) ?? []), doc.id])
  }
  return new Map([...drawnBy].filter(([, owners]) => owners.length === 1).map(([c, [owner]]) => [c, owner]))
}

function casesOf(dir, section) {
  const sdir = path.join(dir, 'fixtures', section)
  if (!existsSync(sdir)) return []
  return readdirSync(sdir).filter((f) => f.endsWith('.json')).sort().map((f) => {
    const name = f.slice(0, -'.json'.length)
    return { name, input: readFileSync(path.join(sdir, f), 'utf8'), html: readFileSync(path.join(sdir, `${name}.html`), 'utf8') }
  })
}

// The section a field problem is about, from its path; null for one about the whole snapshot.
const SECTION_OF = {
  payload: /^blocks\[([^\]]+)\]/,
  acf: /^groups\[group_salt_sections\]\.fields\[sections\]\.layouts\[([^\]]+)\]/,
}

function checkFields(fields) {
  const text = readFileSync(fields.snapshot, 'utf8')
  const options = fields.options ? readJson(fields.options) : {}
  const check = fields.platform === 'payload' ? checkPayloadSnapshot : checkAcfSnapshot
  const { problems } = check(text, options)
  // The sections the snapshot holds, so a shipped section missing from it can be named.
  let present = null
  try {
    const doc = JSON.parse(text)
    present = fields.platform === 'payload'
      ? doc.map((b) => b.slug)
      : doc.find((g) => g.key === 'group_salt_sections').fields.find((f) => f.name === 'sections').layouts.map((l) => l.name)
  } catch { /* not the snapshot's shape: check() has said so */ }
  const bySection = new Map()
  const whole = []
  for (const p of problems) {
    const id = SECTION_OF[fields.platform].exec(p)?.[1]
    if (id) bySection.set(id, [...(bySection.get(id) ?? []), p])
    else whole.push(p)
  }
  return { platform: fields.platform, snapshot: fields.snapshot, options: fields.options ?? null, problems: whole, bySection, present }
}

export const BUNDLE = 'styles/salt.css'

/**
 * Refuse a served path inside the package itself: comparing the package's own bundle with itself
 * proves nothing. The path is judged as given, its directories followed but not the file, so a
 * link elsewhere that resolves to the bundle (a site's public/salt.css) serves the right bytes and
 * passes, while a path reached through a linked directory into the package is still refused.
 */
function refuseOwnStyles(styles, dir) {
  if (!styles.file) return
  const own = realpathSync(dir)
  const inside = (p) => p === own || p.startsWith(own + path.sep)
  const given = path.resolve(styles.file)
  let parent = path.dirname(given)
  try { parent = realpathSync(parent) } catch { /* a missing directory is reported as a missing file */ }
  if (inside(given) || inside(parent) || inside(path.join(parent, path.basename(given)))) {
    throw new Error(`--styles ${styles.file} is inside this package; name the CSS file the implementation serves (or --styles-url), which is compared with ${BUNDLE}`)
  }
}

async function checkStyles(styles, version, dir, timeout) {
  const bundle = readFileSync(path.join(dir, BUNDLE))
  const out = { served: styles.file ?? styles.url, bundle: BUNDLE, contract: version }
  let theirs
  if (styles.file) {
    if (!existsSync(styles.file)) return { ...out, ok: false, status: 'missing' }
    theirs = readFileSync(styles.file)
  } else {
    try {
      const res = await fetch(styles.url, { signal: AbortSignal.timeout(timeout) })
      if (res.status !== 200) return { ...out, ok: false, status: 'unreachable', error: `answered ${res.status}` }
      theirs = Buffer.from(await res.arrayBuffer())
    } catch (e) {
      return { ...out, ok: false, status: 'unreachable', error: e.cause?.message ?? e.message }
    }
  }
  if (bundle.equals(theirs)) return { ...out, ok: true, status: 'identical' }
  let at = 0
  while (at < bundle.length && at < theirs.length && bundle[at] === theirs[at]) at++
  return { ...out, ok: false, status: 'differs', firstDifferingByte: at }
}

async function pool(items, jobs, work) {
  const results = new Array(items.length)
  let next = 0
  const worker = async () => { while (next < items.length) { const i = next++; results[i] = await work(items[i]) } }
  await Promise.all(Array.from({ length: Math.min(jobs, items.length) }, worker))
  return results
}

/**
 * The post-hydration results in a --client-states file, by case: `{ format: 'salt-client-states/1',
 * results: [{ case, check, html }] }`, where `case` is one of CLIENT_STATES, `check` names the
 * implementation's own check that produced it, and `html` is the chrome's root element as that
 * check left it, followed by any dialog its script moved to <body>. Anything else throws.
 */
export function readClientStates(file) {
  let doc
  try { doc = readJson(file) } catch (e) { throw new Error(`--client-states ${file} cannot be read as JSON: ${e.message}`) }
  const bad = (why) => new Error(`--client-states ${file}: ${why}`)
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw bad('it is not an object')
  for (const k of Object.keys(doc)) if (!['format', 'results'].includes(k)) throw bad(`unknown key ${k}`)
  if (doc.format !== CLIENT_STATES_FORMAT) throw bad(`format must be ${CLIENT_STATES_FORMAT}`)
  if (!Array.isArray(doc.results)) throw bad('results must be a list')
  const results = new Map()
  for (const [i, r] of doc.results.entries()) {
    if (!r || typeof r !== 'object' || Array.isArray(r)) throw bad(`results[${i}] is not an object`)
    for (const k of Object.keys(r)) if (!['case', 'check', 'html'].includes(k)) throw bad(`results[${i}] has an unknown key ${k}`)
    for (const k of ['case', 'check', 'html']) if (typeof r[k] !== 'string' || r[k].trim() === '') throw bad(`results[${i}].${k} must be a string that is not empty`)
    if (!CLIENT_STATES.includes(r.case)) throw bad(`${r.case} is not a case a check after hydration may meet; only ${CLIENT_STATES.join(', ')} are`)
    if (results.has(r.case)) throw bad(`${r.case} is given twice`)
    results.set(r.case, { check: r.check, html: r.html })
  }
  return results
}

/** The custom properties token-layer.json says the implementation's script measures and writes. */
function scriptProperties(dir) {
  return readJson(path.join(dir, 'contract', 'token-layer.json')).groups
    .flatMap((g) => g.tokens ?? []).filter((t) => t.source === 'script').map((t) => t.name)
}

// ── The run ───────────────────────────────────────────────────────────────────────────────────

/**
 * Run every check and return the report (the JSON written as conformance.json). Options are what
 * parseConformanceArguments returns: { platform, adapter: { command } | { endpoint }, fields?,
 * styles?, sections?, notShipped?, clientStates?, implementationVersion?, jobs?, timeout? }, plus `dir`, the
 * contract package to run (this one), for tests.
 */
export async function runConformance(options) {
  const dir = options.dir ?? packageDir
  const pkg = readJson(path.join(dir, 'package.json'))
  const vocab = readJson(path.join(dir, 'contract', 'sections.json'))
  const ids = vocab.sections.map((s) => s.id)
  // The chrome and the views with fixtures, each run as a file of its own (SC-018).
  const fileIds = [...CHROME, ...vocab.views.map((v) => v.id)].filter((id) => existsSync(path.join(dir, 'fixtures', id)))
  const kindOf = fileKind
  for (const [flag, list] of [['--sections', options.sections], ['--not-shipped', options.notShipped]]) {
    for (const id of list ?? []) if (!ids.includes(id) && !fileIds.includes(id)) throw new Error(`${flag}: ${id} is not a section in contract/sections.json, nor a chrome or view file with fixtures`)
  }
  if (options.sections && !options.partial) throw new Error('sections runs only some sections: a run of some is partial, so pass partial')
  const notShipped = new Set(options.notShipped ?? [])
  if (!options.partial) {
    for (const id of notShipped) if (REQUIRED_FILES.includes(id)) throw new Error(`--not-shipped: ${id} is required of every implementation (SC-018); only a --partial run may leave it out`)
  }
  for (const id of options.sections ?? []) {
    if (notShipped.has(id)) throw new Error(`${id} is in --sections and --not-shipped; a section is run or not shipped, not both`)
  }
  const run = ids.filter((id) => (options.sections ? options.sections.includes(id) || notShipped.has(id) : true))
  const runFiles = fileIds.filter((id) => (options.sections ? options.sections.includes(id) || notShipped.has(id) : true))
  // The chrome and views alone show nothing of the sections, which are what a site is built from.
  if (run.every((id) => notShipped.has(id))) throw new Error('the run ships no section, so there is nothing to show conforming')
  const timeout = options.timeout ?? 60000
  const jobs = options.jobs ?? availableParallelism()
  const vocabulary = markupClasses(dir)
  const fields = options.fields ? checkFields(options.fields) : null
  if (fields) {
    // Every problem lands where it fails the run. One under a block that is no contract section, or
    // under a section declared not shipped, is about the snapshot as a whole; and a section declared
    // not shipped whose fields are in the snapshot is shipped after all.
    for (const [id, problems] of fields.bySection) {
      if (!ids.includes(id) || notShipped.has(id)) { fields.problems.push(...problems); fields.bySection.delete(id) }
    }
    for (const id of notShipped) {
      if (fields.present?.includes(id)) fields.problems.push(`${id} is declared not shipped, and its fields are in the snapshot: fields shipped make the section shipped`)
    }
    for (const id of run) {
      if (!notShipped.has(id) && fields.present && !fields.present.includes(id)) fields.bySection.set(id, [`${id} is not in the field snapshot`, ...(fields.bySection.get(id) ?? [])])
    }
  }
  const clientStates = options.clientStates ? readClientStates(options.clientStates) : new Map()
  if (options.styles) refuseOwnStyles(options.styles, dir)
  const styles = options.styles ? await checkStyles(options.styles, pkg.version, dir, timeout) : null
  const render = options.adapter.command
    ? (input) => runCommand(options.adapter.command, input, timeout)
    : (input) => runEndpoint(options.adapter.endpoint, input, timeout)

  // A case another platform's alone is left out of this one's run, and named (PLATFORM_CASES).
  const elsewhere = (t) => PLATFORM_CASES[`${t.section}/${t.name}`] && !PLATFORM_CASES[`${t.section}/${t.name}`].includes(options.platform)
  const all = [...run, ...runFiles].filter((id) => !notShipped.has(id)).flatMap((section) => casesOf(dir, section).map((c) => ({ section, ...c })))
  const tasks = all.filter((t) => !elsewhere(t))
  const properties = scriptProperties(dir)
  // A case with a post-hydration result is judged on it, and is not sent to the adapter.
  const outcomes = await pool(tasks, jobs, async (t) => {
    const hydrated = clientStates.get(`${t.section}/${t.name}`)
    if (hydrated) return { ...t, result: { html: hydratedOf(hydrated.html, properties), stderr: '' }, check: hydrated.check }
    return { ...t, result: await render(t.input) }
  })

  // A section declared not shipped whose own classes the output draws is shipped after all.
  const owners = ownClasses(dir)
  const drawnUnshipped = new Map()
  for (const o of outcomes) {
    if (o.result.error) continue
    for (const m of compare('', o.result.html).actual.matchAll(/ class="([^"]*)"/g)) {
      for (const c of m[1].split(' ')) {
        if (!notShipped.has(owners.get(c))) continue
        const key = `${owners.get(c)}\0${c}`
        drawnUnshipped.set(key, [...new Set([...(drawnUnshipped.get(key) ?? []), `${o.section}/${o.name}`])])
      }
    }
  }
  const problems = [...drawnUnshipped].sort().map(([key, cases]) => {
    const [owner, c] = key.split('\0')
    return `${owner} is declared not shipped, and the output uses its class ${c} (${cases.join(', ')})`
  })

  // The fixtures and class checks for one file's cases.
  const judge = (id) => {
    const mine = outcomes.filter((o) => o.section === id)
    const failures = []
    const unknown = new Map()
    const styled = []
    // A page is compared as pageOf reads it: Salt's own head elements and the body (SC-019). An
    // archive or a search is compared as routedOf reads it: its pagination's addresses are routing,
    // which is the platform's (SC-003), so each is a placeholder on both sides (SC-023).
    const view = id === PAGE ? pageOf : ROUTED.includes(id) ? routedOf : (html) => html
    for (const o of mine) {
      if (o.result.error) { failures.push({ case: o.name, kind: 'adapter', error: o.result.error, stderr: o.result.stderr }); continue }
      const difference = firstDifference(view(o.html), view(o.result.html))
      if (difference) { const { kind, ...rest } = difference; failures.push({ case: o.name, kind: 'mismatch', difference: kind, ...rest }) }
      // The adapter's raw output, before pageOf or normalising drops anything: any element, an
      // SVG child or the page's body included, with a style attribute of any value, empty too.
      const inline = []
      const visit = (el) => {
        for (const child of el.children) {
          if (child.type !== 'element') continue
          const style = child.attrs.find(([n]) => n === 'style')
          if (style) inline.push(`<${child.name} style="${style[1]}">`)
          visit(child)
        }
      }
      visit(parse(o.result.html))
      if (inline.length) styled.push({ case: o.name, elements: inline })
      const { actual } = compare('', view(o.result.html))
      for (const m of actual.matchAll(/ class="([^"]*)"/g)) {
        for (const c of m[1].split(' ')) {
          if (c.startsWith('salt-') && !vocabulary.has(c)) unknown.set(c, [...new Set([...(unknown.get(c) ?? []), o.name])])
        }
      }
    }
    // The cases met by a check after hydration, each with that check's name, and those left out
    // as another platform's alone.
    const afterHydration = mine.filter((o) => o.check).map((o) => ({ case: o.name, check: o.check }))
    const otherPlatforms = all.filter((t) => t.section === id && elsewhere(t)).map((t) => ({ case: t.name, platforms: PLATFORM_CASES[`${t.section}/${t.name}`] }))
    return {
      fixtures: { total: mine.length, passed: mine.length - failures.length, failed: failures.length, failures,
        ...(afterHydration.length ? { afterHydration } : {}), ...(otherPlatforms.length ? { otherPlatforms } : {}) },
      classes: { status: unknown.size ? 'fail' : 'pass', unknown: [...unknown].sort().map(([name, cases]) => ({ class: name, cases })) },
      inlineStyles: { status: styled.length ? 'fail' : 'pass', cases: styled },
    }
  }

  const sections = run.map((id) => {
    if (notShipped.has(id)) return { id, status: 'not shipped' }
    const { fixtures, classes, inlineStyles } = judge(id)
    const own = fields?.bySection.get(id) ?? []
    const fieldParity = fields ? { status: own.length || fields.problems.length ? 'fail' : 'pass', problems: own } : { status: 'not run', problems: [] }
    const stylesheets = { status: styles ? (styles.ok ? 'pass' : 'fail') : 'not run' }
    // A section with no fixture case cannot be shown to conform.
    const fixturesOk = fixtures.total > 0 && fixtures.failed === 0
    const checks = [fixturesOk ? 'pass' : 'fail', classes.status, inlineStyles.status, fieldParity.status, stylesheets.status]
    // Every check that ran passed, but not all five ran: not a pass (SC-017).
    const status = checks.includes('fail') ? 'fail' : checks.includes('not run') ? 'incomplete' : 'pass'
    return { id, status, fixtures, fields: fieldParity, classes, inlineStyles, stylesheets }
  })

  // The chrome and views: fixtures and classes only, as they have no fields; the stylesheet pin is
  // the run's. A file with no case cannot be shown to conform.
  const files = runFiles.map((id) => {
    if (notShipped.has(id)) return { id, kind: kindOf(id), status: 'not shipped' }
    const { fixtures, classes, inlineStyles } = judge(id)
    const status = fixtures.total > 0 && fixtures.failed === 0 && classes.status === 'pass' && inlineStyles.status === 'pass' ? 'pass' : 'fail'
    return { id, kind: kindOf(id), status, fixtures, classes, inlineStyles }
  })

  const count = (status) => sections.filter((s) => s.status === status).length
  return {
    format: REPORT_FORMAT,
    contract: { package: pkg.name, version: pkg.version },
    platform: options.platform,
    implementation: { version: options.implementationVersion ?? null },
    adapter: options.adapter.command ? { kind: 'command', target: options.adapter.command } : { kind: 'endpoint', target: options.adapter.endpoint },
    ok: !options.partial && count('fail') === 0 && count('incomplete') === 0 && !(fields?.problems.length) && styles?.ok !== false && problems.length === 0 &&
      files.every((f) => f.status !== 'fail'),
    partial: Boolean(options.partial),
    problems,
    summary: { pass: count('pass'), fail: count('fail'), incomplete: count('incomplete'), notShipped: count('not shipped'),
      files: { pass: files.filter((f) => f.status === 'pass').length, fail: files.filter((f) => f.status === 'fail').length, notShipped: files.filter((f) => f.status === 'not shipped').length } },
    fields: fields ? { platform: fields.platform, snapshot: fields.snapshot, options: fields.options, problems: fields.problems } : null,
    stylesheets: styles,
    sections,
    files,
  }
}

// ── The Markdown report ───────────────────────────────────────────────────────────────────────

const code = (v) => (v === null ? 'nothing' : `\`${String(v).replace(/`/g, 'ˋ').replace(/\n/g, '⏎')}\``)
const cell = (v) => String(v).replace(/\|/g, '\\|')

function describeFailure(f) {
  if (f.kind === 'adapter') return `${f.error}${f.stderr ? `; stderr: ${code(f.stderr.trim())}` : ''}`
  const where = `at ${code(f.path)}`
  const note = f.note ? ` (${f.note})` : ''
  switch (f.difference) {
    case 'attribute': return `attribute ${code(f.name)} ${where}: expected ${code(f.expected)}, found ${code(f.found)}`
    case 'text': return `text ${where}: expected ${code(f.expected)}, found ${code(f.found)}`
    case 'missing': return `missing ${where}: expected ${code(f.expected)}, found nothing`
    case 'unexpected': return `unexpected ${where}: expected nothing, found ${code(f.found)}${note}`
    case 'order': return `order ${where}: ${code(f.expected)} expected at position ${f.expectedAt}, found at ${f.foundAt}`
    default: return `element ${where}: expected ${code(f.expected)}, found ${code(f.found)}`
  }
}

/** The report as Markdown, for a person reading CI's output. */
export function renderMarkdown(report) {
  const lines = []
  const impl = report.implementation.version ? ` ${report.implementation.version}` : ''
  lines.push(`# Salt conformance: ${report.platform}${impl} against ${report.contract.package} ${report.contract.version}`, '')
  const { pass, fail, incomplete, notShipped } = report.summary
  const verdict = report.partial ? 'Partial, not conforming' : report.ok ? 'Pass' : 'Fail'
  const fileCount = report.summary.files ? ` Chrome, views and page: ${report.summary.files.pass} pass, ${report.summary.files.fail} fail, ${report.summary.files.notShipped} not shipped.` : ''
  lines.push(`**${verdict}.** ${pass} section(s) pass, ${fail} fail, ${incomplete} incomplete, ${notShipped} not shipped.${fileCount} ` +
    `Adapter: ${report.adapter.kind} ${code(report.adapter.target)}.`, '')
  const inline = (x) => (x.inlineStyles?.status === 'fail' ? `${x.inlineStyles.cases.length} case(s)` : x.inlineStyles?.status ?? 'not run')
  lines.push('| Section | Fixtures | Field parity | Classes | Inline styles | Stylesheet pin |', '| --- | --- | --- | --- | --- | --- |')
  for (const s of report.sections) {
    if (s.status === 'not shipped') { lines.push(`| ${s.id} | not shipped | not shipped | not shipped | not shipped | not shipped |`); continue }
    const classes = s.classes.status === 'pass' ? 'pass' : `${s.classes.unknown.length} unknown`
    const fields = s.fields.status === 'fail' ? `fail (${s.fields.problems.length})` : s.fields.status
    lines.push(`| ${s.id} | ${s.fixtures.passed}/${s.fixtures.total} | ${fields} | ${classes} | ${inline(s)} | ${s.stylesheets.status} |`)
  }
  if (report.files?.length) {
    lines.push('', '| Chrome, views and page | Kind | Fixtures | Classes | Inline styles |', '| --- | --- | --- | --- | --- |')
    for (const f of report.files) {
      if (f.status === 'not shipped') { lines.push(`| ${f.id} | ${f.kind} | not shipped | not shipped | not shipped |`); continue }
      lines.push(`| ${f.id} | ${f.kind} | ${f.fixtures.passed}/${f.fixtures.total} | ${f.classes.status === 'pass' ? 'pass' : `${f.classes.unknown.length} unknown`} | ${inline(f)} |`)
    }
  }
  lines.push('')
  const st = report.stylesheets
  lines.push('## Stylesheet pin', '')
  if (!st) lines.push('Not run, so no section conforms (SC-017): pass `--styles <file>` or `--styles-url <url>`.')
  else {
    const how = st.status === 'differs' ? `differs from byte ${st.firstDifferingByte}` : st.status === 'unreachable' ? `could not be read (${st.error})` : st.status
    lines.push(`${st.ok ? 'Pass' : 'Fail'}: ${code(st.served)} against this contract's \`${st.bundle}\` (${st.contract}): ${how}.`)
  }
  lines.push('', '## Field parity', '')
  if (!report.fields) lines.push('Not run, so no section conforms (SC-017): pass `--payload-snapshot <file>` or `--acf-snapshot <file>`.')
  else {
    lines.push(`${report.fields.platform} snapshot ${code(report.fields.snapshot)}${report.fields.options ? ` with options ${code(report.fields.options)}` : ''}.`)
    for (const p of report.fields.problems) lines.push(`- ${cell(p)}`)
  }
  if (report.problems.length) {
    lines.push('', '## Run problems', '')
    for (const p of report.problems) lines.push(`- ${cell(p)}`)
  }
  const hydrated = (report.files ?? []).flatMap((f) => (f.fixtures?.afterHydration ?? []).map((h) => ({ id: f.id, ...h })))
  const elsewhere = (report.files ?? []).flatMap((f) => (f.fixtures?.otherPlatforms ?? []).map((h) => ({ id: f.id, ...h })))
  if (hydrated.length || elsewhere.length) {
    lines.push('', '## Client states', '')
    for (const h of hydrated) lines.push(`- \`${h.id}/${h.case}\`: met after hydration by ${code(h.check)}, not by the adapter`)
    for (const e of elsewhere) lines.push(`- \`${e.id}/${e.case}\`: not run, as it is ${e.platforms.join(' and ')}'s alone`)
  }
  const failing = [...report.sections, ...(report.files ?? [])].filter((s) => s.status === 'fail')
  if (failing.length) lines.push('', '## Failures')
  for (const s of failing) {
    lines.push('', `### ${s.id}`, '')
    if (s.fixtures.total === 0) lines.push('- no fixture cases: the section cannot be shown to conform')
    for (const f of s.fixtures.failures) lines.push(`- \`${s.id}/${f.case}\`: ${describeFailure(f)}`)
    for (const u of s.classes.unknown) lines.push(`- class ${code(u.class)} is on no element in contract/markup (cases: ${u.cases.join(', ')})`)
    for (const i of s.inlineStyles?.cases ?? []) lines.push(`- \`${s.id}/${i.case}\`: a style attribute, which nothing the contract draws carries (section#no-inline-style): ${i.elements.map(code).join(', ')}`)
    for (const p of s.fields?.problems ?? []) lines.push(`- fields: ${p}`)
  }
  return `${lines.join('\n')}\n`
}

// ── CLI ───────────────────────────────────────────────────────────────────────────────────────

const USAGE = `usage: conformance.mjs --platform <name> (--adapter <command> | --endpoint <url>)
  [--payload-snapshot <file> | --acf-snapshot <file>] [--fields-options <options.json>]
  [--styles <file> | --styles-url <url>] [--sections <id,…>] [--not-shipped <id,…>]
  [--client-states <results.json>] [--implementation-version <version>] [--out <dir>] [--jobs <n>] [--timeout <ms>] [--partial]`

if (isMainModule(import.meta.url)) {
  let options
  let report
  try {
    options = parseConformanceArguments(process.argv.slice(2))
    report = await runConformance(options)
  } catch (e) {
    console.error(`✗ ${e.message}`)
    console.error(USAGE)
    process.exit(2)
  }
  const markdown = renderMarkdown(report)
  if (options.out) {
    mkdirSync(options.out, { recursive: true })
    writeFileSync(path.join(options.out, 'conformance.json'), `${JSON.stringify(report, null, 2)}\n`)
    writeFileSync(path.join(options.out, 'conformance.md'), markdown)
  }
  process.stdout.write(markdown)
  process.exit(report.ok ? 0 : 1)
}
