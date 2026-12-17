// Proves the parity matrix generator (ID-3625): the committed matrix regenerates byte for byte,
// a lagging pin warns naming the implementation and both versions, and malformed inputs are refused.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { PACKAGE_DIR, lagOf, parityMatrix, readParity } from './salt_parity_matrix.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

/** A copy of the package's parity inputs, with package.json, to change freely. */
function scratchPackage(version) {
  const dir = mkdtempSync(path.join(tmpdir(), 'salt-parity-'))
  cpSync(path.join(PACKAGE_DIR, 'parity'), path.join(dir, 'parity'), { recursive: true })
  const pkg = JSON.parse(readFileSync(path.join(PACKAGE_DIR, 'package.json'), 'utf8'))
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ ...pkg, version: version ?? pkg.version }))
  return dir
}
const report = (dir, platform) => path.join(dir, 'parity', 'reports', `${platform}.json`)
const edit = (file, change) => { const d = JSON.parse(readFileSync(file, 'utf8')); change(d); writeFileSync(file, JSON.stringify(d)) }

test('the committed PARITY.md is what the committed reports generate, byte for byte', async () => {
  const { markdown } = parityMatrix(readParity())
  assert.equal(readFileSync(path.join(PACKAGE_DIR, 'PARITY.md'), 'utf8'), markdown)
  const { stdout } = await promisify(execFile)(process.execPath, [path.join(here, 'salt_parity_matrix.mjs'), '--check'], { encoding: 'utf8' })
  assert.match(stdout, /regenerates byte for byte/)
  // Generating twice gives the same bytes: nothing in it depends on the time or the order read.
  assert.equal(parityMatrix(readParity()).markdown, markdown)
})

test('a changed report makes --check fail until the matrix is regenerated', () => {
  const dir = scratchPackage()
  try {
    const before = parityMatrix(readParity(dir)).markdown
    edit(report(dir, 'wordpress'), (r) => { r.sections.find((s) => s.id === 'hero').status = 'fail' })
    const after = parityMatrix(readParity(dir)).markdown
    assert.notEqual(after, before)
    assert.match(after, /\| hero \| [^|]+ \| fail 12\/12 \|/)
    assert.match(after, /Not passing on every one of them: hero \(wordpress\)/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a lagging pin warns, naming the implementation and both versions, in the warning and in the matrix', () => {
  // This contract at 3.2.0: WordPress's 3.0.0 report is two minors behind, Next.js's one.
  const dir = scratchPackage('3.2.0')
  try {
    edit(report(dir, 'nextjs'), (r) => { r.contract.version = '3.1.0' })
    edit(report(dir, 'wordpress'), (r) => { r.contract.version = '3.0.0' })
    const { markdown, warnings } = parityMatrix(readParity(dir))
    assert.deepEqual(warnings, [
      'Salt for Next.js 0.17.0 (nextjs) is pinned to salt-contract 3.1.0, behind 3.2.0: one minor behind, which section 5 allows.',
      'Salt for WordPress 6.3.0 (wordpress) is pinned to salt-contract 3.0.0, behind 3.2.0: 2 minors behind, where section 5 allows one.',
    ])
    for (const w of warnings) assert.ok(markdown.includes(`- ⚠ ${w}`), w)
    assert.doesNotMatch(markdown, /Every report ran against/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('lagOf: no lag, a major, a patch, a candidate and a version ahead each read as they are', () => {
  const r = (version) => ({ platform: 'nextjs', implementation: { version: '1.0.0' }, contract: { version } })
  assert.equal(lagOf(r('3.1.0'), '3.1.0'), null)
  assert.match(lagOf(r('2.4.0'), '3.0.0'), /Salt for Next.js 1\.0\.0 \(nextjs\) is pinned to salt-contract 2\.4\.0, behind 3\.0\.0: a major behind/)
  assert.match(lagOf(r('3.1.0'), '3.1.1'), /a patch behind/)
  assert.match(lagOf(r('3.1.0-rc.1'), '3.1.0'), /a patch behind/)
  assert.match(lagOf(r('3.2.0'), '3.1.0'), /not behind this contract's 3\.1\.0/)
})

test('a report without its source, under the wrong name or for another package is refused', () => {
  const cases = [
    [(dir) => edit(path.join(dir, 'parity', 'sources.json'), (s) => { delete s.nextjs.commit }), /must give nextjs exactly repository, commit, path/],
    [(dir) => edit(report(dir, 'nextjs'), (r) => { r.platform = 'wordpress' }), /is wordpress's report; name it wordpress\.json/],
    [(dir) => edit(report(dir, 'nextjs'), (r) => { r.contract.package = '@lightlysaltedhq/design-foundations' }), /not @lightlysaltedhq\/salt-contract/],
    [(dir) => edit(report(dir, 'nextjs'), (r) => { r.format = 'salt-conformance/2' }), /not a salt-conformance\/1 report/],
    [(dir) => edit(path.join(dir, 'parity', 'sources.json'), (s) => { s.drupal = s.nextjs }), /names drupal, which has no report/],
  ]
  for (const [change, error] of cases) {
    const dir = scratchPackage()
    try {
      change(dir)
      assert.throws(() => readParity(dir), error)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

test('a client state met after hydration and a case for another platform show in the cell', () => {
  const dir = scratchPackage()
  try {
    edit(report(dir, 'nextjs'), (r) => {
      const footer = r.files.find((f) => f.id === 'site-footer')
      Object.assign(footer, { status: 'pass' })
      footer.fixtures = { total: 8, passed: 8, failed: 0, failures: [],
        afterHydration: [{ case: 'consent-panel-open', check: 'a' }, { case: 'theme-toggle-button', check: 'b' }],
        otherPlatforms: [{ case: 'consent-panel-maps', platforms: ['wordpress'] }] }
    })
    assert.match(parityMatrix(readParity(dir)).markdown,
      /\| site-footer \| pass 8\/8 \(2 after hydration; consent-panel-maps not run: wordpress only\) \| pass 9\/9 \|/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
