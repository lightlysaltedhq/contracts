#!/usr/bin/env node
// Checks salt-contract/contract/organisation-types.json against the schema.org vocabulary it names,
// and can regenerate it. Run as:
//
//   node scripts/salt_organisation_types.mjs [vocabulary.jsonld] [--contract <file>] [--write [--release <n>]]
//
// With no vocabulary path it downloads the file the contract's `source.url` names. Either way the
// file's sha256 must equal `source.sha256`, so the check always reads the release the contract cites.
// The vocabulary is not committed: it is 1.5 MB of someone else's data (CC BY-SA 3.0), pinned
// instead by its tagged release URL and its hash.
//
// The check: the choices are `organization` (Organization), `local_business` (LocalBusiness) and
// every class schema.org makes a subclass of LocalBusiness, at any depth, that is not pending, in
// the attic or superseded; each has the value, parent and place in the order the rules below give.
// Labels are the contract's own, so the check does not compare them. A Salt addition (a choice
// schema.org has no type for) is reported as one: its type must be an offered choice, it sits under
// that choice, and its value must not be a schema.org type's.
//
// --write rewrites the choices from the vocabulary, keeping each existing value's label and giving a
// new one a label made from its type name, which then needs a British English reading. When the
// vocabulary's hash differs from the contract's, --write needs --release <n>, the schema.org release
// the file is, and records that release, its URL and the new hash.
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v }
const contractPath = path.resolve(flag('--contract') ?? path.join(here, '..', 'salt-contract', 'contract', 'organisation-types.json'))
const release = flag('--release')
const write = args.includes('--write')
const vocabularyPath = args.find((a) => !a.startsWith('--'))
const releaseUrl = (r) => `https://raw.githubusercontent.com/schemaorg/schemaorg/v${r}/data/releases/${r}/schemaorg-current-https.jsonld`

const contract = JSON.parse(readFileSync(contractPath, 'utf8'))
const url = write && release ? releaseUrl(release) : contract.source.url
const bytes = vocabularyPath ? readFileSync(vocabularyPath) : Buffer.from(await (await fetch(url)).arrayBuffer())
const sha256 = createHash('sha256').update(bytes).digest('hex')
if (sha256 !== contract.source.sha256 && !(write && release)) {
  console.log(`✗ the vocabulary's sha256 is ${sha256}; the contract cites schema.org ${contract.source.release}, ${contract.source.sha256}` +
    (write ? '. To move to another release, pass --release <n> with --write.' : ''))
  process.exit(1)
}

// ── What schema.org says ──────────────────────────────────────────────────────────────────────
const graph = JSON.parse(bytes.toString('utf8'))['@graph'] ?? []
const list = (x) => x == null ? [] : Array.isArray(x) ? x : [x]
const name = (id) => String(id).replace(/^schema:/, '')
const classes = new Map(graph.filter((n) => list(n['@type']).includes('rdfs:Class')).map((n) => [name(n['@id']), n]))
const superclasses = (t) => list(classes.get(t)?.['rdfs:subClassOf']).map((p) => name(p['@id']))
// Pending types may change or go, and removing a choice is MAJOR; attic and superseded types are
// ones schema.org has withdrawn. A type is offered once it is in core or a hosted extension.
const offered = (t) => {
  const n = classes.get(t)
  const parts = list(n['schema:isPartOf']).map((p) => p['@id'])
  return !parts.some((p) => /\/\/(pending|attic)\.schema\.org/.test(p)) && list(n['schema:supersededBy']).length === 0
}
const below = new Set()
const queue = ['LocalBusiness']
while (queue.length) {
  const t = queue.shift()
  for (const [c] of classes) if (superclasses(c).includes(t) && !below.has(c)) { below.add(c); queue.push(c) }
}
const included = new Set(['LocalBusiness', ...[...below].filter(offered)])
// A type's parent, for grouping, is the deepest of its superclasses among the choices, the type
// name breaking a tie: Dentist sits under MedicalBusiness rather than LocalBusiness, SkiResort
// under Resort rather than SportsActivityLocation.
const depth = new Map([['LocalBusiness', 0]])
const parentOf = new Map()
const depthOf = (t) => {
  if (depth.has(t)) return depth.get(t)
  const candidates = superclasses(t).filter((p) => included.has(p) && p !== t)
  if (!candidates.length) throw new Error(`${t} is below LocalBusiness only through types the contract does not offer`)
  const ranked = candidates.map((p) => [p, depthOf(p)]).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  parentOf.set(t, ranked[0][0])
  depth.set(t, ranked[0][1] + 1)
  return depth.get(t)
}
for (const t of included) depthOf(t)

// A value is the type name in snake case, as organization and local_business already are.
const words = (t) => t.split(/(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/)
const valueOf = (t) => words(t).map((w) => w.toLowerCase()).join('_')
// The order: Organization, LocalBusiness, then each type followed by the types grouped under it,
// alphabetically at each level. The order carries no meaning a platform must keep.
// A Salt addition (`addition: true`) is a choice schema.org has no type for, such as an architectural
// practice: it names the nearest offered type as its `type`, sits under that type's choice, after
// the schema.org types grouped there, and is ordered among its fellow additions by value. The
// vocabulary cannot generate one, so --write keeps those the file already has.
const additions = (contract.types ?? []).filter((c) => c?.addition === true)
const children = (t) => [...included].filter((c) => parentOf.get(c) === t).sort()
const expected = [{ value: 'organization', type: 'Organization', parent: null }]
const visit = (t) => {
  expected.push({ value: valueOf(t), type: t, parent: t === 'LocalBusiness' ? 'organization' : valueOf(parentOf.get(t)) })
  for (const c of children(t)) visit(c)
  for (const a of additions.filter((x) => x.type === t).sort((x, y) => x.value.localeCompare(y.value))) {
    expected.push({ ...a, parent: valueOf(t) })
  }
}
visit('LocalBusiness')

// ── Write or compare ──────────────────────────────────────────────────────────────────────────
if (write) {
  const lost = additions.filter((a) => !included.has(a.type))
  if (lost.length) {
    console.log(`✗ the Salt addition(s) ${lost.map((a) => `${a.value} (${a.type})`).join(', ')} name a type schema.org ${release ?? contract.source.release} does not offer below LocalBusiness; give each another nearest type before writing`)
    process.exit(1)
  }
  const labels = new Map((contract.types ?? []).map((c) => [c.value, c.label]))
  const fresh = expected.filter((e) => !labels.has(e.value))
  contract.types = expected.map((e) => e.addition ? e : ({
    value: e.value, type: e.type,
    label: labels.get(e.value) ?? words(e.type).map((w, i) => i === 0 || /^[A-Z]{2,}$/.test(w) ? w : w.toLowerCase()).join(' '),
    parent: e.parent,
  }))
  if (release) contract.source = { ...contract.source, release, url, sha256 }
  writeFileSync(contractPath, JSON.stringify(contract, null, 2) + '\n')
  console.log(`Wrote ${contract.types.length} choices (${included.size - 1} below LocalBusiness) to ${path.relative(process.cwd(), contractPath)}.`)
  if (fresh.length) console.log(`New labels to read in British English: ${fresh.map((e) => e.value).join(', ')}`)
  process.exit(0)
}

const fails = []
const got = (contract.types ?? []).filter((c) => c?.addition !== true)
const gotByType = new Map(got.map((c) => [c.type, c]))
const vocabulary = expected.filter((e) => !e.addition)
const wantTypes = new Set(vocabulary.map((e) => e.type))
for (const e of vocabulary) {
  const c = gotByType.get(e.type)
  if (!c) { fails.push(`${e.type} is a subtype of LocalBusiness in schema.org ${contract.source.release} but not a choice`); continue }
  if (c.value !== e.value) fails.push(`${e.type} has the value ${c.value}; the rule gives ${e.value}`)
  if (c.parent !== e.parent) fails.push(`${e.type} sits under ${c.parent}; schema.org ${contract.source.release} gives ${e.parent}`)
}
for (const c of got) if (!wantTypes.has(c.type)) fails.push(`${c.type} is a choice but not an offered subtype of LocalBusiness in schema.org ${contract.source.release}`)
const schemaValues = new Set([...classes.keys()].map(valueOf))
for (const a of additions) {
  if (!included.has(a.type)) fails.push(`the Salt addition ${a.value} names ${a.type}, which is not LocalBusiness or an offered subtype of it in schema.org ${contract.source.release}`)
  else if (a.parent !== valueOf(a.type)) fails.push(`the Salt addition ${a.value} sits under ${a.parent}; its type ${a.type} gives ${valueOf(a.type)}`)
  if (schemaValues.has(a.value)) fails.push(`the Salt addition ${a.value} takes the value of a schema.org type; that type should be offered as itself`)
}
if (!fails.length && (contract.types ?? []).map((c) => c.value).join() !== expected.map((e) => e.value).join()) fails.push('the choices are not in the order the rule gives; run with --write to reorder them')

if (fails.length) {
  for (const f of fails) console.log(`✗ ${f}`)
  process.exit(1)
}
const added = additions.map((a) => `${a.value} (as ${a.type}${a.additionalType ? `, ${a.additionalType}` : ''})`)
console.log(`PASS: contract/organisation-types.json offers Organization, LocalBusiness and its ${included.size - 1} offered subtypes in schema.org ${contract.source.release}, each with the value, parent and order the rules give` +
  (added.length ? `; and ${added.length} Salt addition(s), not schema.org types: ${added.join(', ')}.` : '.'))
