// Proves salt-contract/emit/payload.mjs: byte-stable output, a drift check that fails on a renamed
// field, conditions (filled included) that behave as the schema says, and a Payload mapping for
// every field type the schema allows.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import Ajv2020 from 'ajv/dist/2020.js'

import { hasVisibleText, loadContract } from '../salt-contract/emit/_contract.mjs'
import { acfSnapshot } from '../salt-contract/emit/acf.mjs'
import { checkPayloadCollectionsSnapshot, checkPayloadSnapshot, isFilled, payloadCollectionsSnapshot, payloadSnapshot, PLATFORM_ADDITIONS, toPayloadBlocks,
  toPayloadCollections, VOCABULARIES } from '../salt-contract/emit/payload.mjs'

const emitter = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'salt-contract', 'emit', 'payload.mjs')
const icons = [{ value: 'star', label: 'Star' }, { value: 'check', label: 'Check' }]
const editor = (allowed) => ({ allowed })
const blocks = (options = {}) => toPayloadBlocks({ icons, richTextEditor: editor, ...options })
const block = (list, slug) => list.find((b) => b.slug === slug)
const field = (fields, dotted) => dotted.split('.').reduce((fs, name, i, all) => {
  const f = fs.find((x) => x.name === name)
  assert.ok(f, `no field ${dotted}`)
  return i === all.length - 1 ? f : f.fields
}, fields)
const shows = (f, siblings) => (f.admin?.condition ? f.admin.condition({}, siblings, {}) : true)

// A contract of one section, for field types and options the real contract does not use yet.
const probe = (fields) => ({
  version: '0.0.0',
  sections: [{ id: 'probe', label: 'Probe' }],
  settings: [],
  fields: { probe: { section: 'probe', fields } },
})

test('the same contract gives byte-identical output, in this process and a fresh one', () => {
  const a = payloadSnapshot({ icons })
  assert.equal(payloadSnapshot({ icons }), a)
  const dir = mkdtempSync(path.join(tmpdir(), 'emit-payload-'))
  try {
    writeFileSync(path.join(dir, 'options.json'), JSON.stringify({ icons }))
    for (const name of ['one.json', 'two.json']) {
      execFileSync(process.execPath, [emitter, '--write', path.join(dir, name), '--options', path.join(dir, 'options.json')])
    }
    const one = readFileSync(path.join(dir, 'one.json'), 'utf8')
    assert.equal(readFileSync(path.join(dir, 'two.json'), 'utf8'), one)
    assert.equal(one, a)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('the drift check passes an unchanged snapshot and fails a renamed field, naming both names', () => {
  const contract = loadContract()
  const snapshot = payloadSnapshot({ icons, contract })
  assert.deepEqual(checkPayloadSnapshot(snapshot, { icons, contract }), { ok: true, problems: [] })

  const renamed = structuredClone(contract)
  renamed.fields.hero.fields.find((f) => f.name === 'heading').name = 'title'
  const { ok, problems } = checkPayloadSnapshot(snapshot, { icons, contract: renamed })
  assert.equal(ok, false)
  assert.ok(problems.includes('blocks[hero].fields[heading] is in the snapshot and no longer generated'), problems.join('\n'))
  assert.ok(problems.includes('blocks[hero].fields[title] is generated and not in the snapshot'), problems.join('\n'))

  const changed = structuredClone(contract)
  changed.fields.hero.fields.find((f) => f.name === 'buttons').max = 3
  assert.deepEqual(checkPayloadSnapshot(snapshot, { icons, contract: changed }).problems, ['blocks[hero].fields[buttons].maxRows was 2, is now 3'])
})

// A snapshot of the emitter's blocks after `decorate` has changed them, as a consumer's would be.
const decorated = (decorate) => {
  const list = JSON.parse(payloadSnapshot({ icons }))
  decorate((slug, dotted) => field(block(list, slug).fields, dotted), list)
  return JSON.stringify(list, null, 2) + '\n'
}

test('SC-023: a consumer may add the listed keys to a field, at any depth, and the check still passes', () => {
  assert.deepEqual(PLATFORM_ADDITIONS, ['admin.components', 'admin.initCollapsed', 'admin.layout', 'hooks'])
  const snapshot = decorated((at) => {
    // Beside a description the contract gives, on a nested field with no admin of its own, and on a setting.
    Object.assign(at('hero', 'buttons').admin, { components: { RowLabel: { path: 'site/admin', exportName: 'RowLabel' } }, initCollapsed: true })
    at('hero', 'image').admin.components = { afterInput: [{ path: 'site/admin', exportName: 'SizeNotice' }] }
    // A radio's layout goes on a radio: the link's type is one.
    assert.equal(at('hero', 'buttons.link.type').type, 'radio')
    at('hero', 'buttons.link.type').admin = { layout: 'horizontal' }
    at('hero', 'settings.anchorId').hooks = { beforeValidate: [null] }
  })
  assert.notEqual(snapshot, payloadSnapshot({ icons }))
  assert.deepEqual(checkPayloadSnapshot(snapshot, { icons }), { ok: true, problems: [] })
})

test('SC-023: a key outside the list fails, beside a listed one or alone', () => {
  const problemsOf = (decorate) => checkPayloadSnapshot(decorated(decorate), { icons }).problems
  assert.deepEqual(problemsOf((at) => { Object.assign(at('hero', 'buttons').admin, { initCollapsed: true, readOnly: true }) }),
    ['blocks[hero].fields[buttons].admin.readOnly is in the snapshot and no longer generated'])
  assert.deepEqual(problemsOf((at) => { at('hero', 'heading').access = {} }),
    ['blocks[hero].fields[heading].access is in the snapshot and no longer generated'])
  // The keys are a field's: on the block, an option or the custom.salt record they compare.
  assert.deepEqual(problemsOf((at, list) => { block(list, 'hero').hooks = {} }), ['blocks[hero].hooks is in the snapshot and no longer generated'])
  assert.deepEqual(problemsOf((at) => { at('hero', 'variant').options[0].hooks = {} }),
    ['blocks[hero].fields[variant].options[full-bleed].hooks is in the snapshot and no longer generated'])
  assert.deepEqual(problemsOf((at) => { at('hero', 'settings.anchorId').custom.salt.hooks = {} }),
    ['blocks[hero].fields[settings].fields[anchorId].custom.salt.hooks is in the snapshot and no longer generated'])
})

test('SC-023: a field whose only admin content is a condition takes the listed keys too', () => {
  // The condition is a function, so the generated snapshot holds an empty admin for such a field.
  const cards = field(block(JSON.parse(payloadSnapshot({ icons })), 'carousel').fields, 'cards')
  assert.deepEqual(cards.admin, {})
  const snapshot = decorated((at) => {
    at('carousel', 'cards').admin = { components: { RowLabel: { path: 'site/admin', exportName: 'RowLabel' } }, initCollapsed: true }
    at('carousel', 'cards').hooks = { beforeValidate: [null] }
  })
  assert.deepEqual(checkPayloadSnapshot(snapshot, { icons }), { ok: true, problems: [] })
  // A difference inside admin there is reported at its own key, never at admin or at a listed key.
  assert.deepEqual(checkPayloadSnapshot(decorated((at) => { at('carousel', 'cards').admin = { initCollapsed: true, readOnly: true, description: 'Ours.' } }), { icons }).problems, [
    'blocks[carousel].fields[cards].admin.readOnly is in the snapshot and no longer generated',
    'blocks[carousel].fields[cards].admin.description is in the snapshot and no longer generated',
  ])
  // The same on a field with no admin at all, and for a description the contract gives and the snapshot lacks.
  assert.deepEqual(checkPayloadSnapshot(decorated((at) => {
    at('hero', 'buttons.link.newTab').admin = { layout: 'horizontal', description: 'Ours.' }
    delete at('hero', 'image').admin
  }), { icons }).problems, [
    'blocks[hero].fields[image].admin.description is generated and not in the snapshot',
    'blocks[hero].fields[buttons].fields[link].fields[newTab].admin.description is in the snapshot and no longer generated',
  ])
})

test('SC-023: whether a field has an admin condition is not seen, with or without a listed key beside it; its record is', () => {
  // In a snapshot a condition is an admin with nothing in it: `conditioned` has one, `plain` has no admin.
  const conditioned = ['carousel', 'cards']
  const plain = ['hero', 'buttons.link.newTab']
  assert.equal(field(block(JSON.parse(payloadSnapshot({ icons })), 'hero').fields, 'buttons.link.newTab').admin, undefined)
  const cases = {
    'a condition dropped': (at) => { delete at(...conditioned).admin },
    'a condition dropped, a listed key beside it': (at) => { delete at(...conditioned).admin; at(...conditioned).hooks = {} },
    'a condition kept, a listed key beside it': (at) => { at(...conditioned).admin = { initCollapsed: true } },
    'a condition added': (at) => { at(...plain).admin = {} },
    'a condition added, a listed key beside it': (at) => { at(...plain).admin = { components: { Field: { path: 'site/admin' } } } },
  }
  for (const [what, decorate] of Object.entries(cases)) assert.deepEqual(checkPayloadSnapshot(decorated(decorate), { icons }), { ok: true, problems: [] }, what)
  // The clauses a field records are generated values, so dropping or changing them fails either way.
  for (const beside of [false, true]) {
    const { problems } = checkPayloadSnapshot(decorated((at) => {
      delete at(...conditioned).custom.salt.condition
      if (beside) at(...conditioned).admin = { initCollapsed: true }
    }), { icons })
    assert.deepEqual(problems, ['blocks[carousel].fields[cards].custom.salt.condition is generated and not in the snapshot'])
  }
})

test('SC-023: a listed key cannot hide a change to a value the contract owns', () => {
  const was = field(block(JSON.parse(payloadSnapshot({ icons })), 'hero').fields, 'image').admin.description
  const { ok, problems } = checkPayloadSnapshot(decorated((at) => {
    at('hero', 'image').admin = { components: { afterInput: [] }, description: 'Reworded on the site.' }
    at('hero', 'buttons').admin.initCollapsed = true
    at('hero', 'buttons').maxRows = 5
    at('hero', 'settings.anchorId').hooks = { beforeValidate: [null] }
    at('hero', 'settings.anchorId').custom.salt.format = 'url'
  }), { icons })
  assert.equal(ok, false)
  assert.deepEqual(problems, [
    `blocks[hero].fields[image].admin.description was "Reworded on the site.", is now ${JSON.stringify(was)}`,
    'blocks[hero].fields[buttons].maxRows was 5, is now 2',
    'blocks[hero].fields[settings].fields[anchorId].custom.salt.format was "url", is now "anchor"',
  ])
  // Without its additions the rest is still compared byte for byte: a moved key is formatting.
  const moved = decorated((at) => {
    const heading = at('hero', 'heading')
    const { name, ...rest } = heading
    for (const k of Object.keys(heading)) delete heading[k]
    Object.assign(heading, rest, { name, hooks: {} })
  })
  assert.deepEqual(checkPayloadSnapshot(moved, { icons }).problems, ['the snapshot differs from the generated text only in formatting; regenerate it'])
})

test('the CLI exits 1 on drift and 0 when the snapshot matches', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'emit-payload-'))
  const snap = path.join(dir, 'blocks.json')
  const opts = path.join(dir, 'options.json')
  const run = (...args) => {
    try { return { code: 0, out: execFileSync(process.execPath, [emitter, ...args], { encoding: 'utf8' }) } } catch (e) { return { code: e.status, out: e.stdout } }
  }
  try {
    writeFileSync(opts, JSON.stringify({ icons }))
    run('--write', snap, '--options', opts)
    assert.equal(run('--check', snap, '--options', opts).code, 0)
    writeFileSync(snap, readFileSync(snap, 'utf8').replace('"name": "subheading"', '"name": "strapline"'))
    const r = run('--check', snap, '--options', opts)
    assert.equal(r.code, 1)
    assert.match(r.out, /blocks\[hero\]\.fields\[strapline\] is in the snapshot and no longer generated/)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('a filled condition shows the field only when the sibling has a value; filled: false the reverse', () => {
  const tabs = block(blocks(), 'tabs')
  const label = field(tabs.fields, 'label') // { field: 'heading', filled: false }
  assert.deepEqual(label.custom.salt.condition, [{ field: 'heading', filled: false }])
  assert.equal(shows(label, {}), true)
  assert.equal(shows(label, { heading: '' }), true)
  assert.equal(shows(label, { heading: '   ' }), true)
  assert.equal(shows(label, { heading: 'Our services' }), false)

  const bg = field(tabs.fields, 'settings.backgroundImage').fields
  const fit = field(bg, 'fit') // { field: 'image', filled: true }
  assert.equal(shows(fit, {}), false)
  assert.equal(shows(fit, { image: null }), false)
  assert.equal(shows(fit, { image: 12 }), true)
  assert.equal(shows(fit, { image: { id: 12, url: '/a.jpg' } }), true)
  // All clauses must hold, and an absent sibling reads as its default (scrim defaults to true).
  const strength = field(bg, 'scrimStrength')
  assert.equal(shows(strength, { image: 12 }), true)
  assert.equal(shows(strength, { image: 12, scrim: false }), false)
  assert.equal(shows(strength, { scrim: true }), false)

  assert.equal(isFilled(0), true)
  assert.equal(isFilled(false), false)
  assert.equal(isFilled([]), false)
  assert.equal(isFilled({ root: { children: [{ type: 'paragraph', children: [] }] } }), false)
  assert.equal(isFilled({ root: { children: [{ type: 'paragraph', children: [{ text: 'Hi' }] }] } }), true)
})

test('text is filled only when something visible is left after whitespace and zero-width characters (SC-009)', () => {
  const label = field(block(blocks(), 'tabs').fields, 'label') // { field: 'heading', filled: false }
  const cases = [
    ['spaces only', ' \t\n ', false],
    ['U+200B only', '\u200B', false],
    ['every zero-width character', '\u200B\u200C\u200D\u2060\uFEFF', false],
    ['zero-width and spaces mixed', ' \u200B \u2060\u00A0', false],
    ['visible text among them', '\u200B Our work \uFEFF', true],
    ['visible text', 'Our work', true],
  ]
  for (const [name, text, visible] of cases) {
    assert.equal(hasVisibleText(text), visible, name)
    assert.equal(isFilled(text), visible, name)
    assert.equal(shows(label, { heading: text }), !visible, name)
  }
  const doc = (...texts) => ({ root: { children: [{ type: 'paragraph', children: texts.map((text) => ({ text })) }] } })
  assert.equal(isFilled(doc('\u200B', '  ')), false)
  assert.equal(isFilled(doc('\u200B', 'Hi')), true)
})

test('equals and in conditions read siblings, with an absent sibling as its default', () => {
  const hero = block(blocks(), 'hero')
  const image = field(hero.fields, 'image')
  assert.equal(shows(image, { variant: 'split' }), true)
  assert.equal(shows(image, { variant: 'stacked' }), true)
  assert.equal(shows(image, { variant: 'minimal' }), false)
  assert.equal(shows(image, {}), false) // default full-bleed
  const side = field(hero.fields, 'mediaSide')
  assert.equal(shows(side, { variant: 'split' }), true)
  assert.equal(shows(side, { variant: 'stacked' }), false)
})

test('text, textarea, select, boolean, number and group map to their Payload types', () => {
  const list = toPayloadBlocks({ contract: probe([
    { name: 'title', type: 'text', label: 'Title', required: true, maxLength: 80, default: 'Hi', format: 'url' },
    { name: 'intro', type: 'textarea', label: 'Intro', maxLength: 300 },
    { name: 'style', type: 'select', label: 'Style', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }], default: 'b' },
    { name: 'on', type: 'boolean', label: 'On', default: true },
    { name: 'count', type: 'number', label: 'Count', min: 1, max: 9, step: 1, default: 3 },
    { name: 'box', type: 'group', label: 'Box', fields: [{ name: 'inner', type: 'text', label: 'Inner' }] },
  ]) })
  const [b] = list
  assert.deepEqual(b.fields.map((f) => [f.name, f.type]), [['title', 'text'], ['intro', 'textarea'], ['style', 'select'], ['on', 'checkbox'], ['count', 'number'], ['box', 'group']])
  const [title, intro, style, on, count, box] = b.fields
  assert.deepEqual([title.required, title.maxLength, title.defaultValue, title.custom.salt.format], [true, 80, 'Hi', 'url'])
  assert.equal(intro.maxLength, 300)
  assert.deepEqual(style.options, [{ label: 'A', value: 'a' }, { label: 'B', value: 'b' }])
  assert.equal(style.defaultValue, 'b')
  assert.equal(style.enumName, 'enum_probe_style')
  assert.equal(on.defaultValue, true)
  assert.deepEqual([count.min, count.max, count.defaultValue, count.admin.step], [1, 9, 3, 1])
  assert.deepEqual(box.fields.map((f) => f.name), ['inner'])
  assert.deepEqual(b.labels, { singular: 'Probe', plural: 'Probe' })
  assert.equal(b.interfaceName, 'ProbeBlock')
})

test('restricted rich text carries its allowed list to the site\'s editor, narrowed by headings', () => {
  const rich = (options) => field(block(blocks(options), 'rich-text').fields, 'body')
  const all = rich()
  assert.equal(all.type, 'richText')
  assert.deepEqual(all.editor.allowed, all.custom.salt.allowed)
  assert.ok(all.custom.salt.allowed.includes('heading-4'))
  assert.deepEqual(rich({ headings: ['h3'] }).custom.salt.allowed.filter((k) => k.startsWith('heading')), ['heading-3'])
  assert.throws(() => rich({ headings: ['h2'] }), /heading-2 is not allowed by the contract/)
  // A field allowing no headings is not given any by a site's heading set.
  const text = field(block(blocks({ headings: ['h3'] }), 'features').fields, 'items.text')
  assert.ok(!text.custom.salt.allowed.some((k) => k.startsWith('heading')))
  assert.throws(() => toPayloadBlocks({ icons }), /pass richTextEditor/)
})

test('image maps to upload, one or many, against the site\'s upload collection', () => {
  const [b] = toPayloadBlocks({ mediaSlug: 'assets', contract: probe([
    { name: 'one', type: 'image', label: 'One', required: true },
    { name: 'many', type: 'image', label: 'Many', many: true, min: 1, max: 6 },
  ]) })
  assert.deepEqual(b.fields[0], { name: 'one', type: 'upload', label: 'One', relationTo: 'assets', required: true })
  assert.deepEqual(b.fields[1], { name: 'many', type: 'upload', label: 'Many', relationTo: 'assets', hasMany: true, minRows: 1, maxRows: 6 })
})

test('a link is the fixed group, its document pointing at linkTo, required parts marked', () => {
  const hero = block(blocks({ linkTo: ['pages', 'posts'] }), 'hero')
  const link = field(hero.fields, 'buttons.link')
  assert.equal(link.type, 'group')
  assert.deepEqual(link.fields.map((f) => [f.name, f.type, !!f.required]), [
    ['label', 'text', true], ['type', 'radio', false], ['document', 'relationship', true], ['url', 'text', true], ['newTab', 'checkbox', false],
  ])
  // The link's type is a radio (SC-023): the contract says so, and it stores what a select would.
  const type = field(link.fields, 'type')
  assert.deepEqual([type.enumName, type.defaultValue, type.options.map((o) => o.value)], ['enum_link_type', 'internal', ['internal', 'external']])
  // No other select of the contract is one: a select not marked a radio stays a drop-down.
  assert.deepEqual([...new Set(selectsOf(blocks()).filter(([, f]) => f.type === 'radio').map(([at]) => at.split('.').slice(-2).join('.')))], ['link.type', 'cta.type'])
  const document = field(link.fields, 'document')
  assert.deepEqual(document.relationTo, ['pages', 'posts'])
  assert.equal(shows(document, { type: 'internal' }), true)
  assert.equal(shows(field(link.fields, 'url'), { type: 'internal' }), false)
  assert.equal(shows(field(link.fields, 'url'), { type: 'external' }), true)
  const [b] = toPayloadBlocks({ contract: probe([{ name: 'go', type: 'link', label: 'Go', withLabel: false }]) })
  assert.deepEqual(b.fields[0].fields.map((f) => f.name), ['type', 'document', 'url', 'newTab'])
  assert.ok(b.fields[0].fields.every((f) => !f.required))
})

test('a list maps to an array with its row label, item label and row limits', () => {
  const hero = block(blocks(), 'hero')
  const buttons = field(hero.fields, 'buttons')
  assert.deepEqual([buttons.type, buttons.maxRows, buttons.labels, buttons.custom.salt.rowLabel], ['array', 2, { singular: 'Button', plural: 'Buttons' }, 'link.label'])
  const features = field(block(blocks(), 'features').fields, 'items')
  assert.equal(features.custom.salt.rowLabel, 'title')
  // A select inside a row is named by its path, which stays inside Postgres's 63 characters.
  assert.equal(field(block(blocks(), 'process').fields, 'steps.icon').enumName, 'enum_process_steps_icon')
})

test('icons come from the site, and a section that needs them refuses to build without them', () => {
  const icon = field(block(blocks(), 'features').fields, 'items.icon')
  assert.deepEqual(icon.options, icons)
  assert.equal(icon.custom.salt.optionsFrom, 'icons')
  assert.throws(() => toPayloadBlocks({ richTextEditor: editor, sections: ['features'] }), /pass icons/)
  assert.doesNotThrow(() => toPayloadBlocks({ richTextEditor: editor, sections: ['hero'] }))
})

test('a relationship points at its source\'s collection, renamed by the site if it says so', () => {
  const fields = [{ name: 'people', type: 'relationship', label: 'People', to: 'team', many: true, max: 4 }]
  assert.deepEqual(toPayloadBlocks({ contract: probe(fields) })[0].fields[0],
    { name: 'people', type: 'relationship', label: 'People', relationTo: 'users', filterOptions: { showOnWebsite: { equals: true } }, hasMany: true, maxRows: 4, custom: { salt: { to: 'team' } } })
  assert.equal(toPayloadBlocks({ contract: probe(fields), usersSlug: 'accounts', sources: { team: {} } })[0].fields[0].relationTo, 'accounts')
  assert.throws(() => toPayloadBlocks({ contract: probe(fields), sources: { team: { collection: 'staff' } } }), /must be the native users collection/)
})

test('a collection-query with a fixed source is the fixed group against that collection', () => {
  const query = field(block(blocks(), 'faq').fields, 'query')
  assert.deepEqual(query.fields.map((f) => f.name), ['mode', 'categories', 'items', 'order', 'count'])
  const [mode, categories, items, order, count] = query.fields
  assert.deepEqual(mode.options.map((o) => o.value), ['automatic', 'by-category', 'manual'])
  assert.deepEqual([mode.defaultValue, mode.enumName], ['automatic', 'enum_query_mode'])
  assert.deepEqual([categories.relationTo, categories.hasMany], ['faq-categories', true])
  assert.deepEqual([items.relationTo, items.hasMany], ['faqs', true])
  assert.equal(shows(categories, { mode: 'by-category' }), true)
  assert.equal(shows(items, { mode: 'by-category' }), false)
  assert.equal(shows(items, { mode: 'manual' }), true)
  assert.equal(shows(order, { mode: 'manual' }), false)
  assert.equal(shows(order, {}), true)
  assert.deepEqual([count.min, count.max, count.defaultValue], [0, 24, 0])
  // locations has categories (an area, SC-010), so by-category is offered against its taxonomy.
  const loc = field(block(blocks(), 'locations').fields, 'query')
  assert.deepEqual(loc.fields.map((f) => f.name), ['mode', 'categories', 'items', 'order', 'count'])
  assert.equal(field(loc.fields, 'categories').relationTo, 'areas')
})

test('a collection-query read against a source select offers only the chosen source\'s items', () => {
  const showcase = block(blocks({ sources: { services: {}, testimonials: {}, posts: { collection: 'articles' } } }), 'collection-showcase')
  assert.deepEqual(field(showcase.fields, 'source').options.map((o) => o.value), ['services', 'testimonials', 'posts'])
  const query = field(showcase.fields, 'query')
  assert.deepEqual(query.custom.salt, { sourceField: 'source' })
  const items = field(query.fields, 'items')
  assert.deepEqual(items.relationTo, ['services', 'testimonials', 'articles'])
  assert.equal(items.filterOptions({ relationTo: 'articles', blockData: { source: 'posts' } }), true)
  assert.equal(items.filterOptions({ relationTo: 'services', blockData: { source: 'posts' } }), false)
  assert.equal(items.filterOptions({ relationTo: 'services', blockData: {} }), true)
  assert.deepEqual(field(query.fields, 'categories').relationTo, ['service-categories', 'topics'])
  // The carousel keeps its non-source choice.
  const carousel = block(blocks({ sources: { posts: {} } }), 'carousel')
  assert.deepEqual(field(carousel.fields, 'source').options.map((o) => o.value), ['inline', 'posts'])
})

test('shared settings take the section\'s defaults and omissions, in a group named settings', () => {
  const list = blocks()
  const cta = field(block(list, 'call-to-action').fields, 'settings')
  assert.equal(field(cta.fields, 'tone').defaultValue, 'brand-tint')
  assert.equal(field(block(list, 'hero').fields, 'settings.tone').defaultValue, 'surface')
  assert.equal(field(cta.fields, 'tone').enumName, 'enum_section_tone')
  assert.ok(!field(block(list, 'listing').fields, 'settings').fields.some((f) => f.name === 'firstPageOnly'))
  assert.ok(field(block(list, 'hero').fields, 'settings').fields.some((f) => f.name === 'firstPageOnly'))
})

test('SC-023: the anchor\'s description states its rule with no WordPress function and no file path', () => {
  const { description } = field(block(blocks(), 'hero').fields, 'settings.anchorId').admin
  assert.match(description, /lower-case letters, digits and single hyphens/)
  assert.doesNotMatch(description, /sanitize_|[a-z]+_[a-z]+\(|\.(json|php|ts)\b|markup\/|#/)
})

test('SC-023: no description an editor is shown cites a decision, a file or a platform function, on either platform', () => {
  const shown = []
  const walk = (node, at) => {
    if (Array.isArray(node)) { node.forEach((x, i) => walk(x, `${at}[${x?.slug ?? x?.name ?? i}]`)); return }
    if (!node || typeof node !== 'object') return
    for (const [key, value] of Object.entries(node)) {
      if ((key === 'description' || key === 'instructions') && typeof value === 'string') shown.push([`${at}.${key}`, value])
      else if (key !== 'custom' && key !== 'salt') walk(value, `${at}.${key}`)
    }
  }
  const icons = JSON.parse(readFileSync(path.join(path.dirname(emitter), '..', 'contract', 'sections.json'), 'utf8')).icons.content.map((value) => ({ value, label: value }))
  walk(JSON.parse(payloadSnapshot({ icons })), 'payload')
  walk(JSON.parse(acfSnapshot({ icons })), 'acf')
  assert.ok(shown.length > 100, `${shown.length} descriptions read`)
  const refused = [
    ['a decision id', /\b(SC|BD|ID|EP|D|FLEET)-?\d+\b/i],
    ['a file path', /[\w-]+\.(json|php|tsx?|mjs|css|md)\b|\b(contract|markup|fields|schema|inc|src)\/[\w-]/],
    ['a platform function', /\b[a-z]+(_[a-z]+)+\b|\b[a-zA-Z_]+\(/],
    ['a markup rule reference', /\b[a-z-]+#[a-z-]+/],
  ]
  for (const [at, text] of shown) for (const [what, pattern] of refused) assert.doesNotMatch(text, pattern, `${at} cites ${what}`)
  const decision = refused[0][1]
  for (const id of ['SC-016', 'sc-016', 'BD-035', 'ID-3622', 'EP-66', 'ep-66']) assert.match(`As ${id} says.`, decision, id)
  for (const plain of ['anchorId', 'Up to 24 items.', 'A 16:9 picture', 'Shown mid-2026 onwards.']) assert.doesNotMatch(plain, decision, plain)
})

test('every enum name fits Postgres\'s 63 characters', () => {
  const names = []
  const walk = (fields) => { for (const f of fields) { if (f.enumName) names.push(f.enumName); if (f.fields) walk(f.fields) } }
  for (const b of blocks()) walk(b.fields)
  assert.ok(names.length > 0)
  for (const n of names) assert.ok(n.length <= 63, n)
})

// Every select the blocks hold, as [path, field].
const selectsOf = (list) => {
  const out = []
  const walk = (fields, at) => { for (const f of fields) { if (f.type === 'select' || f.type === 'radio') out.push([`${at}.${f.name}`, f]); if (f.fields) walk(f.fields, `${at}.${f.name}`) } }
  for (const b of list) walk(b.fields, b.slug)
  return out
}
const valuesOf = (f) => f.options.map((o) => o.value).join('|')

test('SC-023: one Postgres type per vocabulary, and one vocabulary per type (BD-035)', () => {
  const selects = selectsOf(blocks())
  const names = new Map()
  const vocabularies = new Map()
  for (const [at, f] of selects) {
    // One name, one list of values: Payload's Postgres adapter keeps the last list registered under a name.
    assert.equal(names.get(f.enumName) ?? valuesOf(f), valuesOf(f), `${at}: ${f.enumName} already holds other values`)
    names.set(f.enumName, valuesOf(f))
    // The site's icons are BD-035's exception: the options are the site's, so each select keeps its own type.
    if (f.custom?.salt?.optionsFrom === 'icons') continue
    assert.equal(vocabularies.get(valuesOf(f)) ?? f.enumName, f.enumName, `${at}: the values ${valuesOf(f)} already have the type ${vocabularies.get(valuesOf(f))}; name the vocabulary in VOCABULARIES`)
    vocabularies.set(valuesOf(f), f.enumName)
  }
  const named = (slug, dotted) => field(block(blocks(), slug).fields, dotted).enumName
  for (const slug of ['features', 'stats', 'logos', 'gallery', 'collection-showcase']) assert.equal(named(slug, 'columns'), 'enum_grid_columns')
  assert.deepEqual([named('hero', 'buttons.style'), named('call-to-action', 'buttons.style'), named('media-text', 'rows.buttons.style')], Array(3).fill('enum_button_style'))
  assert.deepEqual([named('hero', 'alignment'), named('rich-text', 'alignment')], ['enum_alignment', 'enum_alignment'])
  assert.deepEqual([named('hero', 'mediaSide'), named('media-text', 'rows.mediaSide')], ['enum_media_side', 'enum_media_side'])
  // Every name in the list is used, and holds the values the list gives it.
  for (const [name, values] of Object.entries(VOCABULARIES)) assert.equal(names.get(name), values.join('|'), name)
  // The name is the vocabulary's, so it does not change with the sections a site emits.
  assert.equal(field(block(blocks({ sections: ['logos'] }), 'logos').fields, 'columns').enumName, 'enum_grid_columns')
})

test('SC-023: each former enum name the contract records is on a select the emitter names otherwise', () => {
  const contract = loadContract()
  const emitted = new Map(selectsOf(blocks()))
  let records = 0
  const walk = (fields, at) => {
    for (const f of fields) {
      const here = `${at}.${f.name}`
      const former = f.platforms?.nextjs?.formerlyEnum
      if (former !== undefined) {
        // A composite field records its parts by name; a select records its own.
        const parts = typeof former === 'string' || Array.isArray(former) ? [[here, former]] : Object.entries(former).map(([part, was]) => [`${here}.${part}`, was])
        for (const [target, was] of parts) {
          const now = emitted.get(target)?.enumName
          assert.ok(now, `${target} records a former enum name and is not a select the emitter generates`)
          for (const name of [was].flat()) { assert.notEqual(name, now, `${target}: ${name} is the name it has now, so it is no rename`); records++ }
        }
      }
      if (f.fields) walk(f.fields, here)
    }
  }
  for (const [id, doc] of Object.entries(contract.fields)) walk(doc.fields, id)
  // The shared settings are generated into every section; hero stands for them.
  walk(contract.settings, 'hero.settings')
  assert.equal(records, 17)
  assert.equal(emitted.get('hero.settings.backgroundImage.fit').enumName, 'enum_section_background_image_fit')
})

test('a former enum name is recorded only for Salt for Next.js, on a select or a collection-query (review of #17, 7)', () => {
  const schemaFile = path.join(path.dirname(emitter), '..', 'schema', 'field-definition.schema.json')
  const validate = new Ajv2020({ strict: false }).compile(JSON.parse(readFileSync(schemaFile, 'utf8')))
  const options = [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]
  const doc = (field) => ({ $schema: '../../schema/field-definition.schema.json', version: '0.1.0', section: 'probe', shared: { id: 'section-settings' }, fields: [field] })
  const select = (platforms) => doc({ name: 'style', type: 'select', label: 'Style', options, platforms })
  const query = (platforms) => doc({ name: 'query', type: 'collection-query', label: 'Query', source: 'faqs', platforms })
  assert.equal(validate(select({ nextjs: { formerlyEnum: 'enum_old' } })), true)
  assert.equal(validate(select({ nextjs: { formerlyEnum: ['enum_old', 'enum_older'] } })), true)
  assert.equal(validate(query({ nextjs: { formerlyEnum: { mode: ['enum_old', 'enum_older'], order: 'enum_sort' } } })), true)
  // Not WordPress's to record, though its other notes stand.
  assert.equal(validate(select({ wordpress: { formerly: 'style_old' } })), true)
  assert.equal(validate(select({ wordpress: { formerlyEnum: 'enum_old' } })), false)
  assert.equal(validate(select({ nextjs: { formerlyEnum: 'enum_old' }, wordpress: { formerlyEnum: 'enum_old' } })), false)
  // Not on a field with no enum type, and each kind in its own form.
  assert.equal(validate(doc({ name: 'title', type: 'text', label: 'Title', platforms: { nextjs: { formerlyEnum: 'enum_old' } } })), false)
  assert.equal(validate(doc({ name: 'on', type: 'boolean', label: 'On', platforms: { nextjs: { formerlyEnum: 'enum_old' } } })), false)
  assert.equal(validate(select({ nextjs: { formerlyEnum: { mode: 'enum_old' } } })), false)
  assert.equal(validate(query({ nextjs: { formerlyEnum: 'enum_old' } })), false)
  assert.equal(validate(query({ nextjs: { formerlyEnum: { sortBy: 'enum_sort' } } })), false)
})

test('a radio needs a default or to be required, and options of the contract\'s own (re-review of #17, 2)', () => {
  const schemaFile = path.join(path.dirname(emitter), '..', 'schema', 'field-definition.schema.json')
  const validate = new Ajv2020({ strict: false }).compile(JSON.parse(readFileSync(schemaFile, 'utf8')))
  const options = [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]
  const radio = (rest) => ({ $schema: '../../schema/field-definition.schema.json', version: '0.1.0', section: 'probe', shared: { id: 'section-settings' },
    fields: [{ name: 'kind', type: 'select', control: 'radio', label: 'Kind', ...rest }] })
  assert.equal(validate(radio({ options, default: 'a' })), true)
  assert.equal(validate(radio({ options, required: true })), true)
  // Payload's radio cannot be cleared, so one with nothing chosen and nothing required is refused.
  assert.equal(validate(radio({ options })), false)
  assert.equal(validate(radio({ options, required: false })), false)
  assert.equal(validate(radio({ optionsFrom: 'icons' })), false)
  assert.equal(validate(radio({ optionsFrom: 'icons', default: 'star' })), false)
  assert.equal(validate(radio({ options, default: 'a', control: 'buttons' })), false)
  // A select without the control is held to none of this.
  const { control, ...select } = radio({ options }).fields[0]
  assert.equal(validate({ ...radio({}), fields: [select] }), true)
})

test('R8: a stored null is no value, and only a never-set sibling takes its default', () => {
  const bg = field(block(blocks(), 'hero').fields, 'settings.backgroundImage').fields
  const strength = field(bg, 'scrimStrength') // image filled, scrim equals true; scrim defaults to true
  assert.equal(shows(strength, { image: 12 }), true)
  assert.equal(shows(strength, { image: 12, scrim: null }), false)
  const image = field(block(blocks(), 'hero').fields, 'image') // variant in split, stacked; default full-bleed
  assert.equal(shows(image, { variant: null }), false)
  const showcase = block(blocks(), 'collection-showcase')
  const label = field(showcase.fields, 'viewAllLabel') // viewAll equals true; viewAll defaults to true
  assert.equal(shows(label, {}), true)
  assert.equal(shows(label, { viewAll: null }), false)
})

test('R4: a snapshot checked out with CRLF line endings still matches', () => {
  const snapshot = payloadSnapshot({ icons })
  assert.deepEqual(checkPayloadSnapshot(snapshot.replace(/\n/g, '\r\n'), { icons }), { ok: true, problems: [] })
})

test('R1: the CLI runs, and fails on drift, when invoked through a symlink as pnpm and npm link it', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'emit-payload-'))
  const link = path.join(dir, 'salt-emit-payload.mjs')
  const snap = path.join(dir, 'blocks.json')
  const opts = path.join(dir, 'options.json')
  try {
    symlinkSync(emitter, link)
    writeFileSync(opts, JSON.stringify({ icons }))
    writeFileSync(snap, payloadSnapshot({ icons }).replace('"name": "subheading"', '"name": "strapline"'))
    let code = 0
    let out = ''
    try { out = execFileSync(process.execPath, [link, '--check', snap, '--options', opts], { encoding: 'utf8' }) } catch (e) { code = e.status; out = e.stdout }
    assert.equal(code, 1)
    assert.match(out, /strapline/)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('R5: a clause with no test, or with two, is refused by the schema and by the emitter', () => {
  const schemaFile = path.join(path.dirname(emitter), '..', 'schema', 'field-definition.schema.json')
  const validate = new Ajv2020({ strict: false }).compile(JSON.parse(readFileSync(schemaFile, 'utf8')))
  const doc = (condition) => ({
    $schema: '../../schema/field-definition.schema.json', version: '0.1.0', section: 'probe', shared: { id: 'section-settings' },
    fields: [{ name: 'on', type: 'boolean', label: 'On' }, { name: 'text', type: 'text', label: 'Text', condition }],
  })
  assert.equal(validate(doc({ field: 'on', equals: true })), true)
  for (const bad of [{ field: 'on' }, { field: 'on', equals: true, in: [true] }, { field: 'on', filled: true, equals: true }]) {
    assert.equal(validate(doc(bad)), false, JSON.stringify(bad))
    const fields = [{ name: 'on', type: 'boolean', label: 'On' }, { name: 'text', type: 'text', label: 'Text', condition: bad }]
    assert.throws(() => toPayloadBlocks({ contract: probe(fields) }), /probe\.text condition: .*exactly one of equals, an in list or a true or false filled/)
  }
})

test('R6: the query pickers keep their conditions in the snapshot, so a change to them is drift', () => {
  const query = JSON.parse(payloadSnapshot({ icons })).find((b) => b.slug === 'faq').fields.find((f) => f.name === 'query')
  assert.deepEqual(field(query.fields, 'categories').custom.salt.condition, [{ field: 'mode', equals: 'by-category' }])
  assert.deepEqual(field(query.fields, 'items').custom.salt.condition, [{ field: 'mode', equals: 'manual' }])
})

test('R2: a section whose fixed source the site lacks is left out, or refused when asked for', () => {
  const slugs = blocks({ sources: { posts: {} } }).map((b) => b.slug)
  assert.ok(!slugs.includes('faq') && !slugs.includes('locations'), slugs.join(', '))
  assert.ok(slugs.includes('hero'))
  assert.throws(() => blocks({ sources: { posts: {} }, sections: ['faq'] }),
    /section faq needs the source faqs \(faq\.query\), which options\.sources does not install/)
  const fields = [{ name: 'people', type: 'relationship', label: 'People', to: 'team' }]
  assert.deepEqual(toPayloadBlocks({ contract: probe(fields), sources: { posts: {} } }), [])
  assert.throws(() => toPayloadBlocks({ contract: probe(fields), sources: { posts: {} }, sections: ['probe'] }),
    /section probe needs the source team \(probe\.people\)/)
})

test('R3, S1: a source select none of whose options the site can satisfy leaves the section out', () => {
  const slugs = blocks({ sources: {} }).map((b) => b.slug)
  assert.ok(!slugs.includes('collection-showcase'), slugs.join(', '))
  assert.throws(() => blocks({ sources: {}, sections: ['collection-showcase'] }),
    /section collection-showcase needs one of the sources services, case-studies, testimonials, posts, team, sectors with sector pages on \(collection-showcase\.source\)/)
  assert.ok(blocks({ sources: { team: {} } }).some((b) => b.slug === 'collection-showcase'))
  // Sectors installed with sector pages off lists nothing, and the message says why (review of #42, 3).
  assert.throws(() => blocks({ sources: { sectors: {} }, sections: ['collection-showcase'] }),
    /needs one of the sources services, case-studies, testimonials, posts, team, sectors with sector pages on \(collection-showcase\.source\)/)
  assert.ok(blocks({ sources: { sectors: { pages: true } }, sections: ['collection-showcase'] }).some((b) => b.slug === 'collection-showcase'))
})

test('S1: with no sources the carousel keeps its inline cards and drops what only a source reaches', () => {
  const carousel = block(blocks({ sources: {} }), 'carousel')
  assert.ok(carousel)
  assert.deepEqual(field(carousel.fields, 'source').options.map((o) => o.value), ['inline'])
  const names = carousel.fields.map((f) => f.name)
  assert.ok(names.includes('cards') && names.includes('cardStyle'), names.join(', '))
  assert.ok(!names.includes('query') && !names.includes('showTags'), names.join(', '))
  assert.doesNotThrow(() => blocks({ sources: {}, sections: ['carousel'] }))
  // showTags stays while one of its sources is installed.
  assert.ok(block(blocks({ sources: { posts: {} } }), 'carousel').fields.some((f) => f.name === 'showTags'))
  assert.ok(!block(blocks({ sources: { team: {} } }), 'carousel').fields.some((f) => f.name === 'showTags'))
})

test('S4: the emitter refuses every clause shape the schema refuses, with its own message', () => {
  const bad = [{ equals: true }, { field: 'on', in: 'a' }, { field: 'on', filled: 'yes' }, 'on', null, { field: 7, equals: true }]
  for (const clause of bad) {
    const fields = [{ name: 'on', type: 'boolean', label: 'On' }, { name: 'text', type: 'text', label: 'Text', condition: clause }]
    assert.throws(() => toPayloadBlocks({ contract: probe(fields) }), /probe\.text condition: .*a clause is an object with a field name and exactly one of equals, an in list or a true or false filled/, JSON.stringify(clause))
  }
})

test('S5: sections: null is unset, so a section the sources cannot carry is left out, not refused', () => {
  const slugs = blocks({ sources: { posts: {} }, sections: null }).map((b) => b.slug)
  assert.ok(slugs.includes('hero') && !slugs.includes('faq'), slugs.join(', '))
})

test('S6: a source the shared settings need counts like one the section\'s own fields need', () => {
  const contract = probe([{ name: 'heading', type: 'text', label: 'Heading' }])
  contract.settings = [{ name: 'people', type: 'relationship', label: 'People', to: 'team' }]
  contract.fields.probe.shared = { id: 'section-settings' }
  assert.deepEqual(toPayloadBlocks({ contract, sources: { posts: {} } }), [])
  assert.throws(() => toPayloadBlocks({ contract, sources: { posts: {} }, sections: ['probe'] }), /section probe needs the source team \(probe\.settings\.people\)/)
  assert.equal(field(toPayloadBlocks({ contract, sources: { team: {} } })[0].fields, 'settings.people').relationTo, 'users')
})

test('S9: offeredSources is the one rule for what a source select can offer', async () => {
  const { offeredSources } = await import('../salt-contract/emit/_contract.mjs')
  const carousel = loadContract().fields.carousel.fields.find((f) => f.name === 'source')
  assert.deepEqual(offeredSources(carousel, new Set(['posts', 'team'])), {
    options: carousel.options.filter((o) => ['inline', 'posts', 'team'].includes(o.value)),
    sources: ['posts', 'team'],
  })
  assert.deepEqual(offeredSources(carousel, new Set()).sources, [])
  assert.deepEqual(offeredSources(carousel, new Set()).options.map((o) => o.value), ['inline'])
  // The emitted options are that rule's options.
  const emitted = field(block(blocks({ sources: { team: {} } }), 'carousel').fields, 'source')
  assert.deepEqual(emitted.options.map((o) => o.value), ['inline', 'team'])
})

test('S10: each section is resolved once per build', () => {
  const contract = loadContract()
  const reads = {}
  contract.fields = new Proxy(contract.fields, { get: (t, k) => { if (typeof k === 'string') reads[k] = (reads[k] ?? 0) + 1; return t[k] } })
  blocks({ contract })
  assert.ok(Object.keys(reads).length > 0)
  for (const [id, n] of Object.entries(reads)) assert.equal(n, 1, id)
})

test('U7, U8, U9: planSections is the one plan, its source selects already narrowed', async () => {
  const { planSections, unmetSources, sourceSelectsOf } = await import('../salt-contract/emit/_contract.mjs')
  assert.equal(typeof unmetSources, 'function')
  assert.equal(typeof sourceSelectsOf, 'function')
  const plan = planSections(loadContract(), { installed: new Set(['posts']) })
  const carousel = plan.sections.find((s) => s.id === 'carousel')
  assert.deepEqual(carousel.fields.find((f) => f.name === 'source').options.map((o) => o.value), ['inline', 'posts'])
  assert.deepEqual(plan.leftOut.map((s) => s.id), ['faq', 'locations'])
  assert.deepEqual(plan.leftOut[0].needs, ['the source faqs (faq.query)'])
  assert.deepEqual(plan.sections.map((s) => s.id), blocks({ sources: { posts: {} } }).map((b) => b.slug))
  assert.throws(() => planSections(loadContract(), { installed: new Set(), sections: ['faq'] }), /section faq needs the source faqs/)
})

test('U6: a condition is one clause or a list of at least two, as the schema says', () => {
  const on = { name: 'on', type: 'boolean', label: 'On' }
  for (const condition of [[], [{ field: 'on', equals: true }]]) {
    const fields = [on, { name: 'text', type: 'text', label: 'Text', condition }]
    assert.throws(() => toPayloadBlocks({ contract: probe(fields) }), /probe\.text condition: a condition is one clause or a list of at least two/, JSON.stringify(condition))
  }
  const two = [on, { name: 'n', type: 'boolean', label: 'N' }, { name: 'text', type: 'text', label: 'Text', condition: [{ field: 'on', equals: true }, { field: 'n', equals: true }] }]
  assert.doesNotThrow(() => toPayloadBlocks({ contract: probe(two) }))
})

// A section choosing between inline content and a source, as the carousel does.
const sourced = (extra = []) => [
  { name: 'source', type: 'select', label: 'Show', options: [{ value: 'inline', label: 'Inline' }, { value: 'posts', label: 'Posts' }], default: 'inline' },
  { name: 'query', type: 'collection-query', label: 'Query', sourceField: 'source', condition: { field: 'source', equals: 'posts' } },
  ...extra,
]

test('U3: a malformed clause is refused whatever the site installs', () => {
  const tags = { name: 'tags', type: 'boolean', label: 'Tags', condition: [{ field: 'source', in: ['posts'] }, { field: 'source' }] }
  for (const sources of [{}, { posts: {} }]) {
    assert.throws(() => toPayloadBlocks({ contract: probe(sourced([tags])), sources }), /probe\.tags condition: .*a clause is an object/, JSON.stringify(sources))
  }
})

test('U2: a sourceField naming no sibling select is refused, naming the field', () => {
  const fields = [{ name: 'query', type: 'collection-query', label: 'Query', sourceField: 'nope' }]
  assert.throws(() => toPayloadBlocks({ contract: probe(fields) }), /probe\.query: sourceField nope names no sibling select/)
  const notSelect = [{ name: 'nope', type: 'text', label: 'Nope' }, ...fields]
  assert.throws(() => toPayloadBlocks({ contract: probe(notSelect) }), /probe\.query: sourceField nope names no sibling select/)
})

test('U4: a field conditioned on a field left out is left out with it, transitively', () => {
  const chain = [
    { name: 'showTags', type: 'boolean', label: 'Tags', condition: { field: 'source', equals: 'posts' } },
    { name: 'tagStyle', type: 'select', label: 'Style', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }], condition: { field: 'showTags', equals: true } },
    { name: 'tagNote', type: 'text', label: 'Note', condition: { field: 'tagStyle', equals: 'b' } },
  ]
  const names = (sources) => toPayloadBlocks({ contract: probe(sourced(chain)), sources })[0].fields.map((f) => f.name)
  assert.deepEqual(names({}), ['source'])
  assert.deepEqual(names({ posts: {} }), ['source', 'query', 'showTags', 'tagStyle', 'tagNote'])
})

test('V7: sourceValues is the one reading of the source values among a select\'s options', async () => {
  const { sourceValues } = await import('../salt-contract/emit/_contract.mjs')
  const select = { name: 'pick', type: 'select', label: 'Pick', options: ['team', 'inline', 'posts', 'other'].map((value) => ({ value, label: value })) }
  assert.deepEqual(sourceValues(select), ['team', 'posts'])
  assert.deepEqual(sourceValues({ options: [{ value: 'inline', label: 'Inline' }] }), [])
  assert.deepEqual(sourceValues(undefined), [])
})

test('V8, X6: each clause is validated exactly once on the way to Payload blocks', () => {
  // isClause is the only reader of a clause's own keys (Object.keys); count how often it runs.
  let validations = 0
  const clause = new Proxy({ field: 'on', equals: true }, { ownKeys: (t) => { validations++; return Reflect.ownKeys(t) } })
  const fields = [{ name: 'on', type: 'boolean', label: 'On' }, { name: 'text', type: 'text', label: 'Text', condition: clause }]
  toPayloadBlocks({ contract: probe(fields) })
  assert.equal(validations, 1)
  const bad = [{ name: 'on', type: 'boolean', label: 'On' }, { name: 'text', type: 'text', label: 'Text', condition: { field: 'on' } }]
  assert.throws(() => toPayloadBlocks({ contract: probe(bad) }), /probe\.text condition:/)
})

test('V5: a sourceField select that offers no source at all is refused, as U2 refuses a missing one', () => {
  const fields = [
    { name: 'kind', type: 'select', label: 'Kind', options: [{ value: 'inline', label: 'Inline' }, { value: 'other', label: 'Other' }] },
    { name: 'query', type: 'collection-query', label: 'Query', sourceField: 'kind' },
  ]
  assert.throws(() => toPayloadBlocks({ contract: probe(fields) }), /probe\.query: sourceField kind names no sibling select offering a source/)
})

test('V3: a narrowed source select keeps its default only while it still offers it', () => {
  const fields = [
    { name: 'source', type: 'select', label: 'Show', options: [{ value: 'posts', label: 'Posts' }, { value: 'team', label: 'Team' }], default: 'team' },
    { name: 'query', type: 'collection-query', label: 'Query', sourceField: 'source' },
  ]
  const select = (sources) => field(toPayloadBlocks({ contract: probe(fields), sources })[0].fields, 'source')
  assert.equal(select({ posts: {}, team: {} }).defaultValue, 'team')
  assert.ok(!('defaultValue' in select({ posts: {} })), JSON.stringify(select({ posts: {} })))
})

test('V2: a dependant stays when its clause on a field left out still holds with that field absent', () => {
  const extra = [
    { name: 'showTags', type: 'boolean', label: 'Tags', condition: { field: 'source', equals: 'posts' } },
    { name: 'note', type: 'text', label: 'Note', condition: { field: 'showTags', filled: false } },
    { name: 'style', type: 'text', label: 'Style', condition: { field: 'showTags', filled: true } },
  ]
  const [b] = toPayloadBlocks({ contract: probe(sourced(extra)), sources: {} })
  assert.deepEqual(b.fields.map((f) => f.name), ['source', 'note'])
  assert.equal(shows(field(b.fields, 'note'), { source: 'inline' }), true)
})

test('V4: a query whose source select is left out goes with it', () => {
  const extra = [
    { name: 'audience', type: 'select', label: 'Audience', options: [{ value: 'posts', label: 'Posts' }, { value: 'team', label: 'Team' }], condition: { field: 'source', equals: 'posts' } },
    { name: 'people', type: 'collection-query', label: 'People', sourceField: 'audience' },
  ]
  // team installed, posts not: source offers inline only, so audience is unreachable and goes.
  const [b] = toPayloadBlocks({ contract: probe(sourced(extra)), sources: { team: {} } })
  assert.deepEqual(b.fields.map((f) => f.name), ['source'])
})

test('X1: a kept dependant loses its clauses on a field left out, so no condition names a missing sibling', async () => {
  const { planSections } = await import('../salt-contract/emit/_contract.mjs')
  const extra = [
    { name: 'flag', type: 'boolean', label: 'Flag' },
    { name: 'showTags', type: 'boolean', label: 'Tags', condition: { field: 'source', equals: 'posts' } },
    { name: 'note', type: 'text', label: 'Note', condition: { field: 'showTags', filled: false } },
    { name: 'aside', type: 'text', label: 'Aside', condition: [{ field: 'showTags', filled: false }, { field: 'flag', equals: true }] },
  ]
  const contract = probe(sourced(extra))
  // The plan both emitters build from.
  const [planned] = planSections(contract, { installed: new Set() }).sections
  const byName = Object.fromEntries(planned.fields.map((f) => [f.name, f]))
  assert.ok(!('showTags' in byName))
  assert.ok(!('condition' in byName.note), JSON.stringify(byName.note))
  assert.deepEqual(byName.aside.condition, { field: 'flag', equals: true })
  // And the Payload build from it.
  const [b] = toPayloadBlocks({ contract, sources: {} })
  assert.ok(!field(b.fields, 'note').custom?.salt?.condition)
  assert.deepEqual(field(b.fields, 'aside').custom.salt.condition, [{ field: 'flag', equals: true }])
  const names = new Set(b.fields.map((f) => f.name))
  for (const f of b.fields) for (const c of f.custom?.salt?.condition ?? []) assert.ok(names.has(c.field), `${f.name} names ${c.field}`)
})

test('X2-X5: a source select and its query belong at the section\'s top level, for every site', async () => {
  const { planSections } = await import('../salt-contract/emit/_contract.mjs')
  const pair = (options) => [
    { name: 'source', type: 'select', label: 'Show', options: options.map((value) => ({ value, label: value })) },
    { name: 'query', type: 'collection-query', label: 'Query', sourceField: 'source' },
  ]
  const shape = /a collection-query reading its source from a select must sit, with that select, at the section's top level/
  for (const options of [['posts', 'team'], ['posts']]) {
    const nested = probe([{ name: 'rows', type: 'list', label: 'Rows', fields: pair(options) }])
    const grouped = probe([{ name: 'box', type: 'group', label: 'Box', fields: pair(options) }])
    const settings = probe([{ name: 'heading', type: 'text', label: 'Heading' }])
    settings.settings = pair(options)
    settings.fields.probe.shared = { id: 'section-settings' }
    for (const [contract, at] of [[nested, 'probe.rows.query'], [grouped, 'probe.box.query'], [settings, 'probe.settings.query']]) {
      // Whatever the site installs, including nothing that would let the section be left out.
      for (const sources of [undefined, {}, { posts: {} }]) {
        assert.throws(() => toPayloadBlocks({ contract, sources }), (e) => shape.test(e.message) && e.message.startsWith(`${at}:`), `${at} ${JSON.stringify(sources)}`)
      }
    }
  }
  // At the top level the pickers filter by the block's own source select.
  const items = field(field(toPayloadBlocks({ contract: probe(pair(['posts', 'team'])) })[0].fields, 'query').fields, 'items')
  assert.deepEqual(items.relationTo, ['posts', 'users'])
  assert.deepEqual(items.filterOptions({ relationTo: 'users', blockData: { source: 'team' } }), { showOnWebsite: { equals: true } })
  assert.deepEqual(items.filterOptions({ relationTo: 'users' }), { showOnWebsite: { equals: true } })
  assert.equal(items.filterOptions({ relationTo: 'posts', blockData: { source: 'team' } }), false)
  // The shipped contract has no such shape: it plans cleanly with every source installed.
  const plan = planSections(loadContract())
  assert.deepEqual(plan.leftOut, [])
  assert.equal(plan.sections.length, loadContract().sections.length)
})

test('(b) the emitter CLI refuses a flag without a value, a flag as a value, and --check with --write', async () => {
  const { parseEmitterArguments } = await import('../salt-contract/emit/_contract.mjs')
  assert.deepEqual(parseEmitterArguments(['--check', 'a.json', '--options', 'o.json']), { check: 'a.json', write: undefined, options: 'o.json' })
  assert.deepEqual(parseEmitterArguments(['--write', 'a.json']), { check: undefined, write: 'a.json', options: undefined })
  assert.throws(() => parseEmitterArguments(['--check']), /--check needs a value/)
  assert.throws(() => parseEmitterArguments(['--check', '--options', 'o.json']), /--check needs a value, not the flag --options/)
  assert.throws(() => parseEmitterArguments(['--check', 'a.json', '--write', 'b.json']), /--check and --write cannot be used together/)
  assert.throws(() => parseEmitterArguments(['--chek', 'a.json']), /unknown argument --chek/)
  assert.throws(() => parseEmitterArguments([]), /--check <snapshot> or --write <snapshot>/)
  // Through the CLI: refused with exit 2 before anything is read or written.
  let code = 0
  let err = ''
  try { execFileSync(process.execPath, [emitter, '--check', '--options', 'o.json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) } catch (e) { code = e.status; err = e.stderr }
  assert.equal(code, 2)
  assert.match(err, /--check needs a value, not the flag --options/)
})

test('Q4: an empty flag value is refused, so an unset variable never runs as no options', async () => {
  const { parseEmitterArguments } = await import('../salt-contract/emit/_contract.mjs')
  assert.throws(() => parseEmitterArguments(['--check', 'a.json', '--options', '']), /--options needs a value, not an empty one/)
  assert.throws(() => parseEmitterArguments(['--check', 'a.json', '--write', '']), /--write needs a value, not an empty one/)
  assert.throws(() => parseEmitterArguments(['--check', '']), /--check needs a value, not an empty one/)
})

test('SC-010: by-category is offered from the contract\'s categories, not from a platform slug', async () => {
  const { categorisedSources, categorySources } = await import('../salt-contract/emit/_contract.mjs')
  const contract = loadContract()
  assert.deepEqual([...categorisedSources(contract)].sort(), ['case-studies', 'faqs', 'locations', 'posts', 'services'])
  const select = { name: 'source', type: 'select', label: 'Show', options: ['inline', 'testimonials', 'posts'].map((value) => ({ value, label: value })) }
  assert.deepEqual(categorySources({ sourceField: 'source' }, [select], categorisedSources(contract)), ['posts'])
  assert.deepEqual(categorySources({ source: 'testimonials' }, [], categorisedSources(contract)), [])

  // A fixed source with categories offers by-category; one without does not.
  const query = (source, sources) => field(toPayloadBlocks({ contract: { ...contract, ...probe([{ name: 'query', type: 'collection-query', label: 'Q', source }]), sections: [...probe([]).sections, ...contract.sections] }, sections: ['probe'], sources })[0].fields, 'query')
  const services = query('services')
  assert.deepEqual(services.fields[0].options.map((o) => o.value), ['automatic', 'by-category', 'manual'])
  assert.equal(field(services.fields, 'categories').relationTo, 'service-categories')
  const testimonials = query('testimonials')
  assert.deepEqual(testimonials.fields.map((f) => f.name), ['mode', 'items', 'order', 'count'])
  // Team has no categories (SC-027): automatic and manual only, whatever taxonomy a site names.
  for (const team of [query('team'), query('team', { team: { taxonomy: 'departments' } })]) {
    assert.deepEqual(team.fields.map((f) => f.name), ['mode', 'items', 'order', 'count'])
    assert.deepEqual(team.fields[0].options.map((o) => o.value), ['automatic', 'manual'])
  }
  assert.throws(() => toPayloadBlocks({ contract, sections: ['locations'], sources: { locations: { taxonomy: null } } }),
    /sources\.locations\.taxonomy: the contract gives locations categories \(SC-010\); name the collection that holds them/)
})

test('SC-010: with a source select, the categories picker shows only for a source that has categories', () => {
  const carousel = block(blocks({ sources: { services: {}, testimonials: {} } }), 'carousel')
  const categories = field(field(carousel.fields, 'query').fields, 'categories')
  assert.deepEqual(categories.custom.salt.categoriesFor, ['services'])
  const on = (source) => categories.admin.condition({}, { mode: 'by-category' }, { blockData: { source } })
  assert.equal(on('services'), true)
  assert.equal(on('testimonials'), false) // PR #7: testimonials were offered service categories
  assert.equal(categories.admin.condition({}, { mode: 'manual' }, { blockData: { source: 'services' } }), false)
})

test('SC-010: with a source select, by-category is offered and valid only for a source with categories', () => {
  const carousel = block(blocks({ sources: { services: {}, testimonials: {} } }), 'carousel')
  const mode = field(field(carousel.fields, 'query').fields, 'mode')
  assert.deepEqual(mode.custom.salt.categoriesFor, ['services'])
  const offered = (source) => mode.filterOptions({ options: mode.options, blockData: { source } }).map((o) => o.value)
  assert.deepEqual(offered('services'), ['automatic', 'by-category', 'manual'])
  assert.deepEqual(offered('testimonials'), ['automatic', 'manual'])
  // A value left from a source that had categories cannot be saved after the source changes.
  assert.equal(mode.validate('by-category', { blockData: { source: 'services' } }), true)
  assert.match(mode.validate('by-category', { blockData: { source: 'testimonials' } }), /By category needs a source with categories/)
  assert.equal(mode.validate('automatic', { blockData: { source: 'testimonials' } }), true)
  assert.match(mode.validate('bogus', { blockData: { source: 'services' } }), /not one of its options/)
  // A fixed source has no select to follow, so its mode needs neither.
  const faq = field(field(block(blocks(), 'faq').fields, 'query').fields, 'mode')
  assert.ok(!faq.filterOptions && !faq.validate)
})

// ── Collections (ID-3944) ───────────────────────────────────────────────────────────────────────

const collection = (list, source) => list.find((c) => c.custom.salt.collection === source)

test('ID-3944: each collection\'s fields, byte-stable, for the site\'s collection slugs', () => {
  const a = payloadCollectionsSnapshot({ icons })
  assert.equal(payloadCollectionsSnapshot({ icons }), a)
  const list = toPayloadCollections({ icons, richTextEditor: editor })
  assert.deepEqual(list.map((c) => c.slug), ['services', 'case-studies', 'testimonials', 'posts', 'users', 'faqs', 'locations'])
  const posts = collection(list, 'posts')
  assert.deepEqual(posts.fields.map((f) => [f.name, f.type]), [['title', 'text'], ['author', 'relationship'], ['topics', 'relationship'], ['primaryTopic', 'relationship'],
    ['summary', 'textarea'], ['featuredImage', 'upload'], ['publishedAt', 'date'], ['layout', 'blocks']])
  assert.deepEqual([field(posts.fields, 'topics').relationTo, field(posts.fields, 'topics').hasMany, field(posts.fields, 'primaryTopic').hasMany], ['topics', true, undefined])
  assert.deepEqual(field(posts.fields, 'publishedAt').admin.date, { pickerAppearance: 'dayAndTime' })
  assert.deepEqual(field(posts.fields, 'layout').blocks.map((b) => b.slug), ['rich-text', 'media-text', 'gallery', 'call-to-action', 'faq'])
  const team = collection(list, 'team')
  assert.deepEqual(team.fields.map((f) => f.name), ['name', 'role', 'bio', 'photo', 'publicEmail', 'phone', 'socials', 'showOnWebsite', 'slug'])
  assert.equal(field(team.fields, team.custom.salt.userTick).defaultValue, false)
  assert.equal(field(team.fields, 'publicEmail').required, undefined)
  assert.deepEqual([field(posts.fields, 'author').relationTo, field(posts.fields, 'author').filterOptions], ['users', undefined])
  const hours = field(collection(list, 'locations').fields, 'hours.open')
  assert.deepEqual([hours.type, hours.custom.salt.format], ['text', 'time'])
  // Credit remains a native-user relationship even without the logical team source.
  const alone = toPayloadCollections({ icons, richTextEditor: editor, sources: { posts: {} } })
  assert.deepEqual([alone.map((c) => c.slug), field(alone[0].fields, 'author').relationTo, alone[0].custom.salt.leftOut], [['posts'], 'users', undefined])
  const [renamed] = toPayloadCollections({ icons, richTextEditor: editor, usersSlug: 'accounts', sources: { posts: {} } })
  assert.equal(field(renamed.fields, 'author').relationTo, 'accounts')
})

test('ID-3944: a renamed collection field fails the collections drift check, naming both names', () => {
  const contract = loadContract()
  const snapshot = payloadCollectionsSnapshot({ icons, contract })
  assert.deepEqual(checkPayloadCollectionsSnapshot(snapshot, { icons, contract }), { ok: true, problems: [] })
  const renamed = structuredClone(contract)
  renamed.collections.services.fields.find((f) => f.name === 'priceFrom').name = 'price'
  const { ok, problems } = checkPayloadCollectionsSnapshot(snapshot, { icons, contract: renamed })
  assert.equal(ok, false)
  assert.ok(problems.includes('collections[services].fields[priceFrom] is in the snapshot and no longer generated'), problems.join('\n'))
  assert.ok(problems.includes('collections[services].fields[price] is generated and not in the snapshot'), problems.join('\n'))
  // A consumer's additions inside a post's section blocks are left out, as on a page's.
  const decorated = JSON.parse(snapshot)
  const rich = collection(decorated, 'posts').fields.find((f) => f.name === 'layout').blocks[0].fields[0]
  rich.admin = { ...rich.admin, components: { Field: 'x' } }
  assert.deepEqual(checkPayloadCollectionsSnapshot(JSON.stringify(decorated, null, 2) + '\n', { icons, contract }), { ok: true, problems: [] })
})

test('ID-3969: a target is under custom.salt, never a Payload setting, so nothing refuses it', () => {
  const [title, rows, photos, people] = toPayloadBlocks({ mediaSlug: 'assets', contract: probe([
    { name: 'title', type: 'text', label: 'Title', maxLength: 120, target: 60 },
    { name: 'rows', type: 'list', label: 'Rows', target: 6, fields: [{ name: 'text', type: 'text', label: 'Text' }] },
    { name: 'photos', type: 'image', label: 'Photos', many: true, target: 12 },
    { name: 'people', type: 'relationship', label: 'People', to: 'team', many: true, target: 4 },
  ]) })[0].fields
  assert.deepEqual(title, { name: 'title', type: 'text', label: 'Title', maxLength: 120, custom: { salt: { target: 60 } } })
  assert.deepEqual([rows.maxRows, rows.custom.salt.target], [undefined, 6])
  assert.deepEqual(photos, { name: 'photos', type: 'upload', label: 'Photos', relationTo: 'assets', hasMany: true, custom: { salt: { target: 12 } } })
  assert.deepEqual([people.type, people.maxRows, people.custom.salt], ['relationship', undefined, { target: 4, to: 'team' }])
})

test('ID-3969: every collection title, name and question has its target under custom.salt and no maxLength', () => {
  const list = toPayloadCollections({ icons, richTextEditor: editor })
  const titles = { services: [60, 120], 'case-studies': [60, 120], posts: [60, 120], locations: 120, faqs: 120, testimonials: 120, team: [60, 120] }
  const names = { faqs: 'question', testimonials: 'name', team: 'name' }
  for (const [source, target] of Object.entries(titles)) {
    const f = field(collection(list, source).fields, names[source] ?? 'title')
    assert.deepEqual([f.maxLength, f.custom.salt.target], [undefined, target], source)
  }
  const summary = field(collection(list, 'services').fields, 'summary')
  assert.deepEqual([summary.maxLength, summary.custom.salt.target], [undefined, 300])
  // A limit a page breaks without stays Payload's own.
  assert.equal(field(block(blocks(), 'tabs').fields, 'tabs').maxRows, 8)
})

// SC-035: clients and sectors are enabled independently and are off by default.
test('sc-035: clients and sectors are off by default and switch on independently', () => {
  const emit = (sources) => toPayloadCollections({ icons, richTextEditor: editor, sources })
  const combos = [
    ['off/off', undefined, []],
    ['on/on', { 'case-studies': {}, services: {}, clients: {}, sectors: {} }, ['clients', 'sectors']],
    ['on/off', { 'case-studies': {}, services: {}, clients: {} }, ['clients']],
    ['off/on', { 'case-studies': {}, services: {}, sectors: {} }, ['sectors']],
  ]
  for (const [combo, sources, on] of combos) {
    const list = emit(sources)
    const cs = list.find((c) => c.custom.salt.collection === 'case-studies')
    const relations = cs.fields.filter((f) => f.name.endsWith('Record')).map((f) => [f.name, f.relationTo, f.hasMany ?? false])
    assert.deepEqual(relations, on.map((s) => [s === 'clients' ? 'clientRecord' : 'sectorRecord', s, false]), combo)
    assert.ok(cs.fields.some((f) => f.name === 'client') && cs.fields.some((f) => f.name === 'sector'), `${combo}: the free text is always there`)
    assert.deepEqual(list.map((c) => c.slug).filter((s) => ['clients', 'sectors'].includes(s)), on, combo)
  }
  const [clients] = emit({ clients: {} })
  assert.deepEqual(clients.fields.map((f) => [f.name, f.type, f.required]), [['title', 'text', true]])
})

// The owner's ruling of 15/12/2026 on sectors: sector pages is a second switch under sectors, off
// by default. Off, a sector is its name alone and no showcase offers sectors, so a site that has
// sectors on today emits what it did; on, the sector carries its summary, intro and picture and a
// showcase may list sectors.
test('sector pages: off keeps sectors name-only and unlisted; on adds the fields and the source', () => {
  const sectorsOf = (sectors) => toPayloadCollections({ icons, richTextEditor: editor, sources: { 'case-studies': {}, services: {}, sectors }, collections: ['sectors'] })[0]
  const sourceOf = (sectors) => field(block(blocks({ sources: { 'case-studies': {}, services: {}, sectors } }), 'collection-showcase').fields, 'source').options.map((o) => o.value)
  assert.deepEqual(sectorsOf({}).fields.map((f) => f.name), ['title'])
  assert.deepEqual(sectorsOf({ pages: false }).fields.map((f) => f.name), ['title'])
  assert.deepEqual(sourceOf({}), ['services', 'case-studies'])
  const on = sectorsOf({ pages: true })
  assert.deepEqual(on.fields.map((f) => [f.name, f.type]), [['title', 'text'], ['summary', 'textarea'], ['intro', 'richText'], ['featuredImage', 'upload'], ['sections', 'blocks']])
  assert.ok(on.fields.every((f) => !('switch' in f)), 'the switch is the contract\'s, never a Payload key')
  assert.deepEqual(sourceOf({ pages: true }), ['services', 'case-studies', 'sectors'])
  // Without the sectors source there is nothing to list, whatever else is installed.
  assert.ok(!field(block(blocks({ sources: { services: {} } }), 'collection-showcase').fields, 'source').options.some((o) => o.value === 'sectors'))
  // The fields every other site emits are unchanged by the switch.
  const others = (sectors) => payloadCollectionsSnapshot({ icons, sources: { 'case-studies': {}, services: {}, sectors }, collections: ['case-studies', 'services'] })
  assert.equal(others({}), others({ pages: true }))
})
