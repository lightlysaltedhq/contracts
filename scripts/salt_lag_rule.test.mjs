// Proves the lag rule's gate (ID-3632, RELEASE-POLICY.md section 5) on fixture reports and pins:
// an implementation two minors behind fails by name, a tree at a new major is refused while the
// previous major is unadopted, and a pin that is not exact fails.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { PACKAGE_DIR } from './salt_parity_matrix.mjs'
import { checkLag, judgeLag, resolvePin } from './salt_lag_rule.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

/** A copy of the parity inputs with this contract at `contract` and each report at its version. */
function fixture(contract, reported) {
  const dir = mkdtempSync(path.join(tmpdir(), 'salt-lag-'))
  cpSync(path.join(PACKAGE_DIR, 'parity'), path.join(dir, 'parity'), { recursive: true })
  const pkg = JSON.parse(readFileSync(path.join(PACKAGE_DIR, 'package.json'), 'utf8'))
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ ...pkg, version: contract }))
  for (const [platform, version] of Object.entries(reported)) {
    const file = path.join(dir, 'parity', 'reports', `${platform}.json`)
    const r = JSON.parse(readFileSync(file, 'utf8'))
    r.contract.version = version
    writeFileSync(file, JSON.stringify(r))
  }
  return dir
}

async function withFixture(contract, reported, fn) {
  const dir = fixture(contract, reported)
  try { return await fn(dir) } finally { rmSync(dir, { recursive: true, force: true }) }
}

const NEXT = 'Salt for Next.js 0.18.0 (nextjs)'
const WP = 'Salt for WordPress 6.4.0 (wordpress)'

// How far behind each committed report is moves with every report copied in, so only the verdict
// is asserted here; the fixture tests below pin the versions they reason about.
test('the committed reports are within the rule', async () => {
  const { failures } = await checkLag()
  assert.deepEqual(failures, [])
  const { stdout } = await promisify(execFile)(process.execPath, [path.join(here, 'salt_lag_rule.mjs')], { encoding: 'utf8' })
  assert.match(stdout, /^PASS/)
})

test('an implementation two minors behind fails, by name, and the other one minor behind does not', () =>
  withFixture('3.2.0', { nextjs: '3.1.0', wordpress: '3.0.0' }, async (dir) => {
    const { failures, warnings } = await checkLag({ dir })
    assert.deepEqual(failures, [`${WP} is pinned to salt-contract 3.0.0, against this contract's 3.2.0: 2 minors behind, where section 5 allows one`])
    assert.deepEqual(warnings, [`${NEXT} is pinned to salt-contract 3.1.0, against this contract's 3.2.0: one minor behind, which section 5 allows`])
  }))

test('a new major is refused while the previous major is unadopted, and allowed once it is', async () => {
  // Staging 4.0.0 with Salt for WordPress still on 2.x: refused, naming it and the unadopted 3.0.0.
  await withFixture('4.0.0', { nextjs: '3.1.0', wordpress: '2.0.0' }, async (dir) => {
    const { failures, warnings } = await checkLag({ dir })
    assert.deepEqual(failures, [`${WP} is pinned to salt-contract 2.0.0, against this contract's 4.0.0: it has not adopted 3.0.0, and section 5 refuses major 4 while major 3 is unadopted`])
    assert.deepEqual(warnings, [`${NEXT} is pinned to salt-contract 3.1.0, against this contract's 4.0.0: it has not adopted 4.0.0, and section 5 refuses 5.0.0 until it does`])
  })
  // Both on 3.x: 4.0.0 may be staged.
  await withFixture('4.0.0', { nextjs: '3.1.0', wordpress: '3.0.0' }, async (dir) => {
    assert.deepEqual((await checkLag({ dir })).failures, [])
  })
})

test('judgeLag: a range or a tag is not an exact pin; a candidate counts by its numbers; ahead warns', () => {
  const impl = { platform: 'nextjs', implementation: '1.0.0' }
  for (const pin of ['^3.1.0', '~3.1.0', 'latest', '3.1', undefined]) assert.match(judgeLag(impl, pin, '3.1.0').failure, /not an exact version/)
  assert.deepEqual(judgeLag(impl, '3.1.0', '3.1.0'), {})
  assert.deepEqual(judgeLag(impl, '3.1.0', '3.1.4'), {})
  assert.deepEqual(judgeLag(impl, '3.2.0-rc.1', '3.2.0'), {})
  assert.match(judgeLag(impl, '3.0.0-rc.2', '3.2.0').failure, /2 minors behind/)
  assert.match(judgeLag(impl, '3.3.0', '3.2.0').warning, /ahead of it/)
})

test('--live reads each pin from main, warns on a stale committed report, and fails on a lagging pin', async () => {
  const packages = {
    'lightlysaltedhq/salt-nextjs/packages/core/package.json': { dependencies: { '@lightlysaltedhq/salt-contract': '3.1.0' } },
    'lightlysaltedhq/salt-wordpress/package.json': { devDependencies: { '@lightlysaltedhq/salt-contract': '3.0.0' } },
  }
  const seen = []
  const fetch = async (url, { headers }) => {
    seen.push(headers.authorization ?? null)
    const m = /repos\/([^/]+\/[^/]+)\/contents\/(.+)\?ref=main$/.exec(url)
    const body = packages[`${m[1]}/${m[2]}`]
    return { status: body ? 200 : 404, text: async () => JSON.stringify(body) }
  }
  await withFixture('3.2.0', { nextjs: '3.0.0', wordpress: '3.0.0' }, async (dir) => {
    const { failures, warnings } = await checkLag({ dir, live: true, fetch, token: 't' })
    assert.deepEqual(seen, ['Bearer t', 'Bearer t'])
    assert.deepEqual(failures, [`${WP} is pinned to salt-contract 3.0.0, against this contract's 3.2.0: 2 minors behind, where section 5 allows one`])
    assert.ok(warnings.includes('Salt for Next.js (nextjs) pins 3.1.0 on main, and parity/reports/nextjs.json ran against 3.0.0: copy its new conformance report and regenerate the matrix'), warnings.join('\n'))
  })
  // A pin that cannot be read fails closed, never as a pass.
  packages['lightlysaltedhq/salt-nextjs/packages/core/package.json'] = undefined
  await withFixture('3.1.0', {}, async (dir) => {
    await assert.rejects(checkLag({ dir, live: true, fetch }), /salt-nextjs\/packages\/core\/package\.json on main could not be read \(HTTP 404\); a private repository needs SALT_LAG_TOKEN/)
  })
  // A range on main fails.
  packages['lightlysaltedhq/salt-nextjs/packages/core/package.json'] = { dependencies: { '@lightlysaltedhq/salt-contract': '^3.1.0' } }
  await withFixture('3.1.0', {}, async (dir) => {
    assert.match((await checkLag({ dir, live: true, fetch })).failures[0], /^Salt for Next\.js 0\.18\.0 \(nextjs\) pins @lightlysaltedhq\/salt-contract as "\^3\.1\.0", which is not an exact version/)
  })
})

test('--live reads a candidate pin as its version: a packed tarball, or one commit of this repository', async () => {
  const sha = 'a'.repeat(40)
  const urls = []
  const fetch = async (url) => {
    urls.push(url)
    if (url.includes('salt-nextjs')) return { status: 200, text: async () => JSON.stringify({ dependencies: { '@lightlysaltedhq/salt-contract': `github:lightlysaltedhq/contracts#${sha}&path:/salt-contract` } }) }
    if (url.includes('salt-wordpress')) return { status: 200, text: async () => JSON.stringify({ devDependencies: { '@lightlysaltedhq/salt-contract': 'file:vendor-contract/lightlysaltedhq-salt-contract-3.2.0-rc.2.tgz' } }) }
    if (url.endsWith(`contracts/contents/salt-contract/package.json?ref=${sha}`)) return { status: 200, text: async () => JSON.stringify({ name: '@lightlysaltedhq/salt-contract', version: '3.2.0-rc.2' }) }
    return { status: 404, text: async () => '' }
  }
  await withFixture('3.2.0', { nextjs: '3.2.0-rc.2', wordpress: '3.2.0-rc.2' }, async (dir) => {
    assert.deepEqual(await checkLag({ dir, live: true, fetch, token: 't' }), { failures: [], warnings: [] })
  })
  assert.ok(urls.some((u) => u.endsWith(`?ref=${sha}`)), urls.join('\n'))
  // A candidate two minors behind still fails, read through its pin.
  await withFixture('3.4.0', { nextjs: '3.2.0-rc.2', wordpress: '3.2.0-rc.2' }, async (dir) => {
    assert.equal((await checkLag({ dir, live: true, fetch, token: 't' })).failures.length, 2)
  })
})

test('resolvePin: only a candidate tarball or a full commit of this repository is read; the rest stays unexact', async () => {
  const fetch = async () => { throw new Error('no fetch expected') }
  assert.equal(await resolvePin('3.1.0', { fetch }), '3.1.0')
  assert.equal(await resolvePin('file:vendor-contract/lightlysaltedhq-salt-contract-3.2.0-rc.2.tgz', { fetch }), '3.2.0-rc.2')
  for (const pin of [
    'file:vendor-contract/other-package-3.2.0.tgz',
    'file:../contracts/salt-contract',
    'github:lightlysaltedhq/contracts#main&path:/salt-contract',
    'github:lightlysaltedhq/contracts#abc1234&path:/salt-contract',
    `github:someone/contracts#${'a'.repeat(40)}&path:/salt-contract`,
  ]) {
    const got = await resolvePin(pin, { fetch })
    assert.equal(got, pin)
    assert.match(judgeLag({ platform: 'nextjs', implementation: '1.0.0' }, got, '3.2.0').failure, /not an exact version/)
  }
  // A commit whose package.json is not this package's stays unexact.
  const other = async () => ({ status: 200, text: async () => JSON.stringify({ name: 'something-else', version: '3.2.0' }) })
  const pin = `github:lightlysaltedhq/contracts#${'b'.repeat(40)}&path:/salt-contract`
  assert.equal(await resolvePin(pin, { fetch: other }), pin)
})
