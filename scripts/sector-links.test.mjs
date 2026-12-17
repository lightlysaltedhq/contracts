import { test } from 'node:test'
import assert from 'node:assert/strict'
import { toAcfFieldGroups } from '../salt-contract/emit/acf.mjs'
import { payloadCollectionsSnapshot } from '../salt-contract/emit/payload.mjs'

function fields(projects, pages = true) {
  const options = {
    icons: [{ value: 'leaf', label: 'Leaf' }],
    sources: { services: { projects }, sectors: { projects, pages }, 'case-studies': {} },
  }
  const acf = toAcfFieldGroups(options).flatMap(g => g.fields)
  const payload = JSON.parse(payloadCollectionsSnapshot(options))
  return {
    key: name => acf.find(f => f.key === 'field_salt_collection_' + name),
    field: (source, name) => payload.find(c => c.custom.salt.collection === source).fields.find(f => f.name === name),
  }
}

test('both editors use the reciprocal field names and the existing ACF keys', () => {
  const { key, field } = fields(true)
  for (const source of ['sectors', 'services']) {
    const forward = key('case_studies_' + source)
    const reverse = key(source + '_case_studies')
    for (const [a, b] of [[forward, reverse], [reverse, forward]]) {
      assert.equal(a.type, 'relationship')
      assert.equal(a.bidirectional, 1)
      assert.deepEqual(a.bidirectional_target, [b.key])
    }
    assert.equal(field('case-studies', source).custom.salt.inverse, 'caseStudies')
    assert.equal(field(source, 'caseStudies').custom.salt.inverse, source)
    assert.equal(field('case-studies', source).hasMany, true)
    assert.equal(field(source, 'caseStudies').hasMany, true)
  }
  assert.equal(key('sectors_sections').type, 'flexible_content')
  assert.equal(field('sectors', 'sections').type, 'blocks')
})

test('public pages and multiple relationships can be disabled independently', () => {
  const { key, field } = fields(false)
  assert.equal(key('case_studies_sectors'), undefined)
  assert.equal(key('case_studies_services').bidirectional, undefined)
  assert.equal(field('services', 'caseStudies'), undefined)
  assert.equal(field('sectors', 'caseStudies'), undefined)
  assert.ok(field('case-studies', 'sectorRecord'))
  assert.ok(field('case-studies', 'sector'))
  const privateRecords = fields(true, false)
  assert.ok(privateRecords.key('sectors_case_studies'))
  assert.equal(privateRecords.key('sectors_sections'), undefined)
})

test('sector archive schema follows the visible page and preserves its query', async () => {
  const { archive } = (await import('../salt-contract/contract/markup/sector.json', { with: { type: 'json' } })).default
  const { route } = (await import('../salt-contract/fixtures/listing/sectors-page-two.json', { with: { type: 'json' } })).default
  const [empty, second, missing] = archive.examples
  assert.equal(archive.route, route.pagination.hrefs[1])
  assert.equal(empty.pageType, 'WebPage')
  assert.equal(empty.itemList, undefined)
  assert.equal(second.page, route.pagination.current)
  assert.equal(second.pageType, 'CollectionPage')
  assert.deepEqual(second.visible, route.cards.map(card => card.id))
  assert.equal(second.pageId, route.pagination.hrefs[second.page] + '?ref=work#webpage')
  assert.equal(second.itemList.mainEntityOfPage['@id'], second.pageId)
  assert.deepEqual(second.itemList.itemListElement, route.cards.map((card, index) => ({
    '@type': 'ListItem', position: index + 1, url: card.href,
  })))
  assert.equal(missing.page, route.pagination.total + 1)
  assert.equal(missing.status, 404)
})
