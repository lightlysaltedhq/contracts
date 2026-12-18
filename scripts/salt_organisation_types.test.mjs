// Proves salt_organisation_types.mjs fails when the contract and the vocabulary disagree, on a small
// made-up vocabulary, so the check runs offline. The real vocabulary is checked by
// `npm run salt-organisation-types`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'salt_organisation_types.mjs')
const cls = (id, parents, extra = {}) => ({ '@id': `schema:${id}`, '@type': 'rdfs:Class', 'rdfs:subClassOf': parents.map((p) => ({ '@id': `schema:${p}` })), ...extra })
const VOCABULARY = JSON.stringify({ '@graph': [
  cls('Organization', ['Thing']),
  cls('LocalBusiness', ['Organization', 'Place']),
  cls('Store', ['LocalBusiness']),
  cls('BookStore', ['Store']),
  cls('MedicalBusiness', ['LocalBusiness'], { 'schema:isPartOf': { '@id': 'https://health-lifesci.schema.org' } }),
  cls('Dentist', ['LocalBusiness', 'MedicalBusiness', 'MedicalOrganization']),
  cls('PopUpShop', ['Store'], { 'schema:isPartOf': { '@id': 'https://pending.schema.org' } }),
  cls('OldShop', ['Store'], { 'schema:supersededBy': { '@id': 'schema:Store' } }),
  { '@id': 'schema:name', '@type': 'rdf:Property' },
] })
const SHA = createHash('sha256').update(VOCABULARY).digest('hex')
const choice = (value, type, label, parent) => ({ value, type, label, parent })
const GOOD = [
  choice('organization', 'Organization', 'Organisation', null),
  choice('local_business', 'LocalBusiness', 'Local business', 'organization'),
  choice('medical_business', 'MedicalBusiness', 'Medical practice', 'local_business'),
  choice('dentist', 'Dentist', 'Dentist', 'medical_business'),
  choice('store', 'Store', 'Shop', 'local_business'),
  choice('book_store', 'BookStore', 'Bookshop', 'store'),
  { ...choice('zine_shop', 'Store', 'Zine shop', 'store'), addition: true, additionalType: 'http://www.wikidata.org/entity/Q1' },
]

function run(types, { sha = SHA, write = false, release } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'salt-org-types-'))
  try {
    writeFileSync(path.join(dir, 'vocabulary.jsonld'), VOCABULARY)
    const contract = path.join(dir, 'organisation-types.json')
    writeFileSync(contract, JSON.stringify({ source: { vocabulary: 'schema.org', release: '1.0', url: 'https://example.org', sha256: sha }, types }))
    const argv = [script, path.join(dir, 'vocabulary.jsonld'), '--contract', contract, ...(write ? ['--write'] : [])]
    if (release) {
      const mock = path.join(dir, 'fetch.mjs')
      writeFileSync(mock, `globalThis.fetch = async url => { console.log(url); return new Response(${JSON.stringify(VOCABULARY)}) }`)
      argv.splice(1, 1, '--release', release)
      argv.unshift('--import', mock)
    }
    let code = 0, out
    try { out = execFileSync(process.execPath, argv, { encoding: 'utf8' }) } catch (e) { code = e.status; out = `${e.stdout}${e.stderr}` }
    return { code, out, written: JSON.parse(readFileSync(contract, 'utf8')).types }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('writing a new release downloads that release rather than the previous vocabulary', () => {
  const r = run(GOOD, { write: true, release: '2.0' })
  assert.equal(r.code, 0, r.out)
  assert.ok(r.out.includes('https://raw.githubusercontent.com/schemaorg/schemaorg/v2.0/data/releases/2.0/schemaorg-current-https.jsonld'))
})

test('the choices the vocabulary gives pass, leaving out pending and superseded types', () => {
  const r = run(GOOD)
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /its 4 offered subtypes in schema\.org 1\.0/)
  assert.match(r.out, /1 Salt addition\(s\), not schema\.org types: zine_shop \(as Store, http:\/\/www\.wikidata\.org\/entity\/Q1\)/)
})

test('a Salt addition under a type that is not offered, under the wrong parent, or taking a type\'s value fails', () => {
  const r = run(GOOD.map((c) => c.value !== 'zine_shop' ? c : { ...c, value: 'book_store_two', type: 'PopUpShop' })
    .concat({ ...choice('dentist', 'MedicalBusiness', 'Dentist two', 'medical_business'), addition: true },
      { ...choice('corner_shop', 'Store', 'Corner shop', 'local_business'), addition: true }))
  assert.equal(r.code, 1)
  assert.match(r.out, /the Salt addition book_store_two names PopUpShop, which is not LocalBusiness or an offered subtype/)
  assert.match(r.out, /the Salt addition dentist takes the value of a schema\.org type/)
  assert.match(r.out, /the Salt addition corner_shop sits under local_business; its type Store gives store/)
})

test('a missing subtype, an extra one and a wrong parent each fail', () => {
  const r = run([...GOOD.filter((c) => c.value !== 'book_store'), choice('pop_up_shop', 'PopUpShop', 'Pop-up', 'store')]
    .map((c) => c.value === 'dentist' ? { ...c, parent: 'local_business' } : c))
  assert.equal(r.code, 1)
  assert.match(r.out, /BookStore is a subtype of LocalBusiness in schema\.org 1\.0 but not a choice/)
  assert.match(r.out, /PopUpShop is a choice but not an offered subtype/)
  assert.match(r.out, /Dentist sits under local_business; schema\.org 1\.0 gives medical_business/)
})

test('a vocabulary other than the one the contract cites fails', () => {
  const r = run(GOOD, { sha: 'f'.repeat(64) })
  assert.equal(r.code, 1)
  assert.match(r.out, /the vocabulary's sha256 is [0-9a-f]{64}; the contract cites schema\.org 1\.0/)
})

test('--write regenerates the choices in order, keeping existing labels', () => {
  const r = run([...GOOD].reverse().filter((c) => c.value !== 'dentist'), { write: true })
  assert.equal(r.code, 0, r.out)
  assert.deepEqual(r.written.map((c) => c.value), GOOD.map((c) => c.value))
  assert.equal(r.written.find((c) => c.value === 'book_store').label, 'Bookshop')
  assert.deepEqual(r.written.at(-1), GOOD.at(-1))
  assert.match(r.out, /New labels to read in British English: dentist/)
})
