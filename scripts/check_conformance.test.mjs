// Proves the conformance runner (salt-contract/conformance.mjs) passes a conforming adapter and
// fails each kind of non-conformance, naming the section, the case and the first differing node:
// against the reference adapter, a deliberately broken one, a broken field snapshot, a changed
// stylesheet byte, and the endpoint form of the adapter protocol.
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { firstDifference, parseConformanceArguments, renderMarkdown } from '../salt-contract/conformance.mjs'
import { hydratedOf } from '../salt-contract/normalise.mjs'
import { payloadSnapshot } from '../salt-contract/emit/payload.mjs'
import { acfSnapshot } from '../salt-contract/emit/acf.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const runner = path.join(here, '..', 'salt-contract', 'conformance.mjs')
const pkg = path.join(here, '..', 'salt-contract')
const reference = `"${process.execPath}" "${path.join(here, 'salt_fixture_reference_adapter.mjs')}"`
const version = JSON.parse(readFileSync(path.join(pkg, 'package.json'), 'utf8')).version

const scratch = () => mkdtempSync(path.join(tmpdir(), 'salt-conformance-'))

/** Run the CLI; returns { code, out, report } with the JSON report it wrote. */
async function run(args) {
  const out = scratch()
  try {
    let code = 0
    let stdout = ''
    try {
      ({ stdout } = await promisify(execFile)(process.execPath, [runner, ...args, '--out', out], { encoding: 'utf8' }))
    } catch (e) {
      code = e.code
      stdout = `${e.stdout}${e.stderr}`
    }
    let report = null
    try { report = JSON.parse(readFileSync(path.join(out, 'conformance.json'), 'utf8')) } catch { /* a usage error writes none */ }
    return { code, out: stdout, report }
  } finally {
    rmSync(out, { recursive: true, force: true })
  }
}

const section = (report, id) => report.sections.find((s) => s.id === id)
const failure = (report, id, name) => section(report, id).fixtures.failures.find((f) => f.case === name)

// One set of field options, and the snapshots the emitters give for it, as an implementation commits them.
const ICONS = { icons: [{ value: 'star', label: 'Star' }, { value: 'leaf', label: 'Leaf' }] }
const fieldsDir = mkdtempSync(path.join(tmpdir(), 'salt-conformance-fields-'))
writeFileSync(path.join(fieldsDir, 'options.json'), JSON.stringify(ICONS))
writeFileSync(path.join(fieldsDir, 'payload.json'), payloadSnapshot(ICONS))
after(() => rmSync(fieldsDir, { recursive: true, force: true }))
const withFields = ['--payload-snapshot', path.join(fieldsDir, 'payload.json'), '--fields-options', path.join(fieldsDir, 'options.json')]
// The CSS an implementation serves: a copy of the bundle, since the package's own is refused.
cpSync(path.join(pkg, 'styles', 'salt.css'), path.join(fieldsDir, 'served.css'))
const withStyles = ['--styles', path.join(fieldsDir, 'served.css')]

test('the reference adapter conforms: all five checks run and pass for every section', async () => {
  const r = await run(['--platform', 'reference', '--adapter', reference, ...withFields, ...withStyles, '--implementation-version', '9.9.9'])
  assert.equal(r.code, 0, r.out)
  assert.equal(r.report.ok, true)
  assert.equal(r.report.partial, false)
  assert.deepEqual(r.report.problems, [])
  const { files, ...bySection } = r.report.summary
  assert.deepEqual(bySection, { pass: r.report.sections.length, fail: 0, incomplete: 0, notShipped: 0 })
  // The chrome and every view with fixtures run too, each as a file of its own (SC-018).
  assert.deepEqual(files, { pass: r.report.files.length, fail: 0, notShipped: 0 })
  assert.deepEqual(r.report.files.map((f) => f.id), ['site-header', 'site-footer', 'page', 'post', 'service', 'sector', 'case-study', 'archive', 'search', 'not-found'])
  assert.equal(r.report.files.find((f) => f.id === 'page').kind, 'page')
  for (const f of r.report.files) assert.ok(f.status === 'pass' && f.fixtures.total > 0 && f.classes.status === 'pass', f.id)
  assert.match(r.out, /\| Chrome, views and page \| Kind \| Fixtures \| Classes \|/)
  assert.equal(r.report.format, 'salt-conformance/1')
  assert.deepEqual(r.report.contract, { package: '@lightlysaltedhq/salt-contract', version })
  assert.equal(r.report.platform, 'reference')
  assert.equal(r.report.implementation.version, '9.9.9')
  const ids = JSON.parse(readFileSync(path.join(pkg, 'contract', 'sections.json'), 'utf8')).sections.map((s) => s.id)
  assert.deepEqual(r.report.sections.map((s) => s.id), ids)
  for (const s of r.report.sections) {
    assert.equal(s.status, 'pass', s.id)
    assert.ok(s.fixtures.total > 0 && s.fixtures.passed === s.fixtures.total, s.id)
    assert.equal(s.stylesheets.status, 'pass')
    assert.equal(s.fields.status, 'pass')
    assert.equal(s.classes.status, 'pass')
  }
  assert.match(r.out, /^# Salt conformance: reference 9\.9\.9 against @lightlysaltedhq\/salt-contract /)
})

test('a run without a field snapshot fails, every section incomplete (SC-017)', async () => {
  const r = await run(['--platform', 'reference', '--adapter', reference, ...withStyles])
  assert.equal(r.code, 1, r.out)
  assert.equal(r.report.ok, false)
  assert.equal(r.report.partial, false)
  assert.equal(r.report.fields, null)
  for (const s of r.report.sections) assert.deepEqual([s.status, s.fields.status, s.stylesheets.status], ['incomplete', 'not run', 'pass'], s.id)
  assert.match(r.out, /^\*\*Fail\.\*\* 0 section\(s\) pass, 0 fail, 17 incomplete/m)
  assert.match(r.out, /## Field parity\n\nNot run, so no section conforms \(SC-017\)/)
})

test('a run without a stylesheet pin fails, every section incomplete (SC-017)', async () => {
  const r = await run(['--platform', 'reference', '--adapter', reference, ...withFields])
  assert.equal(r.code, 1, r.out)
  assert.equal(r.report.ok, false)
  assert.equal(r.report.stylesheets, null)
  for (const s of r.report.sections) assert.deepEqual([s.status, s.fields.status, s.stylesheets.status], ['incomplete', 'pass', 'not run'], s.id)
  assert.match(r.out, /## Stylesheet pin\n\nNot run, so no section conforms \(SC-017\)/)
})

test('--partial writes the report labelled partial, not conforming, and exits 1 even when all it ran passes', async () => {
  const r = await run(['--platform', 'reference', '--adapter', reference, ...withFields, ...withStyles, '--sections', 'faq', '--partial'])
  assert.equal(r.code, 1, r.out)
  assert.equal(r.report.ok, false)
  assert.equal(r.report.partial, true)
  assert.deepEqual(r.report.sections.map((s) => [s.id, s.status]), [['faq', 'pass']])
  assert.match(r.out, /^\*\*Partial, not conforming\.\*\* 1 section\(s\) pass/m)
  const fixturesOnly = await run(['--platform', 'reference', '--adapter', reference, '--partial'])
  assert.equal(fixturesOnly.code, 1)
  assert.equal(fixturesOnly.report.partial, true)
  assert.ok(fixturesOnly.report.sections.every((s) => s.status === 'incomplete' && s.fixtures.failed === 0))
})

// A broken adapter: the reference adapter's output for a case, changed as `mutations` says.
function brokenAdapter(mutations) {
  const dir = scratch()
  writeFileSync(path.join(dir, 'mutations.json'), JSON.stringify(mutations))
  writeFileSync(path.join(dir, 'adapter.mjs'), `
import { readdirSync, readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import path from 'node:path'
const pkg = ${JSON.stringify(pkg)}
const mutations = JSON.parse(readFileSync(${JSON.stringify(path.join(dir, 'mutations.json'))}, 'utf8'))
const input = JSON.parse(readFileSync(0, 'utf8'))
const id = input.section ?? input.chrome ?? input.view ?? input.page
const sdir = path.join(pkg, 'fixtures', id)
const file = readdirSync(sdir).find((f) => f.endsWith('.json') && isDeepStrictEqual(JSON.parse(readFileSync(path.join(sdir, f), 'utf8')), input))
const name = file.replace(/\\.json$/, '')
let html = readFileSync(path.join(sdir, name + '.html'), 'utf8')
const m = mutations[id + '/' + name]
if (m?.exit) { process.stderr.write(m.stderr); process.exit(m.exit) }
if (m?.html !== undefined) html = m.html
else if (m) {
  const next = html.replace(new RegExp(m.from), m.to)
  if (next === html) { process.stderr.write('mutation did not apply: ' + m.from); process.exit(9) }
  html = next
}
process.stdout.write(html)
`)
  return { dir, command: `"${process.execPath}" "${path.join(dir, 'adapter.mjs')}"` }
}

test('a broken adapter fails each case it breaks, naming the section, the case and the first differing node', async () => {
  // The hero's text block, beside a media block (nth-of-type) or alone.
  const top = 'section.salt-section > div.salt-section__content > div.salt-block.salt-hero'
  const text = `${top} > div.salt-hero__text:nth-of-type(1)`
  const adapter = brokenAdapter({
    'hero/split-image-left': { from: 'href="/contact/"', to: 'href="/contacts/"' },
    'hero/split-image-right-later': { from: '<p class="salt-hero__subheading">[^<]*</p>', to: '' },
    'hero/stacked-image-divider': { from: 'class="salt-hero__text"', to: 'class="salt-hero__copy"' },
    'hero/full-bleed-no-background': { from: 'lived in', to: 'loved in' },
    'hero/empty': { html: '<p class="salt-hero">Nothing to see</p>\n' },
    'hero/minimal-centre-inverse-dark-alt': { exit: 3, stderr: 'boom: no template for hero\n' },
  })
  try {
    const r = await run(['--platform', 'broken', '--adapter', adapter.command, '--sections', 'hero', '--partial'])
    assert.equal(r.code, 1, r.out)
    assert.equal(r.report.ok, false)
    assert.deepEqual(r.report.sections.map((s) => s.id), ['hero'])
    const hero = section(r.report, 'hero')
    assert.equal(hero.status, 'fail')
    assert.equal(hero.fixtures.failed, 6)
    assert.equal(hero.fixtures.passed, hero.fixtures.total - 6)

    assert.deepEqual(failure(r.report, 'hero', 'split-image-left'), {
      case: 'split-image-left', kind: 'mismatch', difference: 'attribute',
      path: `${text} > div.salt-hero__actions > a.salt-button:nth-of-type(2)`,
      name: 'href', expected: '/contact/', found: '/contacts/',
    })

    const missing = failure(r.report, 'hero', 'split-image-right-later')
    assert.equal(missing.difference, 'missing')
    assert.equal(missing.path, `${text} > p.salt-hero__subheading`)
    assert.equal(missing.found, null)
    assert.match(missing.expected, /^<p class="salt-hero__subheading">$/)

    const renamed = failure(r.report, 'hero', 'stacked-image-divider')
    assert.equal(renamed.path, text)
    assert.deepEqual([renamed.name, renamed.expected, renamed.found], ['class', 'salt-hero__text', 'salt-hero__copy'])
    assert.deepEqual(hero.classes, { status: 'fail', unknown: [{ class: 'salt-hero__copy', cases: ['stacked-image-divider'] }] })

    const changed = failure(r.report, 'hero', 'full-bleed-no-background')
    assert.equal(changed.difference, 'text')
    assert.equal(changed.path, `${top} > div.salt-hero__text > h1 > #text`)
    assert.deepEqual([changed.expected, changed.found], ['Gardens designed to be lived in', 'Gardens designed to be loved in'])

    const zero = failure(r.report, 'hero', 'empty')
    assert.deepEqual([zero.difference, zero.path, zero.expected, zero.found], ['unexpected', 'p.salt-hero', null, '<p class="salt-hero">'])
    assert.match(zero.note, /renders nothing/)

    const crashed = failure(r.report, 'hero', 'minimal-centre-inverse-dark-alt')
    assert.deepEqual(crashed, { case: 'minimal-centre-inverse-dark-alt', kind: 'adapter', error: 'the adapter exited 3', stderr: 'boom: no template for hero\n' })

    assert.ok(r.out.includes(`- \`hero/split-image-left\`: attribute \`href\` at \`${text} > div.salt-hero__actions > a.salt-button:nth-of-type(2)\`: expected \`/contact/\`, found \`/contacts/\``), r.out)
    assert.ok(r.out.includes('- `hero/minimal-centre-inverse-dark-alt`: the adapter exited 3; stderr: `boom: no template for hero`'), r.out)
    assert.ok(r.out.includes('- class `salt-hero__copy` is on no element in contract/markup (cases: stacked-image-divider)'), r.out)
  } finally {
    rmSync(adapter.dir, { recursive: true, force: true })
  }
})

test('the chrome and views run too, reported by file: a broken header case fails the header and the run (SC-018)', async () => {
  const adapter = brokenAdapter({
    'site-header/wordmark-only': { from: 'class="salt-logo"', to: 'class="salt-logo salt-logo--big"' },
    'post/minimal': { exit: 4, stderr: 'no post template\n' },
  })
  try {
    const r = await run(['--platform', 'broken', '--adapter', adapter.command, ...withFields, ...withStyles])
    assert.equal(r.code, 1, r.out)
    assert.equal(r.report.ok, false)
    // The sections all pass; the run fails on the files alone.
    assert.equal(r.report.summary.fail, 0)
    assert.deepEqual(r.report.summary.files, { pass: r.report.files.length - 2, fail: 2, notShipped: 0 })
    const header = r.report.files.find((f) => f.id === 'site-header')
    assert.equal(header.kind, 'chrome')
    assert.equal(header.status, 'fail')
    assert.deepEqual(header.fixtures.failures.map((f) => [f.case, f.kind, f.difference, f.name]), [['wordmark-only', 'mismatch', 'attribute', 'class']])
    assert.deepEqual(header.classes.unknown, [{ class: 'salt-logo--big', cases: ['wordmark-only'] }])
    const post = r.report.files.find((f) => f.id === 'post')
    assert.deepEqual([post.kind, post.status, post.fixtures.failures[0].case, post.fixtures.failures[0].error], ['view', 'fail', 'minimal', 'the adapter exited 4'])
    assert.match(r.out, /\| site-header \| chrome \| \d+\/\d+ \| 1 unknown \|/)
    assert.ok(r.out.includes('### site-header'), r.out)
    assert.ok(r.out.includes('- `post/minimal`: the adapter exited 4'), r.out)
  } finally {
    rmSync(adapter.dir, { recursive: true, force: true })
  }
})

test('a full run cannot declare the chrome or an SC-018 view not shipped; a partial one can, and it is counted (review of #13, 4)', async () => {
  const full = await run(['--platform', 'reference', '--adapter', reference, ...withFields, ...withStyles, '--not-shipped', 'site-footer'])
  assert.equal(full.code, 2, full.out)
  assert.match(full.out, /--not-shipped: site-footer is required of every implementation \(SC-018\)/)
  const partial = await run(['--platform', 'reference', '--adapter', reference, ...withFields, ...withStyles, '--not-shipped', 'site-footer', '--partial'])
  assert.equal(partial.code, 1, partial.out)
  assert.deepEqual(partial.report.summary.files, { pass: partial.report.files.length - 1, fail: 0, notShipped: 1 })
  assert.match(partial.out, /Chrome, views and page: \d+ pass, 0 fail, 1 not shipped\./)
})

test('a full run cannot declare the case study view not shipped (SC-021)', async () => {
  const full = await run(['--platform', 'reference', '--adapter', reference, ...withFields, ...withStyles, '--not-shipped', 'case-study'])
  assert.equal(full.code, 2, full.out)
  assert.match(full.out, /--not-shipped: case-study is required of every implementation/)
})

test('a page is compared through pageOf: the platform\'s head and body scripts pass, a dropped scriptless style fails (SC-019)', async () => {
  const platform = String.raw`<meta charset="utf-8"><title>About us</title><script src="/_next/a.js"></script>`
  const adapter = brokenAdapter({
    'page/header-section-footer': { from: '<head>', to: `<head>${platform}` },
    'page/fallback-heading': { from: '<noscript>[\\s\\S]*?</noscript>', to: '' },
  })
  try {
    const r = await run(['--platform', 'broken', '--adapter', adapter.command, ...withFields, ...withStyles])
    assert.equal(r.code, 1, r.out)
    const page = r.report.files.find((f) => f.id === 'page')
    assert.equal(page.kind, 'page')
    assert.deepEqual(page.fixtures.failures.map((f) => [f.case, f.kind, f.difference]), [['fallback-heading', 'mismatch', 'missing']])
    assert.match(page.fixtures.failures[0].path, /^html > head > noscript/)
  } finally {
    rmSync(adapter.dir, { recursive: true, force: true })
  }
})

test('a page drawing a filter is compared with its head\'s filter noscript: a dropped one fails (review of #44, N1)', async () => {
  const adapter = brokenAdapter({
    'page/filter-showcase': { from: '<noscript>\\s*<style>\\.salt-filter[\\s\\S]*?</noscript>', to: '' },
  })
  try {
    const r = await run(['--platform', 'broken', '--adapter', adapter.command, ...withFields, ...withStyles])
    assert.equal(r.code, 1, r.out)
    const page = r.report.files.find((f) => f.id === 'page')
    assert.deepEqual(page.fixtures.failures.map((f) => [f.case, f.kind, f.difference]), [['filter-showcase', 'mismatch', 'missing']])
    assert.match(page.fixtures.failures[0].path, /^html > head > noscript/)
  } finally {
    rmSync(adapter.dir, { recursive: true, force: true })
  }
})

test('a framework\'s own attributes on an image fail the case: the runner masks neither data-nimg nor an inline style (SC-024, SC-029)', async () => {
  const adapter = brokenAdapter({
    'hero/split-image-left': { from: ' fetchpriority="high" decoding="async">', to: ' fetchpriority="high" decoding="async" data-nimg="1">' },
    'hero/full-bleed-background-inverse': { from: 'data-fit="cover"', to: 'data-fit="cover" style="color:transparent"' },
  })
  try {
    const r = await run(['--platform', 'broken', '--adapter', adapter.command, '--sections', 'hero', '--partial'])
    assert.equal(r.code, 1, r.out)
    assert.equal(section(r.report, 'hero').fixtures.failed, 2)
    const nimg = failure(r.report, 'hero', 'split-image-left')
    assert.deepEqual([nimg.difference, nimg.name, nimg.expected, nimg.found], ['attribute', 'data-nimg', null, '1'])
    const style = failure(r.report, 'hero', 'full-bleed-background-inverse')
    assert.deepEqual([style.difference, style.name, style.expected, style.found], ['attribute', 'style', null, 'color:transparent'])
  } finally {
    rmSync(adapter.dir, { recursive: true, force: true })
  }
})

test('a style attribute anywhere in the output fails the inline-style check, for a section and a file alike (SC-029)', async () => {
  const adapter = brokenAdapter({
    'hero/full-bleed-background-inverse': { from: 'data-strength="strong"', to: 'data-strength="strong" style="--salt-scrim-alpha: var(--scrim-strong)"' },
    'site-header/menu-submenus-phone-cta-sticky': { from: 'class="salt-logo" href="/"', to: 'class="salt-logo" href="/" style="--logo-height: 48px"' },
  })
  try {
    const r = await run(['--platform', 'broken', '--adapter', adapter.command, ...withFields, ...withStyles])
    assert.equal(r.code, 1, r.out)
    const hero = section(r.report, 'hero')
    assert.equal(hero.status, 'fail')
    assert.equal(hero.inlineStyles.status, 'fail')
    assert.deepEqual(hero.inlineStyles.cases.map((c) => c.case), ['full-bleed-background-inverse'])
    assert.match(hero.inlineStyles.cases[0].elements[0], /^<div style="--salt-scrim-alpha:/)
    const header = r.report.files.find((f) => f.id === 'site-header')
    assert.equal(header.status, 'fail')
    assert.deepEqual(header.inlineStyles.cases.map((c) => c.case), ['menu-submenus-phone-cta-sticky'])
    // Every other section and file passes the check.
    assert.ok(r.report.sections.filter((s) => s.id !== 'hero').every((s) => s.inlineStyles.status === 'pass'))
    assert.match(r.out, /\| Inline styles \|/)
    assert.match(r.out, /`hero\/full-bleed-background-inverse`: a style attribute, which nothing the contract draws carries/)
  } finally {
    rmSync(adapter.dir, { recursive: true, force: true })
  }
})

test('the inline-style check reads the raw output: an SVG child, the page\'s body and an empty style fail (SC-029)', async () => {
  const adapter = brokenAdapter({
    'site-footer/columns-socials-copyright': { from: 'aria-label="LinkedIn" fill="none" stroke="currentColor">', to: 'aria-label="LinkedIn" fill="none" stroke="currentColor"><path style="fill:red" d="M0 0"/>' },
    'page/header-section-footer': { from: '<body', to: '<body style="margin:0"' },
    'hero/full-bleed-background-inverse': { from: 'data-strength="strong"', to: 'data-strength="strong" style=""' },
  })
  try {
    const r = await run(['--platform', 'broken', '--adapter', adapter.command, ...withFields, ...withStyles])
    assert.equal(r.code, 1, r.out)
    const footer = r.report.files.find((f) => f.id === 'site-footer')
    assert.deepEqual(footer.inlineStyles.cases.map((c) => c.case), ['columns-socials-copyright'])
    assert.match(footer.inlineStyles.cases[0].elements[0], /^<path style="fill:red">/)
    const page = r.report.files.find((f) => f.id === 'page')
    assert.deepEqual(page.inlineStyles.cases.map((c) => c.case), ['header-section-footer'])
    assert.match(page.inlineStyles.cases[0].elements[0], /^<body style="margin:0">/)
    const hero = section(r.report, 'hero')
    assert.deepEqual(hero.inlineStyles.cases.map((c) => c.case), ['full-bleed-background-inverse'])
    assert.equal(hero.inlineStyles.cases[0].elements[0], '<div style="">')
  } finally {
    rmSync(adapter.dir, { recursive: true, force: true })
  }
})

test('a renderer that strips a placeholder and appends its value fails where the placeholder is not last (SC-031, review N1)', async () => {
  // What such a renderer draws from "{n}. page", "{name}: directions" and "{name} wrote this".
  const adapter = brokenAdapter({
    'listing/page-number-first': { from: 'aria-label="3. page"', to: 'aria-label=". page 3"' },
    'locations/directions-name-first': { from: 'aria-label="Bristol studio: directions"', to: 'aria-label=": directions Bristol studio"' },
    'post/byline-name-first': { from: '<span class="salt-post__byline"><a href="/team/priya-shah/">Priya Shah</a> wrote this</span>', to: '<span class="salt-post__byline">wrote this <a href="/team/priya-shah/">Priya Shah</a></span>' },
  })
  try {
    const r = await run(['--platform', 'broken', '--adapter', adapter.command, ...withFields, ...withStyles])
    assert.equal(r.code, 1, r.out)
    assert.ok(failure(r.report, 'listing', 'page-number-first'))
    assert.ok(failure(r.report, 'locations', 'directions-name-first'))
    const post = r.report.files.find((f) => f.id === 'post')
    assert.deepEqual(post.fixtures.failures.map((f) => f.case), ['byline-name-first'])
  } finally {
    rmSync(adapter.dir, { recursive: true, force: true })
  }
})

test('an icon\'s fill and stroke are not compared, every other attribute of it is (SC-024)', async () => {
  const STROKED = 'aria-label="LinkedIn" fill="none" stroke="currentColor"'
  const adapter = brokenAdapter({
    'site-footer/columns-socials-copyright': { from: STROKED, to: 'aria-label="LinkedIn" fill="currentColor" stroke="none"' },
    'site-footer/theme-toggle-button': { from: 'fill="none" stroke="currentColor"', to: 'fill="none" stroke="currentColor" stroke-width="2"' },
    'site-footer/display-preferences': { from: 'data-icon="instagram"', to: 'data-icon="globe"' },
  })
  try {
    const r = await run(['--platform', 'broken', '--adapter', adapter.command, '--sections', 'hero,site-footer', '--partial'])
    assert.equal(r.code, 1, r.out)
    const footer = r.report.files.find((f) => f.id === 'site-footer')
    // The filled mark is no failure: its case is among those that passed.
    assert.equal(footer.fixtures.passed, footer.fixtures.total - 2)
    assert.ok(!footer.fixtures.failures.some((f) => f.case === 'columns-socials-copyright'))
    assert.deepEqual(footer.fixtures.failures.map((f) => [f.case, f.difference, f.name, f.expected, f.found]), [
      ['display-preferences', 'attribute', 'data-icon', 'instagram', 'globe'],
      ['theme-toggle-button', 'attribute', 'stroke-width', null, '2'],
    ])
  } finally {
    rmSync(adapter.dir, { recursive: true, force: true })
  }
})

test('an archive\'s and a search\'s pagination addresses are not compared, their structure is, and a listing section\'s still are (SC-023)', async () => {
  const fixture = (rel) => readFileSync(path.join(pkg, 'fixtures', rel), 'utf8')
  const archive = fixture('archive/topic.html').replaceAll('{{salt:page-href}}', '/blog/topics/soil?page=2')
  const search = fixture('search/results.html').replaceAll('{{salt:page-href}}', '/?s=hedge&amp;paged=2')
  assert.ok(archive.includes('/blog/topics/soil?page=2') && search.includes('/?s=hedge&amp;paged=2'))
  const shape = brokenAdapter({
    'archive/topic': { html: archive },
    'search/results': { html: search },
    'listing/cards-with-pagination': { from: 'href="/journal/page/3/" aria-label', to: 'href="/journal?page=3" aria-label' },
  })
  const structure = brokenAdapter({
    'archive/topic': { html: archive.replace(' aria-current="page"', '') },
    'search/results': { html: search.replace('aria-label="Page 2"', 'aria-label="2"') },
  })
  try {
    const r = await run(['--platform', 'broken', '--adapter', shape.command, ...withFields, ...withStyles])
    assert.equal(r.code, 1, r.out)
    for (const id of ['archive', 'search']) assert.equal(r.report.files.find((f) => f.id === id).status, 'pass', id)
    const { name, expected: was, found } = failure(r.report, 'listing', 'cards-with-pagination')
    assert.deepEqual([name, was, found], ['href', '/journal/page/3/', '/journal?page=3'])
    const s = await run(['--platform', 'broken', '--adapter', structure.command, '--sections', 'hero,archive,search', '--partial'])
    const failures = (id) => s.report.files.find((f) => f.id === id).fixtures.failures.map((f) => [f.case, f.difference, f.name, f.expected, f.found])
    assert.deepEqual(failures('archive'), [['topic', 'attribute', 'aria-current', 'page', null]])
    assert.deepEqual(failures('search'), [['results', 'attribute', 'aria-label', 'Page 2', '2']])
  } finally {
    rmSync(shape.dir, { recursive: true, force: true })
    rmSync(structure.dir, { recursive: true, force: true })
  }
})

test('--sections takes a chrome or view id, and a partial run runs only what it names', async () => {
  const r = await run(['--platform', 'reference', '--adapter', reference, ...withFields, ...withStyles, '--sections', 'hero,site-footer', '--partial'])
  assert.equal(r.code, 1, r.out)
  assert.deepEqual(r.report.sections.map((s) => s.id), ['hero'])
  assert.deepEqual(r.report.files.map((f) => [f.id, f.status]), [['site-footer', 'pass']])
  const bad = await run(['--platform', 'reference', '--adapter', reference, '--sections', 'site-sidebar', '--partial'])
  assert.equal(bad.code, 2, bad.out)
  assert.match(bad.out, /site-sidebar is not a section in contract\/sections\.json, nor a chrome or view file with fixtures/)
})

test('a section the implementation does not ship is reported as not shipped, not failed', async () => {
  const shipped = JSON.parse(readFileSync(path.join(pkg, 'contract', 'sections.json'), 'utf8')).sections.map((s) => s.id).filter((id) => !['pricing', 'tabs'].includes(id))
  const f = snapshotFiles({ ...ICONS, sections: shipped })
  after(() => rmSync(f.dir, { recursive: true, force: true }))
  const r = await run(['--platform', 'reference', '--adapter', reference, ...f.payload, ...withStyles, '--not-shipped', 'pricing,tabs'])
  assert.equal(r.code, 0, r.out)
  assert.equal(r.report.ok, true)
  assert.deepEqual(r.report.sections.filter((s) => s.status !== 'pass').map((s) => s.id), ['tabs', 'pricing'])
  const { files, ...bySection } = r.report.summary
  assert.deepEqual(bySection, { pass: 15, fail: 0, incomplete: 0, notShipped: 2 })
  assert.deepEqual(section(r.report, 'pricing'), { id: 'pricing', status: 'not shipped' })
  assert.match(r.out, /\| pricing \| not shipped \|/)
})

test('field parity: a matching snapshot passes, and a renamed field fails its own section only', async () => {
  const dir = scratch()
  try {
    writeFileSync(path.join(dir, 'options.json'), JSON.stringify(ICONS))
    writeFileSync(path.join(dir, 'blocks.json'), payloadSnapshot(ICONS))
    writeFileSync(path.join(dir, 'acf.json'), acfSnapshot(ICONS))
    const base = ['--platform', 'reference', '--adapter', reference, '--sections', 'hero,faq', '--partial', ...withStyles, '--fields-options', path.join(dir, 'options.json')]
    for (const flag of ['--payload-snapshot', '--acf-snapshot']) {
      const ok = await run([...base, flag, path.join(dir, flag === '--payload-snapshot' ? 'blocks.json' : 'acf.json')])
      assert.deepEqual(ok.report.sections.map((s) => [s.status, s.fields.status]), [['pass', 'pass'], ['pass', 'pass']], ok.out)
    }

    const blocks = JSON.parse(payloadSnapshot(ICONS))
    blocks.find((b) => b.slug === 'hero').fields.find((f) => f.name === 'heading').name = 'headline'
    writeFileSync(path.join(dir, 'blocks.json'), JSON.stringify(blocks, null, 2) + '\n')
    const r = await run([...base, '--payload-snapshot', path.join(dir, 'blocks.json')])
    assert.equal(r.code, 1, r.out)
    assert.equal(section(r.report, 'faq').fields.status, 'pass')
    assert.equal(section(r.report, 'faq').status, 'pass')
    const hero = section(r.report, 'hero')
    assert.equal(hero.status, 'fail')
    assert.equal(hero.fields.status, 'fail')
    assert.ok(hero.fields.problems.includes('blocks[hero].fields[headline] is in the snapshot and no longer generated'), hero.fields.problems.join('\n'))
    assert.ok(hero.fields.problems.includes('blocks[hero].fields[heading] is generated and not in the snapshot'))
    assert.match(r.out, /- fields: blocks\[hero\]\.fields\[headline\] is in the snapshot and no longer generated/)

    const groups = JSON.parse(acfSnapshot(ICONS))
    groups[0].fields[0].layouts.find((l) => l.name === 'faq').sub_fields.find((f) => f.name === 'heading').name = 'title'
    writeFileSync(path.join(dir, 'acf.json'), JSON.stringify(groups, null, 2) + '\n')
    const acf = await run([...base, '--acf-snapshot', path.join(dir, 'acf.json')])
    assert.equal(acf.code, 1, acf.out)
    assert.equal(section(acf.report, 'hero').fields.status, 'pass')
    assert.ok(section(acf.report, 'faq').fields.problems.some((p) => p.startsWith('groups[group_salt_sections].fields[sections].layouts[faq].sub_fields[title]')))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('stylesheet pin: the served CSS must be styles/salt.css byte for byte, from a file or a URL (review P1)', async () => {
  const dir = scratch()
  const bundle = readFileSync(path.join(pkg, 'styles', 'salt.css'))
  const server = createServer((req, res) => {
    if (req.url === '/salt.css') { res.writeHead(200, { 'content-type': 'text/css' }); res.end(bundle); return }
    res.writeHead(404); res.end()
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${server.address().port}`
  try {
    const base = ['--platform', 'reference', '--adapter', reference, '--sections', 'faq', '--partial', ...withFields]
    const served = path.join(dir, 'app.css')
    const changed = Buffer.from(bundle)
    changed[100] = changed[100] === 0x20 ? 0x09 : 0x20
    writeFileSync(served, changed)
    const r = await run([...base, '--styles', served])
    assert.equal(r.code, 1, r.out)
    assert.deepEqual(r.report.stylesheets, { served, bundle: 'styles/salt.css', contract: version, ok: false, status: 'differs', firstDifferingByte: 100 })
    assert.equal(section(r.report, 'faq').stylesheets.status, 'fail')
    assert.match(r.out, /against this contract's `styles\/salt\.css` \(.+\): differs from byte 100\./)

    writeFileSync(served, bundle)
    const same = await run([...base, '--styles', served])
    assert.equal(same.report.stylesheets.status, 'identical')
    assert.equal(section(same.report, 'faq').stylesheets.status, 'pass')

    const gone = await run([...base, '--styles', path.join(dir, 'nothing.css')])
    assert.equal(gone.report.stylesheets.status, 'missing')
    assert.equal(gone.report.stylesheets.ok, false)

    // The package's own bundle or styles/, however named, is no pin: refused.
    for (const own of [path.join(pkg, 'styles', 'salt.css'), path.join(pkg, 'styles'), path.join(pkg, 'styles', 'sections.css'), path.join(pkg, 'styles', '..', 'styles', 'salt.css')]) {
      const refused = await run([...base, '--styles', own])
      assert.equal(refused.code, 2, `${own}: ${refused.out}`)
      assert.match(refused.out, /is inside this package/)
    }

    // A link elsewhere to the package's own bundle serves the right bytes, so it is no refusal (review Q5).
    const link = path.join(dir, 'public-salt.css')
    symlinkSync(path.join(pkg, 'styles', 'salt.css'), link)
    const linked = await run([...base, '--styles', link])
    assert.equal(linked.report?.stylesheets.status, 'identical', linked.out)
    assert.equal(section(linked.report, 'faq').stylesheets.status, 'pass')
    // A directory link into the package still names the package's own file.
    symlinkSync(path.join(pkg, 'styles'), path.join(dir, 'linked-styles'))
    const throughDir = await run([...base, '--styles', path.join(dir, 'linked-styles', 'salt.css')])
    assert.equal(throughDir.code, 2, throughDir.out)

    const fetched = await run([...base, '--styles-url', `${origin}/salt.css`])
    assert.equal(fetched.report.stylesheets.status, 'identical', fetched.out)
    assert.equal(section(fetched.report, 'faq').stylesheets.status, 'pass')
    const notFound = await run([...base, '--styles-url', `${origin}/other.css`])
    assert.deepEqual([notFound.report.stylesheets.status, notFound.report.stylesheets.error], ['unreachable', 'answered 404'])

    // A version the caller states proves nothing about the bytes served, so it is no pin.
    const stated = await run([...base, '--styles-version', version])
    assert.equal(stated.code, 2, stated.out)
    assert.match(stated.out, /unknown argument --styles-version/)
  } finally {
    server.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the endpoint form: a POSTed case answered 200 passes, any other status fails that case', async () => {
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', (d) => { body += d })
    req.on('end', () => {
      const input = JSON.parse(body)
      const sdir = path.join(pkg, 'fixtures', input.section)
      const match = ['empty', 'many', 'one-inverse'].find((n) => readFileSync(path.join(sdir, `${n}.json`), 'utf8') === body)
      if (req.headers['content-type'] !== 'application/json' || !match) { res.writeHead(400); res.end('not a case'); return }
      if (match === 'many') { res.writeHead(500, { 'content-type': 'text/plain' }); res.end('template error'); return }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      res.end(readFileSync(path.join(sdir, `${match}.html`)))
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const r = await run(['--platform', 'endpoint', '--endpoint', `http://127.0.0.1:${server.address().port}/render`, '--sections', 'faq', '--partial'])
    assert.equal(r.code, 1, r.out)
    const faq = section(r.report, 'faq')
    assert.equal(faq.fixtures.passed, faq.fixtures.total - 1)
    assert.deepEqual(failure(r.report, 'faq', 'many'), { case: 'many', kind: 'adapter', error: 'the endpoint answered 500', stderr: 'template error' })
    assert.equal(r.report.adapter.kind, 'endpoint')
  } finally {
    server.close()
  }
})

test('arguments: unknown, empty, duplicated or contradictory flags are refused with exit 2', async () => {
  const ok = ['--platform', 'x', '--adapter', 'true']
  assert.throws(() => parseConformanceArguments([...ok, '--sectons', 'hero']), /unknown argument --sectons/)
  assert.throws(() => parseConformanceArguments([...ok, '--sections', '']), /not an empty one/)
  assert.throws(() => parseConformanceArguments([...ok, '--sections', 'hero']), /pass --partial/)
  assert.throws(() => parseConformanceArguments([...ok, '--partial', '--partial']), /--partial is given twice/)
  assert.equal(parseConformanceArguments([...ok, '--partial', '--sections', 'hero']).partial, true)
  assert.equal(parseConformanceArguments(ok).partial, false)
  assert.throws(() => parseConformanceArguments([...ok, '--partial', '--sections', 'hero', '--sections', 'faq']), /--sections is given twice/)
  assert.throws(() => parseConformanceArguments([...ok, '--sections']), /needs a value/)
  assert.throws(() => parseConformanceArguments([...ok, '--partial', '--sections', '--jobs']), /not the flag --jobs/)
  assert.throws(() => parseConformanceArguments([...ok, '--endpoint', 'http://x']), /cannot be used together/)
  assert.throws(() => parseConformanceArguments([...ok, '--styles-version', '1']), /unknown argument --styles-version/)
  assert.throws(() => parseConformanceArguments([...ok, '--styles', 'a.css', '--styles-url', 'http://x/a.css']), /cannot be used together/)
  assert.throws(() => parseConformanceArguments(['--adapter', 'true']), /--platform/)
  assert.throws(() => parseConformanceArguments(['--platform', 'x']), /--adapter <command> or --endpoint <url>/)
  assert.throws(() => parseConformanceArguments([...ok, '--jobs', '0']), /at least 1/)
  assert.throws(() => parseConformanceArguments([...ok, '--fields-options', 'o.json']), /needs --payload-snapshot or --acf-snapshot/)
  for (const args of [[...ok, '--partial', '--sections', 'heroes'], [...ok, '--partial', '--sections', 'hero', '--not-shipped', 'hero'], [...ok, '--sections', 'hero'], [...ok, '--bogus', '1']]) {
    const r = await run(args)
    assert.equal(r.code, 2, r.out)
    assert.equal(r.report, null)
  }
})

// ── Client states (ID-4144) ──────────────────────────────────────────────────────────────────

const CLIENT_CASES = ['site-header/drawer-open', 'site-header/mega-drawer-open', 'site-header/theme-toggle-button', 'site-footer/consent-panel-open', 'site-footer/theme-toggle-button']
// The script-only states a server adapter refuses, as Salt for Next.js's does: the five client
// states and the WordPress-only maps panel.
const refusing = () => brokenAdapter(Object.fromEntries([...CLIENT_CASES, 'site-footer/consent-panel-maps']
  .map((c) => [c, { exit: 1, stderr: 'a client island\'s own state\n' }])))

/**
 * A case's fixture as a page's script leaves it: each submenu toggle mounted as a button in an
 * li[data-enhanced], the open dialog portalled after the chrome to <body>, and the drawer carrying
 * the burger's measured box as `style` (here `drawerStyle`).
 */
function hydratedForm(name, drawerStyle = '--salt-drawer-toggle-block-start: 12px; --salt-drawer-toggle-inline-end: 16px') {
  let html = readFileSync(path.join(pkg, 'fixtures', `${name}.html`), 'utf8')
  html = html.replace(/<li class="salt-nav__item"( data-mega="[a-z]+")?>(\s*<(a|span) class="salt-nav__link"[^>]*>[^<]*<\/\3>\s*)<span class="salt-nav__toggle" ([^>]*) aria-hidden="true">([\s\S]*?)<\/span>/g,
    (_m, mega = '', link, _tag, attrs, caret) => `<li class="salt-nav__item"${mega} data-enhanced>${link}<button type="button" class="salt-nav__toggle" ${attrs}>${caret}</button>`)
  const dialog = /<dialog class="(?:salt-drawer|salt-consent-panel)"[\s\S]*?<\/dialog>\s*/.exec(html)?.[0]
  if (dialog) html = `${html.replace(dialog, '').trimEnd()}\n${dialog}`
  return html.replace('<dialog class="salt-drawer"', `<dialog class="salt-drawer" style="${drawerStyle}"`)
}

function clientStatesFile(results) {
  const dir = scratch()
  const file = path.join(dir, 'client-states.json')
  writeFileSync(file, JSON.stringify(results.format ? results : { format: 'salt-client-states/1', results }))
  return { dir, file }
}
const resultsFor = (cases, form = hydratedForm) => cases.map((c) => ({ case: c, check: `tests/client-states.test.tsx › ${c}`, html: form(c) }))

test('a refused client state fails the run without a post-hydration result, and passes with one named by its check (ID-4144)', async () => {
  const drawer = hydratedForm('site-header/drawer-open')
  // The form given is the hydrated one, not the fixture's: so the runner, not the test, puts it back.
  assert.match(drawer, /<li class="salt-nav__item" data-enhanced>/)
  assert.match(hydratedForm('site-header/mega-drawer-open'), /<li class="salt-nav__item" data-mega="rows" data-enhanced>/)
  assert.match(drawer, /<\/header>\n<dialog class="salt-drawer" style="--salt-drawer-toggle-block-start/)
  assert.match(hydratedForm('site-footer/consent-panel-open'), /<\/footer>\n<dialog class="salt-consent-panel"/)
  const adapter = refusing()
  const states = clientStatesFile(resultsFor(CLIENT_CASES))
  try {
    const without = await run(['--platform', 'nextjs', '--adapter', adapter.command, ...withFields, ...withStyles])
    assert.equal(without.code, 1, without.out)
    assert.equal(without.report.ok, false)
    const failed = without.report.files.flatMap((f) => f.fixtures?.failures.map((x) => `${f.id}/${x.case}`) ?? [])
    assert.deepEqual(failed.sort(), [...CLIENT_CASES].sort())

    const r = await run(['--platform', 'nextjs', '--adapter', adapter.command, ...withFields, ...withStyles, '--client-states', states.file])
    assert.equal(r.code, 0, r.out)
    assert.equal(r.report.ok, true)
    const header = r.report.files.find((f) => f.id === 'site-header')
    const footer = r.report.files.find((f) => f.id === 'site-footer')
    assert.deepEqual(header.fixtures.afterHydration, [
      { case: 'drawer-open', check: 'tests/client-states.test.tsx › site-header/drawer-open' },
      { case: 'mega-drawer-open', check: 'tests/client-states.test.tsx › site-header/mega-drawer-open' },
      { case: 'theme-toggle-button', check: 'tests/client-states.test.tsx › site-header/theme-toggle-button' },
    ])
    assert.deepEqual(footer.fixtures.afterHydration.map((h) => h.case), ['consent-panel-open', 'theme-toggle-button'])
    // The maps panel is WordPress's alone: not run here, and named.
    assert.deepEqual(footer.fixtures.otherPlatforms, [{ case: 'consent-panel-maps', platforms: ['wordpress'] }])
    assert.equal(footer.fixtures.total, readdirSync(path.join(pkg, 'fixtures', 'site-footer')).filter((f) => f.endsWith('.json')).length - 1)
    assert.ok(r.out.includes('- `site-header/drawer-open`: met after hydration by `tests/client-states.test.tsx › site-header/drawer-open`, not by the adapter'), r.out)
    assert.ok(r.out.includes('- `site-footer/consent-panel-maps`: not run, as it is wordpress\'s alone'), r.out)
  } finally {
    for (const d of [adapter.dir, states.dir]) rmSync(d, { recursive: true, force: true })
  }
})

test('a post-hydration result is compared like any output: a wrong one fails, and only script\'s measured box escapes the inline-style check (ID-4144)', async () => {
  const adapter = refusing()
  const states = clientStatesFile([
    // Another property in the drawer's style: it stays, and the inline-style check fails it.
    { case: 'site-header/drawer-open', check: 'drawer', html: hydratedForm('site-header/drawer-open', '--salt-drawer-toggle-block-start: 12px; color: red') },
    // The toggle unpressed where the case stores dark.
    { case: 'site-header/theme-toggle-button', check: 'toggle', html: hydratedForm('site-header/theme-toggle-button').replace('aria-pressed="true"', 'aria-pressed="false"') },
    ...resultsFor(['site-header/mega-drawer-open', 'site-footer/consent-panel-open', 'site-footer/theme-toggle-button']),
  ])
  try {
    assert.match(hydratedForm('site-header/theme-toggle-button'), /aria-pressed="true"/)
    const r = await run(['--platform', 'nextjs', '--adapter', adapter.command, ...withFields, ...withStyles, '--client-states', states.file])
    assert.equal(r.code, 1, r.out)
    const header = r.report.files.find((f) => f.id === 'site-header')
    assert.equal(header.status, 'fail')
    assert.deepEqual(header.inlineStyles.cases.map((c) => c.case), ['drawer-open'])
    assert.match(header.inlineStyles.cases[0].elements[0], /^<dialog style="--salt-drawer-toggle-block-start:12px;color:red">$/)
    assert.deepEqual(header.fixtures.failures.map((f) => [f.case, f.difference, f.name]), [['drawer-open', 'attribute', 'style'], ['theme-toggle-button', 'attribute', 'aria-pressed']])
    assert.equal(r.report.files.find((f) => f.id === 'site-footer').status, 'pass')
  } finally {
    for (const d of [adapter.dir, states.dir]) rmSync(d, { recursive: true, force: true })
  }
})

test('--client-states takes only the five client states, in its own format; anything else is a usage error (ID-4144)', async () => {
  const bad = [
    resultsFor(['site-footer/consent-panel-maps']),
    resultsFor(['site-header/wordmark-only'], (c) => readFileSync(path.join(pkg, 'fixtures', `${c}.html`), 'utf8')),
    [...resultsFor(['site-header/drawer-open']), ...resultsFor(['site-header/drawer-open'])],
    [{ case: 'site-header/drawer-open', html: '<header></header>' }],
    [{ case: 'site-header/drawer-open', check: 'x', html: '<header></header>', state: 'open' }],
    { format: 'salt-client-states/2', results: [] },
  ]
  for (const results of bad) {
    const states = clientStatesFile(results)
    try {
      const r = await run(['--platform', 'nextjs', '--adapter', reference, ...withFields, ...withStyles, '--client-states', states.file])
      assert.equal(r.code, 2, `${JSON.stringify(results).slice(0, 120)}\n${r.out}`)
      assert.equal(r.report, null)
      assert.match(r.out, /--client-states/)
    } finally {
      rmSync(states.dir, { recursive: true, force: true })
    }
  }
})

test('hydratedOf puts back only what script does by the contract: an attribute the server form lacks still differs (ID-4144)', () => {
  const props = ['--salt-drawer-toggle-block-start']
  const toggle = (extra) => `<header><ul><li class="salt-nav__item" data-enhanced><button type="button" class="salt-nav__toggle" aria-expanded="false"${extra}></button></li></ul><button class="salt-header__burger"></button></header>`
  assert.equal(hydratedOf(`${toggle('')}<dialog class="salt-drawer" style="--salt-drawer-toggle-block-start: 3px"></dialog>`, props),
    '<header><ul><li class="salt-nav__item"><span aria-expanded="false" aria-hidden="true" class="salt-nav__toggle"></span></li></ul><button class="salt-header__burger"></button><dialog class="salt-drawer"></dialog></header>')
  assert.match(hydratedOf(toggle(' data-x="1"'), props), /<span aria-expanded="false" aria-hidden="true" class="salt-nav__toggle" data-x="1">/)
  // A property script does not write, or a style on another element, stays.
  assert.match(hydratedOf(`${toggle('')}<dialog class="salt-drawer" style="--salt-drawer-toggle-inline-end: 3px"></dialog>`, props), /style="--salt-drawer-toggle-inline-end:3px"/)
  assert.match(hydratedOf('<header><nav style="--salt-drawer-toggle-block-start: 3px"></nav></header>', props), /<nav style=/)
  // A dialog with nowhere to go is left where it was, and differs.
  assert.equal(hydratedOf('<footer></footer><dialog class="salt-consent-panel"></dialog>', props), '<footer></footer><dialog class="salt-consent-panel"></dialog>')
})

test('the WordPress-only maps panel runs on wordpress, and on no other platform (ID-4144)', async () => {
  const wp = await run(['--platform', 'wordpress', '--adapter', reference, ...withFields, ...withStyles])
  assert.equal(wp.code, 0, wp.out)
  const footer = wp.report.files.find((f) => f.id === 'site-footer')
  assert.equal(footer.fixtures.otherPlatforms, undefined)
  assert.equal(footer.fixtures.total, readdirSync(path.join(pkg, 'fixtures', 'site-footer')).filter((f) => f.endsWith('.json')).length)
  assert.doesNotMatch(wp.out, /## Client states/)
})

test('firstDifference reads past what the normaliser removes, and finds an extra element as unexpected', () => {
  assert.equal(firstDifference('<p class="b a">x</p>', '<p  class="a b" >x</p>\n'), null)
  assert.deepEqual(firstDifference('<ul><li>a</li></ul>', '<ul><li>a</li><li>b</li></ul>'),
    { path: 'ul > li:nth-of-type(2)', kind: 'unexpected', expected: null, found: '<li>' })
  assert.deepEqual(firstDifference('<div><p>a</p></div>', '<div><span>a</span></div>'),
    { path: 'div > p', kind: 'element', expected: '<p>', found: '<span>' })
})

// ── Review C1, C2, C6, C7 ─────────────────────────────────────────────────────────────────────

const ids = JSON.parse(readFileSync(path.join(pkg, 'contract', 'sections.json'), 'utf8')).sections.map((s) => s.id)

/** Snapshots and options in a scratch directory, from `options`, optionally edited. */
function snapshotFiles(options, edit = (x) => x) {
  const dir = scratch()
  writeFileSync(path.join(dir, 'options.json'), JSON.stringify(options))
  writeFileSync(path.join(dir, 'payload.json'), JSON.stringify(edit(JSON.parse(payloadSnapshot(options))), null, 2) + '\n')
  writeFileSync(path.join(dir, 'acf.json'), acfSnapshot(options))
  return { dir, payload: ['--payload-snapshot', path.join(dir, 'payload.json'), '--fields-options', path.join(dir, 'options.json')],
    acf: ['--acf-snapshot', path.join(dir, 'acf.json'), '--fields-options', path.join(dir, 'options.json')] }
}

test('field parity: a block that is no contract section fails every shipped section (review C1)', async () => {
  const f = snapshotFiles(ICONS, (blocks) => [...blocks, { ...blocks[0], slug: 'legacy-banner' }])
  try {
    const r = await run(['--platform', 'reference', '--adapter', reference, ...f.payload, ...withStyles])
    assert.equal(r.code, 1, r.out)
    assert.equal(r.report.ok, false)
    assert.ok(r.report.fields.problems.includes('blocks[legacy-banner] is in the snapshot and no longer generated'), r.report.fields.problems.join('\n'))
    assert.ok(r.report.sections.every((s) => s.status === 'fail' && s.fields.status === 'fail'))
  } finally {
    rmSync(f.dir, { recursive: true, force: true })
  }
})

test('field parity: a section declared not shipped but in the snapshot fails the run (review C1, C6)', async () => {
  const f = snapshotFiles(ICONS, (blocks) => { blocks.find((b) => b.slug === 'pricing').fields[0].name = 'drifted'; return blocks })
  try {
    for (const platform of ['payload', 'acf']) {
      const r = await run(['--platform', 'reference', '--adapter', reference, ...f[platform], ...withStyles, '--not-shipped', 'pricing'])
      assert.equal(r.code, 1, r.out)
      assert.equal(r.report.ok, false)
      assert.ok(r.report.fields.problems.some((p) => p.startsWith('pricing is declared not shipped, and its fields are in the snapshot')), r.report.fields.problems.join('\n'))
      assert.ok(r.report.sections.filter((s) => s.status !== 'not shipped').every((s) => s.fields.status === 'fail'))
    }
  } finally {
    rmSync(f.dir, { recursive: true, force: true })
  }
})

test('field parity: a shipped section missing from the snapshot fails (review C2)', async () => {
  const f = snapshotFiles({ ...ICONS, sections: ids.filter((id) => id !== 'faq') })
  try {
    for (const platform of ['payload', 'acf']) {
      const r = await run(['--platform', 'reference', '--adapter', reference, ...f[platform], ...withStyles])
      assert.equal(r.code, 1, r.out)
      assert.deepEqual(section(r.report, 'faq').fields, { status: 'fail', problems: ['faq is not in the field snapshot'] })
      assert.equal(section(r.report, 'hero').status, 'pass')
    }
    // Declared not shipped, its absence is right.
    const r = await run(['--platform', 'reference', '--adapter', reference, ...f.payload, ...withStyles, '--not-shipped', 'faq'])
    assert.equal(r.code, 0, r.out)
  } finally {
    rmSync(f.dir, { recursive: true, force: true })
  }
})

test('a run that ships no section is refused (review C6)', async () => {
  const r = await run(['--platform', 'reference', '--adapter', reference, ...withFields, ...withStyles, '--not-shipped', ids.join(',')])
  assert.equal(r.code, 2, r.out)
  assert.match(r.out, /ships no section/)
})

test('a shipped section drawing a class only a not-shipped section draws fails the run (review C6)', async () => {
  const f = snapshotFiles({ ...ICONS, sections: ids.filter((id) => id !== 'pricing') })
  const adapter = brokenAdapter({ 'faq/many': { from: 'class="salt-intro"', to: 'class="salt-intro salt-pricing__badge"' } })
  try {
    const r = await run(['--platform', 'reference', '--adapter', adapter.command, ...f.payload, ...withStyles, '--not-shipped', 'pricing'])
    assert.equal(r.code, 1, r.out)
    assert.deepEqual(r.report.problems, ['pricing is declared not shipped, and the output uses its class salt-pricing__badge (faq/many)'])
    assert.match(r.out, /pricing is declared not shipped, and the output uses its class salt-pricing__badge \(faq\/many\)/)
  } finally {
    rmSync(f.dir, { recursive: true, force: true })
    rmSync(adapter.dir, { recursive: true, force: true })
  }
})

test('firstDifference reads a class change on the first of several like siblings as that attribute (review C7)', () => {
  const expected = readFileSync(path.join(pkg, 'fixtures', 'tabs', 'many-tabbed.html'), 'utf8')
  const actual = expected.replace('<div class="salt-tabs__control">', '<div class="salt-tabs__choice">')
  const d = firstDifference(expected, actual)
  assert.equal(d.kind, 'attribute', JSON.stringify(d))
  assert.equal(d.name, 'class')
  assert.deepEqual([d.expected, d.found], ['salt-tabs__control', 'salt-tabs__choice'])
  assert.match(d.path, / > div\.salt-tabs__list:nth-of-type\(1\) > div\.salt-tabs__control:nth-of-type\(1\)$/)
  // A sibling really removed is still read as missing, when the next one matches exactly.
  const removed = firstDifference('<ul><li class="a">1</li><li class="a">2</li></ul>', '<ul><li class="a">2</li></ul>')
  assert.deepEqual(removed, { path: 'ul > li.a:nth-of-type(1)', kind: 'missing', expected: '<li class="a">', found: null })
})

// ── Review P2: children are aligned, not compared index by index ─────────────────────────────

test('firstDifference aligns children: a dropped tab panel whose successors renumber is that panel missing (review P2)', () => {
  const expected = readFileSync(path.join(pkg, 'fixtures', 'tabs', 'many-tabbed.html'), 'utf8')
  const at = expected.indexOf('<div class="salt-tabs__panels">')
  const panels = expected.slice(at)
  const first = panels.indexOf('<div class="salt-tabs__panel" id="tabs-many__panel-1"')
  const second = panels.indexOf('<div class="salt-tabs__panel" id="tabs-many__panel-2"')
  const renumbered = (panels.slice(0, first) + panels.slice(second))
    .replace('__panel-2"', '__panel-1"').replace('__label-2"', '__label-1"')
    .replace('__panel-3"', '__panel-2"').replace('__label-3"', '__label-2"')
  const d = firstDifference(expected, expected.slice(0, at) + renumbered)
  assert.equal(d.kind, 'missing', JSON.stringify(d))
  assert.match(d.path, / > div\.salt-tabs__panels:nth-of-type\(2\) > div\.salt-tabs__panel:nth-of-type\(1\)$/)
  assert.match(d.expected, /id="tabs-many__panel-1"/)
  assert.equal(d.found, null)
})

test('firstDifference reports two siblings swapped as order, with both positions (review P2)', () => {
  const expected = readFileSync(path.join(pkg, 'fixtures', 'faq', 'many.html'), 'utf8')
  const eyebrow = expected.match(/<p class="salt-eyebrow">[^<]*<\/p>/)[0]
  const heading = expected.match(/<h2 [^>]*>[^<]*<\/h2>/)[0]
  const swapped = expected.replace(eyebrow, '\u0000').replace(heading, eyebrow).replace('\u0000', heading)
  const d = firstDifference(expected, swapped)
  assert.equal(d.kind, 'order', JSON.stringify(d))
  assert.match(d.path, / > div\.salt-block > p\.salt-eyebrow:nth-of-type\(1\)$/)
  assert.deepEqual([d.expectedAt, d.foundAt], [1, 2])
  assert.equal(d.expected, '<p class="salt-eyebrow">')
  assert.equal(d.found, '<p class="salt-eyebrow">')
  const failures = [{ case: 'many', kind: 'mismatch', difference: d.kind, ...d, kind: 'mismatch' }]
  const markdown = renderMarkdown({ platform: 'x', implementation: { version: null }, contract: { package: 'p', version: '0' }, ok: false, partial: false,
    summary: { pass: 0, fail: 1, incomplete: 0, notShipped: 0 }, adapter: { kind: 'command', target: 'a' }, problems: [], fields: null, stylesheets: null,
    sections: [{ id: 'faq', status: 'fail', fixtures: { total: 1, passed: 0, failed: 1, failures }, fields: { status: 'not run', problems: [] }, classes: { status: 'pass', unknown: [] }, stylesheets: { status: 'not run' } }] })
  assert.match(markdown, /- `faq\/many`: order at `[^`]+p\.salt-eyebrow:nth-of-type\(1\)`: `<p class="salt-eyebrow">` expected at position 1, found at 2/)
})

test('firstDifference descends into an aligned pair for an attribute or text change, past a missing sibling (review P2)', () => {
  assert.deepEqual(firstDifference('<ul><li>a</li><li>b</li><li>c</li></ul>', '<ul><li>a</li><li>c</li></ul>'),
    { path: 'ul > li:nth-of-type(2)', kind: 'missing', expected: '<li>', found: null })
  assert.deepEqual(firstDifference('<ul><li>a</li><li>b</li></ul>', '<ul><li>a</li><li>B</li></ul>'),
    { path: 'ul > li:nth-of-type(2) > #text', kind: 'text', expected: 'b', found: 'B' })
})

// ── Final review Q2 to Q4: identical nodes anchor the alignment ──────────────────────────────

test('firstDifference reports a swap of like siblings as order, not as their contents changed (review Q2)', () => {
  const expected = readFileSync(path.join(pkg, 'fixtures', 'faq', 'many.html'), 'utf8')
  const items = [...expected.matchAll(/<details[\s\S]*?<\/details>/g)].map((m) => m[0])
  assert.ok(items.length >= 2)
  const swapped = expected.replace(items[0], '\u0000').replace(items[1], items[0]).replace('\u0000', items[1])
  const d = firstDifference(expected, swapped)
  assert.equal(d.kind, 'order', JSON.stringify(d))
  assert.match(d.path, / > details\.salt-accordion__item:nth-of-type\(1\)$/)
  assert.deepEqual([d.expectedAt, d.foundAt], [1, 2])

  const rotated = firstDifference('<ol><li>1</li><li>2</li><li>3</li></ol>', '<ol><li>2</li><li>1</li><li>3</li></ol>')
  assert.deepEqual(rotated, { path: 'ol > li:nth-of-type(1)', kind: 'order', expected: '<li>', found: '<li>', expectedAt: 1, foundAt: 2 })
})

test('firstDifference reports order only for an identical node: one dropped and another added are missing and unexpected (review Q3)', () => {
  assert.deepEqual(firstDifference('<ul><li>1</li><li>2</li><li>3</li></ul>', '<ul><li>2</li><li>3</li><li>4</li></ul>'),
    { path: 'ul > li:nth-of-type(1)', kind: 'missing', expected: '<li>', found: null })
  assert.deepEqual(firstDifference('<ul><li>1</li><li>2</li></ul>', '<ul><li>1</li><li>2</li><li>9</li></ul>'),
    { path: 'ul > li:nth-of-type(3)', kind: 'unexpected', expected: null, found: '<li>' })
})

test('firstDifference pairs replaced siblings within one gap, in order, as element (review Q4)', () => {
  assert.deepEqual(firstDifference('<div><p class="a">x</p><p class="b">y</p><hr></div>', '<div><span>x</span><em>y</em><hr></div>'),
    { path: 'div > p.a:nth-of-type(1)', kind: 'element', expected: '<p class="a">', found: '<span>' })
  // One replaced and one dropped: the pair is element, the leftover missing.
  assert.deepEqual(firstDifference('<div><hr><p class="b">y</p><h3>z</h3></div>', '<div><span>q</span><hr><h3>z</h3></div>'),
    { path: 'div > span', kind: 'unexpected', expected: null, found: '<span>' })
})
