#!/usr/bin/env node
// The parity matrix (ID-3625): which sections, chrome, views and page conform on which platform,
// at which contract version, generated from each implementation's conformance report and never
// written by hand. The reports are copies of each implementation's committed conformance.json, in
// salt-contract/parity/reports/<platform>.json, and parity/sources.json names where each was
// copied from. The matrix is salt-contract/PARITY.md.
//
//   node scripts/salt_parity_matrix.mjs --write   regenerate PARITY.md from the reports
//   node scripts/salt_parity_matrix.mjs --check   fail unless PARITY.md is what they generate
//
// Either way, a report run against a contract version other than this package's is a lagging
// pin (RELEASE-POLICY.md section 5): it is warned on stderr, naming the implementation and both
// versions, and written into the matrix. It warns and does not fail; the lag rule's gate is its own.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isMainModule } from '../salt-contract/emit/_contract.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
export const PACKAGE_DIR = path.join(here, '..', 'salt-contract')
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'))

const NAMES = { nextjs: 'Salt for Next.js', wordpress: 'Salt for WordPress' }
export const nameOf = (platform) => NAMES[platform] ?? platform
const SOURCE_KEYS = ['repository', 'commit', 'path']

/** The parity directory's reports and sources, checked: one report per platform, each with its source. */
export function readParity(dir = PACKAGE_DIR) {
  const pkg = readJson(path.join(dir, 'package.json'))
  const parity = path.join(dir, 'parity')
  const sources = readJson(path.join(parity, 'sources.json'))
  const reports = readdirSync(path.join(parity, 'reports')).filter((f) => f.endsWith('.json')).sort().map((f) => {
    const report = readJson(path.join(parity, 'reports', f))
    const platform = f.slice(0, -'.json'.length)
    const at = `parity/reports/${f}`
    if (report.format !== 'salt-conformance/1') throw new Error(`${at} is not a salt-conformance/1 report`)
    if (report.contract?.package !== pkg.name) throw new Error(`${at} is a report against ${report.contract?.package}, not ${pkg.name}`)
    if (report.platform !== platform) throw new Error(`${at} is ${report.platform}'s report; name it ${report.platform}.json`)
    return report
  })
  if (reports.length === 0) throw new Error('parity/reports holds no report')
  const platforms = reports.map((r) => r.platform)
  for (const p of Object.keys(sources)) if (!platforms.includes(p)) throw new Error(`parity/sources.json names ${p}, which has no report`)
  for (const p of platforms) {
    const s = sources[p]
    if (!s || SOURCE_KEYS.some((k) => typeof s[k] !== 'string' || s[k] === '') || Object.keys(s).some((k) => !SOURCE_KEYS.includes(k))) {
      throw new Error(`parity/sources.json must give ${p} exactly ${SOURCE_KEYS.join(', ')}`)
    }
  }
  return { contract: { package: pkg.name, version: pkg.version }, reports, sources }
}

/** A version's numbers and any pre-release suffix; anything else throws. */
export const parseVersion = (v) => {
  const m = /^(\d+)\.(\d+)\.(\d+)(-.+)?$/.exec(v)
  if (!m) throw new Error(`${v} is not a version`)
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), pre: m[4] ?? '' }
}

/**
 * How far a report's contract version lags this contract's, as a sentence naming the
 * implementation and both versions, or null when they are the same. Section 5 lets a minor lag by
 * one; the sentence says so, and says when a lag is more than that.
 */
export function lagOf(report, current) {
  const ran = report.contract.version
  if (ran === current) return null
  const who = `${nameOf(report.platform)} ${report.implementation?.version ?? '(no version)'} (${report.platform})`
  const a = parseVersion(ran)
  const b = parseVersion(current)
  const older = a.major !== b.major ? a.major < b.major : a.minor !== b.minor ? a.minor < b.minor : a.patch !== b.patch ? a.patch < b.patch : a.pre !== '' && b.pre === ''
  if (!older) return `${who} ran against salt-contract ${ran}, which is not behind this contract's ${current}: its report names a version this contract has not released.`
  const head = `${who} is pinned to salt-contract ${ran}, behind ${current}`
  if (a.major < b.major) return `${head}: a major behind. Section 5 has every major adopted by both implementations before the next is released.`
  if (a.minor < b.minor) {
    const n = b.minor - a.minor
    return n === 1 ? `${head}: one minor behind, which section 5 allows.` : `${head}: ${n} minors behind, where section 5 allows one.`
  }
  return `${head}: a patch behind.`
}

const verdictOf = (r) => (r.partial ? 'Partial, not conforming' : r.ok ? 'Pass' : 'Fail')

function cellOf(entry) {
  if (!entry) return 'not run'
  if (entry.status === 'not shipped') return 'not shipped'
  const f = entry.fixtures
  const cases = f ? ` ${f.passed}/${f.total}` : ''
  const notes = []
  if (f?.afterHydration?.length) notes.push(`${f.afterHydration.length} after hydration`)
  if (f?.otherPlatforms?.length) notes.push(`${f.otherPlatforms.map((o) => o.case).join(', ')} not run: ${[...new Set(f.otherPlatforms.flatMap((o) => o.platforms))].join(', ')} only`)
  return `${entry.status}${cases}${notes.length ? ` (${notes.join('; ')})` : ''}`
}

/** The matrix as Markdown, and the lag warnings it carries. Deterministic: no dates, sorted inputs. */
export function parityMatrix({ contract, reports, sources }) {
  const warnings = reports.map((r) => lagOf(r, contract.version)).filter(Boolean)
  const head = reports.map((r) => `${nameOf(r.platform)} ${r.implementation?.version ?? ''}`.trim())
  const lines = [
    '# Salt parity matrix',
    '',
    `Generated by \`scripts/salt_parity_matrix.mjs\` from each implementation's conformance report in \`parity/reports/\`; do not edit it by hand. Regenerate it with \`node scripts/salt_parity_matrix.mjs --write\` after copying a new report in and recording its source in \`parity/sources.json\`. This contract is ${contract.package} ${contract.version}.`,
    '',
    '## The reports',
    '',
    '| Platform | Implementation | Contract it ran against | Verdict | Report |',
    '| --- | --- | --- | --- | --- |',
    ...reports.map((r) => {
      const s = sources[r.platform]
      return `| ${r.platform} | ${nameOf(r.platform)} ${r.implementation?.version ?? '(no version)'} | ${r.contract.version} | ${verdictOf(r)} | \`${s.repository}\` \`${s.commit.slice(0, 12)}\` \`${s.path}\` |`
    }),
    '',
    '## Lag',
    '',
    ...(warnings.length ? warnings.map((w) => `- ⚠ ${w}`) : [`- Every report ran against ${contract.version}.`]),
  ]
  const ids = (key) => [...new Set(reports.flatMap((r) => (r[key] ?? []).map((s) => s.id)))]
  const table = (title, key) => {
    lines.push('', `## ${title}`, '', `| ${title === 'Sections' ? 'Section' : 'File'} | ${head.join(' | ')} |`, `| --- | ${head.map(() => '---').join(' | ')} |`)
    for (const id of ids(key)) lines.push(`| ${id} | ${reports.map((r) => cellOf((r[key] ?? []).find((s) => s.id === id))).join(' | ')} |`)
  }
  table('Sections', 'sections')
  table('Chrome, views and page', 'files')
  // Parity: what both ship and both pass, and what only one ships.
  const all = [...ids('sections'), ...ids('files')]
  const entry = (r, id) => [...(r.sections ?? []), ...(r.files ?? [])].find((s) => s.id === id)
  const shipped = (r, id) => entry(r, id) && entry(r, id).status !== 'not shipped'
  const both = all.filter((id) => reports.every((r) => shipped(r, id)))
  const red = both.filter((id) => reports.some((r) => entry(r, id).status !== 'pass'))
  lines.push('', '## Parity', '')
  lines.push(red.length
    ? `- Shipped on every platform: ${both.length}. Not passing on every one of them: ${red.map((id) => `${id} (${reports.filter((r) => entry(r, id).status !== 'pass').map((r) => r.platform).join(', ')})`).join(', ')}.`
    : `- Shipped on every platform: ${both.length}, and each passes on every platform.`)
  for (const r of reports) {
    const missing = all.filter((id) => !shipped(r, id))
    lines.push(`- Not shipped by ${r.platform}: ${missing.length ? missing.join(', ') : 'none'}.`)
  }
  return { markdown: `${lines.join('\n')}\n`, warnings }
}

if (isMainModule(import.meta.url)) {
  const [mode, ...rest] = process.argv.slice(2)
  if (!['--check', '--write'].includes(mode) || rest.length) {
    console.error('usage: salt_parity_matrix.mjs --check | --write')
    process.exit(2)
  }
  const file = path.join(PACKAGE_DIR, 'PARITY.md')
  const parity = readParity()
  const { markdown, warnings } = parityMatrix(parity)
  for (const w of warnings) console.error(process.env.GITHUB_ACTIONS ? `::warning title=Salt contract lag::${w}` : `⚠ ${w}`)
  if (mode === '--write') {
    writeFileSync(file, markdown)
    console.log(`Wrote salt-contract/PARITY.md from ${parity.reports.length} report(s).`)
  } else {
    let committed = null
    try { committed = readFileSync(file, 'utf8') } catch { /* reported below */ }
    if (committed !== markdown) {
      console.error('✗ salt-contract/PARITY.md is not what parity/reports generate: run node scripts/salt_parity_matrix.mjs --write and commit it')
      process.exit(1)
    }
    console.log('PASS: salt-contract/PARITY.md regenerates byte for byte from parity/reports.')
  }
}
