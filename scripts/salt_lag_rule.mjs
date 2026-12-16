#!/usr/bin/env node
// The lag rule's gate (ID-3632): RELEASE-POLICY.md section 5, checked by CI instead of the release
// owner's memory. Each implementation pins @lightlysaltedhq/salt-contract exactly, and:
//
// - a minor may lag by one, not two: on this contract's major, two minors behind fails;
// - a major is adopted by both implementations before the next is released: an implementation two
//   majors behind fails, so a tree at a new major (a release PR, or the tag the release workflow
//   stages) is refused while the previous major is unadopted. One major behind passes with a
//   warning that the next major is refused until it is adopted;
// - a pin that is not an exact version (a range, a tag, a branch) fails: a claim needs its version.
//   Two pins of an unpublished candidate (section 5) are exact too, and are read as its version:
//   a tarball npm packed from it (`file:…/lightlysaltedhq-salt-contract-<version>.tgz`, the
//   version npm names it by) and one commit of this repository
//   (`github:lightlysaltedhq/contracts#<40-hex sha>&path:/salt-contract`, the version its
//   package.json held at that commit).
//
// Every failure names the implementation, its version and both contract versions.
//
//   node scripts/salt_lag_rule.mjs          the versions the committed reports ran against
//                                           (salt-contract/parity/reports), no network
//   node scripts/salt_lag_rule.mjs --live   each implementation's pin on its main branch, read
//                                           from GitHub as parity/pins.json says; the committed
//                                           report is compared with it and warned on when stale.
//                                           A private repository needs SALT_LAG_TOKEN (or
//                                           GITHUB_TOKEN) with read access to it.
//
// Exit 0 when the rule holds, 1 when it is broken, 2 when an input cannot be read.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { PACKAGE_DIR, nameOf, parseVersion, readParity } from './salt_parity_matrix.mjs'
import { isMainModule } from '../salt-contract/emit/_contract.mjs'

const PACKAGE = '@lightlysaltedhq/salt-contract'
const EXACT = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/
const PACKED = /^file:(?:.*\/)?lightlysaltedhq-salt-contract-(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\.tgz$/
const COMMIT = /^github:lightlysaltedhq\/contracts#([0-9a-f]{40})&path:\/salt-contract$/

/**
 * The rule for one implementation pinned to `pinned` against this contract's `current` version:
 * { failure } when section 5 is broken, { warning } when it holds with a lag worth saying, or {}.
 */
export function judgeLag({ platform, implementation }, pinned, current) {
  const who = `${nameOf(platform)} ${implementation ?? '(no version)'} (${platform})`
  if (typeof pinned !== 'string' || !EXACT.test(pinned)) {
    return { failure: `${who} pins ${PACKAGE} as ${JSON.stringify(pinned ?? null)}, which is not an exact version: section 5 needs an exact pin` }
  }
  const a = parseVersion(pinned)
  const b = parseVersion(current)
  const head = `${who} is pinned to salt-contract ${pinned}, against this contract's ${current}`
  if (a.major > b.major || (a.major === b.major && a.minor > b.minor)) {
    return { warning: `${head}: ahead of it, on a version this contract has not released` }
  }
  if (b.major - a.major >= 2) {
    return { failure: `${head}: it has not adopted ${b.major - 1}.0.0, and section 5 refuses major ${b.major} while major ${b.major - 1} is unadopted` }
  }
  if (b.major - a.major === 1) {
    return { warning: `${head}: it has not adopted ${b.major}.0.0, and section 5 refuses ${b.major + 1}.0.0 until it does` }
  }
  const minors = b.minor - a.minor
  if (minors >= 2) return { failure: `${head}: ${minors} minors behind, where section 5 allows one` }
  if (minors === 1) return { warning: `${head}: one minor behind, which section 5 allows` }
  return {}
}

/** Where each implementation's pin lives: parity/pins.json, `{ <platform>: { repository, path } }`. */
export function readPins(dir = PACKAGE_DIR) {
  const pins = JSON.parse(readFileSync(path.join(dir, 'parity', 'pins.json'), 'utf8'))
  for (const [p, s] of Object.entries(pins)) {
    if (!s || typeof s.repository !== 'string' || typeof s.path !== 'string' || Object.keys(s).length !== 2) {
      throw new Error(`parity/pins.json must give ${p} exactly repository and path`)
    }
  }
  return pins
}

/** One package.json from a repository at `ref` (its main branch by default), through GitHub's contents API. */
async function fetchPackageJson({ repository, path: file }, { fetch = globalThis.fetch, token, ref = 'main' } = {}) {
  const headers = { accept: 'application/vnd.github.raw+json', 'user-agent': 'salt-lag-rule' }
  if (token) headers.authorization = `Bearer ${token}`
  const url = `https://api.github.com/repos/${repository}/contents/${file}?ref=${ref}`
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(30000) })
  if (res.status !== 200) {
    const at = ref === 'main' ? 'on main' : `at ${ref}`
    throw new Error(`${repository}/${file} ${at} could not be read (HTTP ${res.status})${token ? '' : '; a private repository needs SALT_LAG_TOKEN with read access'}`)
  }
  return JSON.parse(await res.text())
}

/**
 * The version a pin on main names. An exact version is itself; a candidate's packed tarball or
 * commit of this repository is read as the candidate's version (see the header); anything else is
 * returned unchanged, for judgeLag to refuse.
 */
export async function resolvePin(pinned, options = {}) {
  if (typeof pinned !== 'string') return pinned
  const packed = PACKED.exec(pinned)
  if (packed) return packed[1]
  const commit = COMMIT.exec(pinned)
  if (commit) {
    const pkg = await fetchPackageJson({ repository: 'lightlysaltedhq/contracts', path: 'salt-contract/package.json' }, { ...options, ref: commit[1] })
    return pkg.name === PACKAGE && typeof pkg.version === 'string' ? pkg.version : pinned
  }
  return pinned
}

/**
 * Check the rule for every implementation. Returns { failures, warnings }. Without `live`, each
 * report's contract version is the version checked; with it, each pin read from main, and a
 * committed report that ran against another version is warned on.
 */
export async function checkLag({ dir = PACKAGE_DIR, live = false, fetch, token } = {}) {
  const { contract, reports } = readParity(dir)
  const pins = live ? readPins(dir) : null
  const failures = []
  const warnings = []
  for (const r of reports) {
    const impl = { platform: r.platform, implementation: r.implementation?.version }
    let pinned = r.contract.version
    if (live) {
      const at = pins[r.platform]
      if (!at) throw new Error(`parity/pins.json names no pin for ${r.platform}`)
      const pkg = await fetchPackageJson(at, { fetch, token })
      pinned = pkg.dependencies?.[PACKAGE] ?? pkg.devDependencies?.[PACKAGE]
      if (pinned === undefined) {
        failures.push(`${nameOf(r.platform)} (${r.platform}) has no ${PACKAGE} in ${at.repository}/${at.path} on main`)
        continue
      }
      pinned = await resolvePin(pinned, { fetch, token })
      if (EXACT.test(pinned) && pinned !== r.contract.version) {
        warnings.push(`${nameOf(r.platform)} (${r.platform}) pins ${pinned} on main, and parity/reports/${r.platform}.json ran against ${r.contract.version}: copy its new conformance report and regenerate the matrix`)
      }
    }
    const { failure, warning } = judgeLag(impl, pinned, contract.version)
    if (failure) failures.push(failure)
    if (warning) warnings.push(warning)
  }
  for (const p of Object.keys(pins ?? {})) if (!reports.some((r) => r.platform === p)) throw new Error(`parity/pins.json names ${p}, which has no report`)
  return { failures, warnings }
}

if (isMainModule(import.meta.url)) {
  const args = process.argv.slice(2)
  if (args.some((a) => a !== '--live') || args.length > 1) {
    console.error('usage: salt_lag_rule.mjs [--live]')
    process.exit(2)
  }
  const actions = Boolean(process.env.GITHUB_ACTIONS)
  let result
  try {
    result = await checkLag({ live: args[0] === '--live', token: process.env.SALT_LAG_TOKEN || process.env.GITHUB_TOKEN })
  } catch (e) {
    console.error(actions ? `::error title=Salt contract lag rule::${e.message}` : `✗ ${e.message}`)
    process.exit(2)
  }
  for (const w of result.warnings) console.error(actions ? `::warning title=Salt contract lag::${w}` : `⚠ ${w}`)
  for (const f of result.failures) console.error(actions ? `::error title=Salt contract lag rule::${f}` : `✗ ${f}`)
  if (result.failures.length) process.exit(1)
  console.log(`PASS: both implementations are within RELEASE-POLICY.md section 5's lag rule${args[0] === '--live' ? ', by their pins on main' : ', by their committed reports'}.`)
}
