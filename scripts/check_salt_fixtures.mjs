#!/usr/bin/env node
// The Salt contract's fixtures gate: run as `node scripts/check_salt_fixtures.mjs [package-dir]`.
//
// A fixture case is salt-contract/fixtures/<section>/<case>.json (the section's stored field
// values and the page context it renders in) and <case>.html (the default HTML both platforms
// must render for it, or an empty file for a case that renders nothing). The format is in
// salt-contract/README.md, "Fixtures". Four checks, each proved able to fail by
// check_salt_fixtures.test.mjs:
//
// 1. COVERAGE. Every section in contract/sections.json has a fixture set; every option of every
//    variant it declares is the value of at least one case; every section has a case that renders
//    nothing, unless its markup's zeroState says it is never empty; every section has a case on the
//    inverse band; and across all cases every tone, explicit dark tone, spacing and width is used.
// 2. INPUTS. Every case input validates against the section's contract/fields (and the shared
//    settings): known names only, types, options, required, maxLength, list and image limits, url
//    and anchor formats, rich-text elements, and references to the case's media, documents and
//    collections. Its context is well formed.
// 3. MARKUP. Every expected HTML validates against contract/markup, read generically: the section
//    wrapper (section.json) around the section's own tree with its variant applied, components
//    resolved from their own files, element order, optional and repeated elements, tags, exact
//    salt-* classes, required attributes and their values, no undeclared attribute, data
//    attributes. Then the rules no tree states: the naming heading is <anchor>__heading at the
//    plan's level and the wrapper is a section labelled by it (a div without one); nested headings
//    rank below it; every id is the anchor or <anchor>__<part> (SC-012), unique, and every
//    id reference resolves; every img has src, srcset, sizes, width and height, never picture or
//    source (SC-007); at most one img is the priority image, which is never lazy, every other img
//    is lazy, and the priority image is the one the plan and the markup's priorityMedia choose.
// 4. THE NORMALISER (normalise.mjs). It is idempotent on every expected HTML, and removing or
//    changing any one attribute of any element (outside icon artwork, which it drops by design:
//    what is inside an icon, and its fill and stroke) changes its output.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { CHROME, REQUIRED_FILES, fileKind } from '../salt-contract/conformance.mjs'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const dir = path.resolve(process.argv[2] ?? path.join(here, '..', 'salt-contract'))
const fails = []
const fail = (msg) => fails.push(msg)
const readJson = (p) => JSON.parse(readFileSync(path.join(dir, p), 'utf8'))
const { normalise, parse, CONTAINERS } = await import(pathToFileURL(path.join(dir, 'normalise.mjs')).href)
const { slotOf, sizesOf, sourcesOf, drawnSizes } = await import(pathToFileURL(path.join(here, 'salt_image_slots.mjs')).href)
const imageTable = existsSync(path.join(dir, 'contract/image-sizes.json')) ? readJson('contract/image-sizes.json') : null
const { containersFrom } = await import(pathToFileURL(path.join(here, 'salt_normalise_containers.mjs')).href)

const vocab = readJson('contract/sections.json')
const markup = new Map()
for (const f of readdirSync(path.join(dir, 'contract/markup')).filter((f) => f.endsWith('.json'))) {
  const doc = readJson(`contract/markup/${f}`)
  markup.set(doc.id, doc)
}
const settingsFile = readJson('contract/fields/_section-settings.json')
const iconContent = new Set(vocab.icons?.content ?? [])
const landmarks = new Set(markup.get('section')?.rules?.anchors?.reserved ?? [])

const arr = (x) => (x === undefined ? [] : Array.isArray(x) ? x : [x])
const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x)
const elementsOf = (el) => el.children.filter((c) => c.type === 'element')
const attr = (el, name) => el.attrs.find(([n]) => n === name)?.[1]
const hasAttr = (el, name) => el.attrs.some(([n]) => n === name)
const classesOf = (el) => (attr(el, 'class') ?? '').split(/[ \t\n\r\f]+/).filter(Boolean)
const describe = (el) => `<${el.name}${classesOf(el).length ? '.' + classesOf(el).join('.') : ''}>`
const descendants = (el) => elementsOf(el).flatMap((c) => [c, ...descendants(c)])

// ── Cases ─────────────────────────────────────────────────────────────────────────────────────
// A fixture set is a section's, the site chrome's (the header and footer components) or a page
// view's; its input names it under that kind's key (README, "Fixtures"). SC-018 requires the
// chrome and these views before 1.0.0, and SC-021 the case study view.
// The chrome components and the required views are the runner's lists, so the gate and the
// conformance run cannot disagree about what SC-018 requires.
// A chrome, view or page file's kind is the runner's (fileKind), so the two read it alike.
const kindOf = (id) => (vocab.sections.some((s) => s.id === id) ? 'section'
  : CHROME.includes(id) || (vocab.views ?? []).some((v) => v.id === id) ? fileKind(id) : null)
const fixturesDir = path.join(dir, 'fixtures')
const cases = []
if (existsSync(fixturesDir)) {
  for (const section of readdirSync(fixturesDir).sort()) {
    const sdir = path.join(fixturesDir, section)
    if (!statSync(sdir).isDirectory()) { fail(`fixtures/${section}: fixtures holds one directory per section`); continue }
    const files = readdirSync(sdir)
    const names = new Set(files.map((f) => f.replace(/\.(json|html)$/, '')))
    for (const name of [...names].sort()) {
      const at = `fixtures/${section}/${name}`
      if (!files.includes(`${name}.json`)) { fail(`${at}.html has no ${name}.json input`); continue }
      if (!files.includes(`${name}.html`)) { fail(`${at}.json has no ${name}.html expected output`); continue }
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) fail(`${at}: a case name is lower-case kebab, describing the state`)
      let input
      try { input = JSON.parse(readFileSync(path.join(sdir, `${name}.json`), 'utf8')) } catch (e) { fail(`${at}.json does not parse (${e.message})`); continue }
      cases.push({ section, kind: kindOf(section), name, at, input, html: readFileSync(path.join(sdir, `${name}.html`), 'utf8') })
    }
  }
}

// ── 2. Inputs against the fields ─────────────────────────────────────────────────────────────
// SC-009: text is filled when something visible is left after white space and zero-width
// characters go.
const filledText = (v) => typeof v === 'string' && v.replace(/[\s​-‍⁠﻿]/g, '') !== ''
// A paragraph may hold line breaks (ID-3966): `paragraph` offers br with p.
const RICH_TAGS = { paragraph: ['p', 'br'], bold: ['strong', 'b'], italic: ['em', 'i'], code: ['code'], link: ['a'],
  'unordered-list': ['ul', 'li'], 'ordered-list': ['ol', 'li'], blockquote: ['blockquote'], 'heading-2': ['h2'], 'heading-3': ['h3'], 'heading-4': ['h4'], 'heading-5': ['h5'], 'heading-6': ['h6'] }
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/

function filled(field, v) {
  if (v === undefined || v === null) return false
  switch (field.type) {
    case 'text': case 'textarea': return filledText(v)
    case 'rich-text': return typeof v === 'string' && filledText(v.replace(/<[^>]*>/g, ''))
    case 'image': return field.many ? Array.isArray(v) && v.length > 0 : typeof v === 'string' && v !== ''
    case 'link': return isObject(v) && (v.type === 'internal' ? Boolean(v.document) : Boolean(v.url))
    case 'list': return Array.isArray(v) && v.length > 0
    case 'relationship': return field.many ? Array.isArray(v) && v.length > 0 : Boolean(v)
    default: return true
  }
}

function checkFields(fields, obj, at, c) {
  if (!isObject(obj)) { fail(`${at} must be an object`); return }
  const byName = new Map(fields.map((f) => [f.name, f]))
  for (const k of Object.keys(obj)) if (!byName.has(k)) fail(`${at}.${k}: the fields contract has no field of that name`)
  for (const f of fields) {
    const v = obj[f.name]
    const p = `${at}.${f.name}`
    if (v === undefined) { if (f.required) fail(`${p} is required`); continue }
    if (f.required && !filled(f, v)) { fail(`${p} is required and is empty`); continue }
    checkValue(f, v, p, c, obj)
  }
}

function checkCount(n, f, p, what) {
  if (f.min !== undefined && n < f.min) fail(`${p} has ${n} ${what}; the field's min is ${f.min}`)
  if (f.max !== undefined && n > f.max) fail(`${p} has ${n} ${what}; the field's max is ${f.max}`)
}

function checkValue(f, v, p, c, siblings) {
  const { input } = c
  switch (f.type) {
    case 'text': case 'textarea':
      if (typeof v !== 'string') { fail(`${p} must be a string`); return }
      if (f.maxLength !== undefined) {
        // The limits rule counts Unicode code points, a CRLF line break as one (ID-3968).
        const n = [...v.replace(/\r\n/g, '\n')].length
        if (n > f.maxLength) fail(`${p} is ${n} characters; maxLength is ${f.maxLength}`)
      }
      if (f.format === 'url' && v && !/^(https?:\/\/|mailto:|tel:)/.test(v)) fail(`${p} must be an absolute http, https, mailto or tel address`)
      if (f.format === 'anchor' && v && !SLUG.test(v)) fail(`${p} must be a stored anchor slug (lower-case letters, digits, single hyphens)`)
      return
    case 'rich-text': {
      if (typeof v !== 'string') { fail(`${p} must be an HTML string (the fixtures' rich-text interchange form)`); return }
      const allowed = new Set(f.allowed.flatMap((k) => RICH_TAGS[k] ?? []))
      for (const el of descendants(parse(v))) {
        if (!allowed.has(el.name)) fail(`${p} uses <${el.name}>, which the field's allowed list does not offer`)
        if (el.name === 'a' && !/^(https?:\/\/|mailto:|tel:|\/)/.test(attr(el, 'href') ?? '')) fail(`${p} has a link that is not http, https, mailto, tel or a site path`)
      }
      return
    }
    case 'image': {
      const ids = f.many ? v : [v]
      if (f.many && !Array.isArray(v)) { fail(`${p} must be an array of media ids`); return }
      if (f.many) checkCount(v.length, f, p, 'images')
      for (const id of ids) if (typeof id !== 'string' || !isObject(input.media?.[id])) fail(`${p} names media ${JSON.stringify(id)}, which the case's media does not hold`)
      return
    }
    case 'link': {
      if (!isObject(v)) { fail(`${p} must be a link object`); return }
      for (const k of Object.keys(v)) if (!['label', 'type', 'document', 'url', 'newTab'].includes(k)) fail(`${p}.${k}: a link has label, type, document, url and newTab only`)
      if (!['internal', 'external'].includes(v.type)) fail(`${p}.type must be internal or external`)
      if (v.type === 'internal' && !isObject(input.documents?.[v.document])) fail(`${p}.document names ${JSON.stringify(v.document)}, which the case's documents do not hold`)
      if (v.type === 'external' && !/^(https?:\/\/|mailto:|tel:)/.test(v.url ?? '')) fail(`${p}.url must be an absolute http, https, mailto or tel address`)
      if (f.withLabel !== false && !filledText(v.label)) fail(`${p}.label is empty; this link carries its own text`)
      if (v.newTab !== undefined && typeof v.newTab !== 'boolean') fail(`${p}.newTab must be a boolean`)
      return
    }
    case 'select': {
      const options = f.optionsFrom === 'icons' ? iconContent : new Set(f.options.map((o) => o.value))
      if (!options.has(v)) fail(`${p} is ${JSON.stringify(v)}, not one of the field's options`)
      return
    }
    case 'boolean': if (typeof v !== 'boolean') fail(`${p} must be a boolean`); return
    case 'number':
      if (typeof v !== 'number' || !Number.isFinite(v)) { fail(`${p} must be a number`); return }
      if (f.min !== undefined && v < f.min) fail(`${p} is below the field's min`)
      if (f.max !== undefined && v > f.max) fail(`${p} is above the field's max`)
      return
    case 'list':
      if (!Array.isArray(v)) { fail(`${p} must be an array of rows`); return }
      checkCount(v.length, f, p, 'rows')
      v.forEach((row, i) => checkFields(f.fields, row, `${p}[${i}]`, c))
      return
    case 'group': checkFields(f.fields, v, p, c); return
    case 'relationship': {
      const ids = f.many ? v : [v]
      if (f.many && !Array.isArray(v)) { fail(`${p} must be an array of item ids`); return }
      for (const id of ids) if (!input.collections?.[f.to]?.some((item) => item.id === id)) fail(`${p} names ${JSON.stringify(id)}, not an item of the case's ${f.to} collection`)
      return
    }
    case 'collection-query': {
      if (!isObject(v)) { fail(`${p} must be a collection-query object`); return }
      for (const k of Object.keys(v)) if (!['mode', 'categories', 'items', 'order', 'count'].includes(k)) fail(`${p}.${k}: a collection query has mode, categories, items, order and count only`)
      const modes = f.modes ?? ['automatic', 'by-category', 'manual']
      if (v.mode !== undefined && !modes.includes(v.mode)) fail(`${p}.mode must be one of ${modes.join(', ')}`)
      if (v.order !== undefined && !['default', 'newest', 'title'].includes(v.order)) fail(`${p}.order must be default, newest or title`)
      const max = f.max ?? 24
      if (v.count !== undefined && !(Number.isInteger(v.count) && v.count >= 0 && v.count <= max)) fail(`${p}.count must be a whole number from 0 to ${max}`)
      const source = f.source ?? siblings[f.sourceField]
      if (!Array.isArray(input.collections?.[source])) fail(`${p}: the case's collections hold no ${source} items`)
      for (const id of v.items ?? []) if (!input.collections?.[source]?.some((item) => item.id === id)) fail(`${p}.items names ${JSON.stringify(id)}, not an item of ${source}`)
      return
    }
    default: fail(`${p}: unknown field type ${f.type}`)
  }
}

const CONTEXT_KEYS = ['headingLevel', 'headingRendered', 'priorityMedia', 'track', 'collapseTop', 'index', 'now', 'locale']
const INPUT_KEYS = ['$comment', 'section', 'summary', 'values', 'context', 'media', 'documents', 'collections', 'route', 'site']

function settingsFields(fieldsDoc) {
  const omit = new Set(fieldsDoc.shared?.omit ?? [])
  return settingsFile.fields.filter((f) => !omit.has(f.name))
    .map((f) => (fieldsDoc.shared?.defaults?.[f.name] !== undefined ? { ...f, default: fieldsDoc.shared.defaults[f.name] } : f))
}

// The site data a case may carry, by key. Each is read by the markup somewhere (labels.<name>,
// the arrow, the organisation's details, the logo and its height, the menus); a key outside the
// list is a typo or an undeclared shape, and is refused. logoHeight is the logo's drawn height in
// px (contract/image-sizes.json, the logo slot).
const SITE_KEYS = ['arrow', 'labels', 'collectionIndexes', 'acceptsEnquiries', 'organisation', 'contactForm', 'timezone', 'maps',
  'name', 'home', 'logo', 'logoHeight', 'header', 'footer', 'consent', 'themeToggle', 'displayPreferences', 'search', 'caseStudy']

// The WP Consent API's categories in its own order, and the API category each Salt category maps to
// (site-footer.json's consent ruling, SC-030).
const WP_CONSENT_API = ['functional', 'preferences', 'statistics', 'statistics-anonymous', 'marketing']
const SALT_CONSENT = { analytics: 'statistics', embeds: 'marketing', marketing: 'marketing', maps: 'marketing' }
// The API categories a box may name: only those some Salt category maps to. statistics-anonymous is
// written with the statistics box's verdict and never drawn; functional and preferences have no
// Salt category.
const CONSENT_BOXES = WP_CONSENT_API.filter((id) => Object.values(SALT_CONSENT).includes(id))

function checkSiteAndMedia(c) {
  const { input, at } = c
  if (input.site !== undefined && !isObject(input.site)) fail(`${at}.json: site must be an object`)
  for (const k of Object.keys(input.site ?? {})) if (!SITE_KEYS.includes(k)) fail(`${at}.json: site.${k} is not a declared site key (${SITE_KEYS.join(', ')})`)
  const h = input.site?.logoHeight
  if (h !== undefined && !(Number.isInteger(h) && h > 0)) fail(`${at}.json: site.logoHeight is the logo's drawn height, a whole number of px`)
  // The case study view's layout, set once by the site rather than stored per case study
  // (case-study.json): whether its header is a band, with the band's tones, and whether related
  // case studies are drawn after the article (ID-4468, off by default). The view has no
  // aside, so the site sets nothing about where its images go (SC-034).
  const cs = input.site?.caseStudy
  if (cs !== undefined) {
    const tones = settingsFile.fields.find((f) => f.name === 'tone').options.map((o) => o.value)
    const band = cs?.header === 'band'
    if (!(isObject(cs) && Object.keys(cs).every((k) => ['header', 'headerTone', 'headerToneDark', 'related'].includes(k)) &&
      (cs.related === undefined || typeof cs.related === 'boolean') &&
      ['plain', 'band'].includes(cs.header ?? 'plain') &&
      (band ? tones.includes(cs.headerTone) : cs.headerTone === undefined) &&
      (cs.headerToneDark === undefined || (band && tones.includes(cs.headerToneDark))))) {
      fail(`${at}.json: site.caseStudy is { header, headerTone, headerToneDark, related }: header plain or band; and with a band only, its tone and optionally its dark tone, each one of ${tones.join(', ')}; related true or false (ID-4468)`)
    }
  }
  // The consent mechanism the site has wired (site-footer.json, SC-030): its boxes, one per WP
  // Consent API category in use, in the API's order, each covering the Salt categories it sets.
  const consent = input.site?.consent
  if (consent !== undefined) {
    const cats = isObject(consent) && Array.isArray(consent.categories) ? consent.categories : null
    const ids = (cats ?? []).map((k) => k?.id)
    const covered = (cats ?? []).flatMap((k) => (Array.isArray(k?.covers) ? k.covers : []))
    if (!cats || cats.some((k) => !isObject(k) || !Array.isArray(k.covers) || k.covers.length === 0 || typeof k.label !== 'string' || typeof k.description !== 'string') ||
      ids.some((id) => !CONSENT_BOXES.includes(id)) || ids.some((id, i) => i > 0 && WP_CONSENT_API.indexOf(id) <= WP_CONSENT_API.indexOf(ids[i - 1])) ||
      covered.some((x) => SALT_CONSENT[x] === undefined) || new Set(covered).size !== covered.length ||
      (cats ?? []).some((k) => (k.covers ?? []).some((x) => SALT_CONSENT[x] !== k.id))) {
      fail(`${at}.json: site.consent.categories is one box per WP Consent API category in use, in the API's order, each one a Salt category maps to (${CONSENT_BOXES.join(', ')}; statistics-anonymous is written with statistics and never drawn), and may be empty: { id, covers, label, description }, id the API category and covers the Salt categories it sets, each in one box only and in the box its API category names (${Object.entries(SALT_CONSENT).map(([a, b]) => `${a} to ${b}`).join(', ')})`)
    }
  }
  for (const [id, m] of Object.entries(input.media ?? {})) {
    const p = `${at}.json media.${id}`
    // The record names the upload, never its sizes or srcset: those are the slot's (SC-016).
    for (const k of Object.keys(m)) if (!['url', 'width', 'height', 'alt', 'caption', 'focalPoint'].includes(k)) fail(`${p}.${k}: a media record holds url, width, height, alt, caption and focalPoint only; sizes and srcset come from contract/image-sizes.json`)
    if (typeof m.url !== 'string' || m.url.split('{width}').length !== 2 || typeof m.alt !== 'string') fail(`${p} needs a url holding {width} once, the template each listed width fills, and an alt string`)
    if (!(Number.isInteger(m.width) && m.width > 0 && Number.isInteger(m.height) && m.height > 0)) fail(`${p} needs whole-number width and height`)
  }
  for (const [source, items] of Object.entries(input.collections ?? {})) {
    if (!Array.isArray(items) || items.some((i) => !isObject(i) || typeof i.id !== 'string')) fail(`${at}.json collections.${source} must be a list of items with string ids`)
    // A case study's result is one stat string and a label (view-props/collection-showcase.json,
    // SC-025): never a value and a suffix, which is the stats section's shape.
    for (const [i, item] of (Array.isArray(items) ? items : []).entries()) {
      for (const [j, r] of (Array.isArray(item?.results) ? item.results : []).entries()) {
        if (!isObject(r) || typeof r.stat !== 'string' || typeof r.label !== 'string' || Object.keys(r).some((k) => k !== 'stat' && k !== 'label')) fail(`${at}.json collections.${source}[${i}].results[${j}] is a result: one stat string and a label, nothing else (view-props/collection-showcase.json)`)
      }
    }
  }
}

// A chrome or view case: no fields file (the header, footer and views read site settings and the
// document, not a section's fields), so its input is checked for shape, and its context says only
// what the page decides for it.
const OTHER_INPUT_KEYS = ['$comment', 'chrome', 'view', 'page', 'summary', 'context', 'media', 'documents', 'collections', 'route', 'site', 'document', 'state']
const OTHER_CONTEXT_KEYS = ['priorityMedia', 'locale', 'now', 'path']
// The states a case may carry, as the README's `state` row documents them (checked here, so the
// two cannot drift). Each says how the element it concerns is drawn, and nothing of any other.
const STATES = ['consentPanelOpen', 'drawerOpen', 'themeScheme']
// How a case draws the contact form: as a visitor first meets it, or in the form's own response.
const FORM_STATES = ['open', 'invalid', 'sent']
{
  const readme = path.join(dir, 'README.md')
  const row = existsSync(readme) ? readFileSync(readme, 'utf8').split('\n').find((l) => l.startsWith('| `state` |')) : undefined
  if (!existsSync(readme)) fail('README.md is missing, so the states a case may carry are documented nowhere')
  else if (row === undefined) fail('README.md: no `state` row in the fixtures\' input table')
  if (row !== undefined) {
    const documented = [...new Set([...row.matchAll(/`([a-z]+(?:[A-Z][a-z]*)+)`/g)].map((m) => m[1]))]
    for (const k of documented) if (!STATES.includes(k)) fail(`README.md documents the state ${k}, which the gate does not know`)
    for (const k of STATES) if (!documented.includes(k)) fail(`README.md's \`state\` row does not document ${k}, a state the gate knows`)
  }
}
function checkOtherInput(c) {
  const { input, at, section, kind } = c
  if (!isObject(input)) { fail(`${at}.json is not an object`); return false }
  for (const k of Object.keys(input)) if (!OTHER_INPUT_KEYS.includes(k) || (['chrome', 'view', 'page'].includes(k) && k !== kind)) fail(`${at}.json: unknown key ${k}`)
  if (input[kind] !== section) fail(`${at}.json: ${kind} is ${JSON.stringify(input[kind])}; its directory says ${section}`)
  if (!filledText(input.summary)) fail(`${at}.json: summary must say what the case shows`)
  const ctx = input.context
  if (!isObject(ctx)) { fail(`${at}.json: context is required`); return false }
  for (const k of Object.keys(ctx)) if (!OTHER_CONTEXT_KEYS.includes(k)) fail(`${at}.json: context.${k} is not a ${kind} context key (${OTHER_CONTEXT_KEYS.join(', ')})`)
  if ((kind === 'view' || kind === 'page') && typeof ctx.priorityMedia !== 'boolean') fail(`${at}.json: context.priorityMedia must say whether the plan grants this ${kind} the priority image`)
  if (kind === 'chrome' && ctx.priorityMedia !== undefined) fail(`${at}.json: the chrome never holds the priority image (section#priority-media), so its context has no priorityMedia`)
  if (ctx.locale !== undefined && !(typeof ctx.locale === 'string' && Intl.DateTimeFormat.supportedLocalesOf(ctx.locale).length)) fail(`${at}.json: context.locale must be a BCP 47 locale the platform knows, such as en-GB`)
  if (ctx.path !== undefined && !(typeof ctx.path === 'string' && ctx.path.startsWith('/'))) fail(`${at}.json: context.path is the page's path, starting with /`)
  if (input.state !== undefined && !isObject(input.state)) fail(`${at}.json: state is an object`)
  for (const k of Object.keys(isObject(input.state) ? input.state : {})) if (!STATES.includes(k)) fail(`${at}.json: state.${k} is not a documented state (${STATES.join(', ')})`)
  for (const k of ['consentPanelOpen', 'drawerOpen']) if (isObject(input.state) && k in input.state && typeof input.state[k] !== 'boolean') fail(`${at}.json: state.${k} is true or false; it is ${JSON.stringify(input.state[k])}`)
  if (input.state?.themeScheme !== undefined && !['light', 'dark'].includes(input.state.themeScheme)) fail(`${at}.json: state.themeScheme is light or dark, the scheme the platform knows when it renders`)
  // Rich text is given as stored in a view as in a section (SC-023): body headings are h2 to h6 at
  // most (ID-3950), and the view's base level decides what each is drawn as.
  if (kind === 'view') {
    const visit = (v, p) => {
      if (typeof v === 'string') {
        const outside = descendants(parse(v)).find((el) => el.name === 'h1')
        if (outside) fail(`${at}.json ${p} holds <${outside.name}>; rich text is given as stored, its headings h2 to h6, whatever level they are drawn at (SC-023)`)
      } else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) visit(x, `${p}.${k}`)
    }
    visit(input.document, 'document')
  }
  checkSiteAndMedia(c)
  c.anchor = null
  // A section nested in a view or a page is described by the case: document.listing (the archive's
  // listing) or document.sections (a page's, one section per case): its section id, settled anchor,
  // heading, data-track, index (from 0), heading level and shared settings, so its id, its heading,
  // its spacing style and its data attributes are fixed by the case, not guessed.
  if (input.document?.listing !== undefined && input.document?.sections !== undefined) fail(`${at}.json: document gives listing and sections; a case nests one section`)
  const sections = input.document?.sections
  if (sections !== undefined && !(Array.isArray(sections) && sections.length === 1)) fail(`${at}.json: document.sections lists the page's one section (a page case nests one)`)
  const [p, nested] = input.document?.listing !== undefined ? [`${at}.json document.listing`, { section: 'listing', ...input.document.listing }]
    : Array.isArray(sections) && sections.length === 1 ? [`${at}.json document.sections[0]`, sections[0]] : [null, undefined]
  if (nested !== undefined) {
    if (!isObject(nested)) { fail(`${p} must be an object`); return true }
    const keys = ['section', 'values', 'headingLevel', 'track', 'index']
    for (const k of Object.keys(nested)) if (!keys.includes(k) || (k === 'section' && input.document?.listing !== undefined && nested.section !== 'listing')) fail(`${p}.${k}: the nested section is described by ${(sections ? keys : keys.slice(1)).join(', ')}`)
    if (!vocab.sections.some((x) => x.id === nested.section)) { fail(`${p}.section is not a section in contract/sections.json`); return true }
    if (typeof nested.track !== 'string' || !new RegExp(`^${nested.section}-[1-9][0-9]*$`).test(nested.track)) fail(`${p}.track must be ${nested.section}-<n> (section#data-track)`)
    // The section cases' rules for index and track (section#data-track): the index is required,
    // a page's one section is its first, and the track counts no more sections than come up to it.
    if (!(Number.isInteger(nested.index) && nested.index >= 0)) fail(`${p}.index counts the page's sections from 0, and is required`)
    else {
      if (kind === 'page' && nested.index !== 0) fail(`${p}.index is ${nested.index}, but a page's one section is its first, index 0`)
      const n = Number(/-([1-9][0-9]*)$/.exec(nested.track ?? '')?.[1])
      if (n > nested.index + 1) fail(`${p}.track ${nested.track} counts ${n} ${nested.section} sections, but only ${nested.index + 1} come up to this one (index ${nested.index}, from 0)`)
    }
    // Its heading level is the plan's, derived: a page's one section is its first, with no heading
    // before it, so it claims the h1; a view's ranks under the view's h1 (section#single-h1).
    const level = kind === 'page' ? 1 : 2
    if (nested.headingLevel !== undefined && nested.headingLevel !== level) fail(`${p}.headingLevel is ${nested.headingLevel}, but ${kind === 'page' ? "the page's first section claims the h1" : "a view's section ranks under the view's h1, at 2"} (section#single-h1)`)
    // Its field values, as a section case's: checked against its own fields file, with its
    // settled anchor in values.settings.anchorId (review of #14, 1 and 5).
    const fieldsDoc = readJson(`contract/fields/${nested.section}.json`)
    const values = nested.values
    if (!isObject(values)) { fail(`${p}.values must be the nested section's field values`); return true }
    const { settings, ...own } = values
    checkFields(fieldsDoc.fields, own, `${p}.values`, c)
    if (!isObject(settings) || !SLUG.test(settings.anchorId ?? '') || landmarks.has(settings.anchorId)) fail(`${p}.values.settings.anchorId must be the nested section's settled anchor: a slug, not a landmark id`)
    if (isObject(settings)) checkFields(settingsFields(fieldsDoc), settings, `${p}.values.settings`, c)
    c.nested = { ...nested, headingLevel: level, fieldsDoc }
    c.values = values
    c.fieldsDoc = fieldsDoc
    c.sectionId = nested.section
    c.settings = settings ?? {}
    c.settingsDoc = fieldsDoc
    c.anchor = settings?.anchorId
    c.track = nested.track
    c.index = nested.index
    // A page's section is planned as any: the first (index 0) is granted the priority image. A
    // later one may hold it too, when none before it has a principal image (SC-026).
    if (kind === 'page' && nested.index === 0 && ctx.priorityMedia === false) {
      fail(`${at}.json: context.priorityMedia is false, but the page's section is its first (index 0), which the plan grants the priority image (section#priority-media)`)
    }
  }
  return true
}

function checkInput(c) {
  if (c.kind !== 'section') return checkOtherInput(c)
  const { input, at, section } = c
  if (!isObject(input)) { fail(`${at}.json is not an object`); return false }
  for (const k of Object.keys(input)) if (!INPUT_KEYS.includes(k)) fail(`${at}.json: unknown key ${k}`)
  if (input.section !== section) fail(`${at}.json: section is ${JSON.stringify(input.section)}; its directory says ${section}`)
  if (!filledText(input.summary)) fail(`${at}.json: summary must say what the case shows`)
  const ctx = input.context
  if (!isObject(ctx)) { fail(`${at}.json: context is required`); return false }
  for (const k of Object.keys(ctx)) if (!CONTEXT_KEYS.includes(k)) fail(`${at}.json: context.${k} is not a context key`)
  if (!(Number.isInteger(ctx.headingLevel) && ctx.headingLevel >= 1 && ctx.headingLevel <= 6)) fail(`${at}.json: context.headingLevel must be 1 to 6`)
  if (typeof ctx.priorityMedia !== 'boolean') fail(`${at}.json: context.priorityMedia must be a boolean`)
  if (typeof ctx.track !== 'string' || !new RegExp(`^${section}-[1-9][0-9]*(@.+)?$`).test(ctx.track)) fail(`${at}.json: context.track must be ${section}-<n> (section#data-track)`)
  if (ctx.collapseTop !== undefined && typeof ctx.collapseTop !== 'boolean') fail(`${at}.json: context.collapseTop must be a boolean`)
  if (!(Number.isInteger(ctx.index) && ctx.index >= 0)) fail(`${at}.json: context.index, the plan's index (view-props/_shared.json), counts the page's sections from 0`)
  if (ctx.headingRendered !== undefined && typeof ctx.headingRendered !== 'boolean') fail(`${at}.json: context.headingRendered must be a boolean`)
  // The context must describe a page that can exist.
  const n = Number(/-([1-9][0-9]*)(@.+)?$/.exec(ctx.track ?? '')?.[1])
  if (Number.isInteger(ctx.index) && n > ctx.index + 1) fail(`${at}.json: context.track ${ctx.track} counts ${n} ${section} sections, but only ${ctx.index + 1} sections come up to this one (index ${ctx.index}, from 0) (section#data-track)`)
  const level = ctx.headingRendered ? 2 : 1
  if (Number.isInteger(ctx.headingLevel) && ctx.headingLevel !== level) {
    fail(`${at}.json: context.headingLevel ${ctx.headingLevel} cannot be: ${ctx.headingRendered ? 'a heading rendered earlier, so this one is 2' : 'no heading rendered earlier (context.headingRendered), so this section claims the h1'} (section#single-h1)`)
  }
  // The priority image is the first section's that has one (SC-026): the plan grants it to the
  // first section (index 0), and a later section may hold it when none before it has an image.
  if (ctx.priorityMedia === false && ctx.index === 0) {
    fail(`${at}.json: context.priorityMedia is false for section 0; the plan grants the priority image to the first section (index 0), and to a later one only when none before it has a principal image (section#priority-media, SC-026)`)
  }
  if (ctx.locale !== undefined && !(typeof ctx.locale === 'string' && Intl.DateTimeFormat.supportedLocalesOf(ctx.locale).length)) fail(`${at}.json: context.locale must be a BCP 47 locale the platform knows, such as en-GB`)
  if (ctx.collapseTop === true && ctx.index === 0) fail(`${at}.json: context.collapseTop needs a section before it (section#adjacent-collapse)`)
  checkSiteAndMedia(c)
  let fieldsDoc
  try { fieldsDoc = readJson(`contract/fields/${section}.json`) } catch { fail(`${at}: no contract/fields/${section}.json`); return false }
  const values = input.values
  if (!isObject(values)) { fail(`${at}.json: values is required`); return false }
  const { settings, ...own } = values
  checkFields(fieldsDoc.fields, own, `${at}.json values`, c)
  if (!isObject(settings) || !SLUG.test(settings.anchorId ?? '') || landmarks.has(settings.anchorId)) {
    fail(`${at}.json: values.settings.anchorId must be set, a slug and not a landmark id, so the case's ids are known`)
    return false
  }
  if (isObject(settings)) checkFields(settingsFields(fieldsDoc), settings, `${at}.json values.settings`, c)
  c.fieldsDoc = fieldsDoc
  // The section wrapper's data, settled once: every reader of the wrapper (its tones, spacing,
  // background, track and anchor) reads these, for a section case and a view's nested section alike.
  c.values = values
  c.sectionId = section
  c.settings = settings
  c.settingsDoc = fieldsDoc
  c.anchor = settings?.anchorId
  c.track = ctx.track
  c.index = ctx.index
  return true
}

const effective = (c, field) => {
  const f = c.fieldsDoc?.fields.find((x) => x.name === field)
  return c.values?.[field] ?? f?.default
}
const effectiveSetting = (c, name) => (c.settingsDoc ? c.settings?.[name] ?? settingsFields(c.settingsDoc).find((f) => f.name === name)?.default : undefined)

// ── 3. Expected HTML against the markup ──────────────────────────────────────────────────────
const dataRules = (doc, role) => Object.fromEntries((doc?.dataAttributes ?? []).filter((d) => d.on === role).map((d) => [d.name,
  Array.isArray(d.values) ? { enum: d.values, ...(d.when ? { when: d.when } : {}) } : { value: d.values ?? '', ...(d.when ? { when: d.when } : {}) }]))

const clone = (x) => structuredClone(x)

function mapNodes(nodes, fn) {
  return nodes.flatMap((n) => {
    const out = fn(n)
    if (out === null) return []
    return [{ ...out, ...(out.children ? { children: mapNodes(out.children, fn) } : {}) }]
  })
}

function applyDiff(node, diff) {
  const out = { ...node }
  if (diff.element) out.element = diff.element
  if (diff.classes) out.classes = diff.classes
  if (diff.attributes) out.attributes = { ...(node.attributes ?? {}), ...diff.attributes }
  return out
}

// A variant option, applied to a tree: only what differs, by role (markup.schema.json).
function applyOption(root, elements, option) {
  let r = option.root ? applyDiff(root, option.root) : root
  let els = option.tree ? clone(option.tree) : elements
  els = mapNodes(els, (n) => {
    if (option.replace?.[n.role]) return clone(option.replace[n.role])
    const d = option.elements?.[n.role]
    if (!d) return n
    return d.absent ? null : applyDiff(n, d)
  })
  if (option.elements?.root) r = applyDiff(r, option.elements.root)
  return { root: r, elements: els }
}

// A spec is { role, optional, repeat, alts: [{ tags, classes, attrs, children, doc, componentId }] }.
// A component with variants of its own (the card's style) offers one alternative per option; the
// section's own variant is chosen by the case's value.
// Attributes with where each came from, so a `when` can be looked up as <file>:<role>:<name>.
function withSources(sources) {
  const attrs = {}
  const from = {}
  for (const [id, role, a] of sources) {
    for (const [name, rule] of Object.entries(a ?? {})) { attrs[name] = rule; from[name.toLowerCase()] = `${id}:${role}:${name.toLowerCase()}` }
  }
  return { attrs, from }
}

// The case whose section a view or page nests (document.listing or document.sections): the
// generic section wrapper's block is read as that section's own tree, its variant chosen and its
// conditions answered by its own values (review of #14, 5).
let nestedCase = null

/** A section's own root and elements, with each variant the case's values choose applied. */
function sectionTree(c) {
  const doc = markup.get(c.sectionId)
  let { root } = doc
  let elements = doc.elements ?? []
  for (const v of doc.variants ?? []) {
    const option = v.options[effective(c, v.field)]
    if (option) ({ root, elements } = applyOption(root, elements, option))
  }
  return { doc, root, elements }
}

function expand(nodes, doc) {
  return nodes.flatMap((n) => {
    if (n.component) {
      let comp = markup.get(n.component)
      if (comp?.id === 'section' && nestedCase) {
        const { doc: own, root, elements } = sectionTree(nestedCase)
        comp = { ...comp, elements: mapNodes(comp.elements, (b) => (b.role !== 'block' ? b : {
          role: 'block',
          element: root.element,
          classes: [...new Set([...(b.classes ?? []), ...(root.classes ?? [])])],
          children: elements,
          attributes: b.attributes,
          extraAttrs: { ...dataRules(own, 'root'), ...(root.attributes ?? {}) },
          extraId: own.id,
          childDoc: own,
        })) }
      }
      if (!comp) { fail(`markup: ${doc.id} uses component ${n.component}, which has no markup`); return [] }
      if (comp.fragment) {
        return expand(comp.elements.map((e) => (n.optional ? { ...e, optional: true } : e)), comp)
      }
      const options = comp.variants?.length ? comp.variants.flatMap((v) => Object.values(v.options)) : [{}]
      const alts = options.map((o) => {
        const { root, elements } = applyOption(comp.root, comp.elements ?? [], o)
        const own = elements.length > 0
        return {
          tags: arr(n.element ?? root.element),
          classes: [...(root.classes ?? []), ...(n.classes ?? [])],
          ...withSources([[comp.id, 'root', root.attributes], [comp.id, 'root', dataRules(comp, 'root')],
            [doc.id, n.role, dataRules(doc, n.role)], [doc.id, n.role, n.attributes], [n.extraId, 'root', n.extraAttrs]]),
          children: own ? elements : n.children ?? null,
          doc: own ? comp : doc,
          componentId: comp.id,
          text: n.text ?? root.text,
        }
      })
      return [{ role: n.role, optional: n.optional, repeat: n.repeat, alts }]
    }
    // A plain img node (the section background) is still an image as media.json draws it:
    // section#priority-media holds every image, the background included, to its rules.
    const media = arr(n.element).includes('img') ? markup.get('media')?.root.attributes ?? {} : {}
    return [{
      role: n.role,
      optional: n.optional,
      repeat: n.repeat,
      alts: [{
        tags: arr(n.element),
        classes: n.classes ?? [],
        ...withSources([['media', 'root', media], [doc.id, n.role, dataRules(doc, n.role)], [doc.id, n.role, n.attributes], [n.extraId, 'root', n.extraAttrs]]),
        children: n.children ?? null,
        doc: n.childDoc ?? doc,
        text: n.text,
      }],
    }]
  })
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// Placeholders the case fixes, from the wrapper's settled data (a section case, or a view's
// nested section); any other <placeholder> matches any text. A chrome case, or a view nesting no
// section, fixes none.
const placeholders = (c) => (c.anchor == null ? {} : {
  '<anchor>': c.anchor,
  ...(c.index !== undefined ? { '<section index>': String(c.index) } : {}),
})

// A label the markup draws (from:labels.<name>, with the placeholders it may hold listed after it,
// README "Labels"): the site's label, every listed placeholder standing for any text and the rest
// compared as written, so an unknown {placeholder} and a label with none are drawn exactly as
// given and nothing is appended. Labels live under site.labels, or under the consent and display
// preferences' own labels. true when the template is no label or the case gives no such label.
// Where the case gives a placeholder's value (labelValues), it stands for exactly that value, so a
// label with the wrong number or name fails; {kind} is the platform's word, so stays any text.
const LABEL = /^from:labels\.([A-Za-z]+)(?: \(([^()]*)\))?$/
function labelValues(name, c, el) {
  const doc = c.input.document ?? {}
  const num = (v) => (typeof v === 'number' ? String(v) : undefined)
  if (name === 'page' && el) return { '{n}': textOf(el) }
  if (name === 'slide' && el) {
    // {n} is the slide's position from 1 and {N} the slides in its track (carousel-track.json).
    const slide = c.parents.get(el)
    const track = slide && c.parents.get(slide)
    if (track && classesOf(slide).includes('salt-carousel__slide')) {
      const slides = elementsOf(track).filter((e) => classesOf(e).includes('salt-carousel__slide'))
      return { '{n}': String(slides.indexOf(slide) + 1), '{N}': String(slides.length) }
    }
  }
  if (name === 'byline') return { '{name}': doc.author?.name }
  if (name === 'readTime') return { '{n}': num(doc.readingMinutes) }
  if (name === 'results') return { '{n}': num(doc.count), '{q}': doc.query }
  if (name === 'noResults') return { '{q}': doc.query }
  if (name === 'directions' && el) {
    // The office's name, drawn as salt-locations__name in the office's own summary or card.
    for (let a = c.parents.get(el); a; a = c.parents.get(a)) {
      const own = descendants(a).find((e) => classesOf(e).includes('salt-locations__name'))
      if (own) return { '{name}': textOf(own) }
    }
  }
  return {}
}
function labelMatch(tpl, value, c, el) {
  const m = LABEL.exec(tpl)
  if (!m) return true
  const site = c.input.site ?? {}
  const given = [site.labels, site.consent?.labels, site.displayPreferences?.labels].map((l) => l?.[m[1]]).filter((v) => typeof v === 'string')
  if (!given.length) return true
  const listed = (m[2] ?? '').split(',').map((x) => x.trim()).filter(Boolean)
  const known = labelValues(m[1], c, el)
  const part = (p) => (!listed.includes(p) ? escapeRe(p) : typeof known[p] === 'string' ? escapeRe(known[p].replace(/\s+/g, ' ').trim()) : '.+?')
  const shape = (label) => new RegExp(`^${label.split(/(\{[A-Za-z]+\})/).map(part).join('')}$`)
  const text = value.replace(/\s+/g, ' ').trim()
  return given.some((label) => shape(label.replace(/\s+/g, ' ').trim()).test(text))
}

function templateMatch(tpl, value, name, c, el) {
  if (tpl.startsWith('from:')) return labelMatch(tpl, value, c, el)
  const canon = (x) => x
  const known = placeholders(c)
  const re = canon(tpl).split(/(<[^<>]+>)/).map((part) => {
    if (known[part] !== undefined) return escapeRe(known[part])
    if (/^<[^<>]+>$/.test(part)) return '.+?'
    return escapeRe(part)
  }).join('')
  return new RegExp(`^${re}$`).test(canon(value))
}

// The `when` conditions a case can answer, by <file>:<role>:<attribute>. Each returns true (the
// attribute must be drawn), false (it must not be) or undefined (the case cannot say). Every other
// `when` in the markup is prose about state the case does not carry; the gate leaves those
// attributes optional.
const textOf = (el) => el.children.map((x) => (x.type === 'text' ? x.value : textOf(x))).join('').replace(/\s+/g, ' ').trim()
const isImage = (c, id) => typeof id === 'string' && isObject(c.input.media?.[id])
const background = (c) => isImage(c, c.settings?.backgroundImage?.image)
// A safe link is relative or http, https, mailto or tel, as isSafeHref allows, after the whitespace
// and control characters a browser strips.
const safeHref = (v) => {
  if (typeof v !== 'string' || v === '') return false
  const m = /^([a-z][a-z0-9+.-]*):/i.exec(v.replace(/[\u0000-\u0020]/g, ''))
  return !m || ['http', 'https', 'mailto', 'tel'].includes(m[1].toLowerCase())
}
const scrimOn = (c) => background(c) && c.settings.backgroundImage.scrim !== false
// The stored link a drawn button stands for, found by its label.
// A button's own words: its text without the site's arrow, which is decoration.
const labelOf = (el) => el.children.map((x) => (x.type === 'text' ? x.value : classesOf(x).includes('salt-arrow') ? '' : labelOf(x))).join('').replace(/\s+/g, ' ').trim()
function linkFor(c, el) {
  const label = labelOf(el)
  const found = []
  const walk = (v) => {
    if (Array.isArray(v)) { v.forEach(walk); return }
    if (!isObject(v)) return
    if (typeof v.type === 'string' && ['internal', 'external'].includes(v.type) && v.label === label) found.push(v)
    Object.values(v).forEach(walk)
  }
  walk(c.values)
  return found.length === 1 ? found[0] : undefined
}
const newTab = (c, el) => { const link = linkFor(c, el); return link ? link.newTab === true : undefined }
// A button row's stored style (a list of { link, style } rows: the hero's, the call to action's, a
// media-text row's), or that list field's default, found by the button's label.
function buttonStyle(c, el) {
  const label = labelOf(el)
  const found = []
  const walk = (fields, v) => {
    if (!Array.isArray(fields)) return
    for (const f of fields) {
      const value = v?.[f.name]
      if (f.type === 'list' && Array.isArray(value)) {
        const style = f.fields.find((x) => x.name === 'style' && x.type === 'select')
        const hasLink = f.fields.some((x) => x.name === 'link' && x.type === 'link')
        for (const row of value) {
          if (style && hasLink && row?.link?.label === label) found.push(row.style ?? style.default)
          walk(f.fields, row)
        }
      } else if (f.type === 'group' && isObject(value)) walk(f.fields, value)
    }
  }
  walk(c.fieldsDoc?.fields, c.values)
  return found.length === 1 ? found[0] : undefined
}
const currentPage = (c, el) => (c.input.route?.pagination ? textOf(el) === String(c.input.route.pagination.current) : undefined)
// The tabs section: how many panels render, and whether they are tabbed (tab-set.json: more than
// one panel and a name, the heading or else the label).
const panelsOf = (c) => (c.values?.tabs ?? []).filter((t) => filledText(t.label)).length
const tabbed = (c) => (c.sectionId === 'tabs' ? panelsOf(c) > 1 && (filledText(c.values.heading) || filledText(c.values.label)) : undefined)
// The page window pagination.json fixes: the first, the last, and the current page with one
// neighbour each side; a run left out is one gap (null), and a one-page gap is drawn as the page.
function pageWindow(current, total) {
  const offered = (n) => n === 1 || n === total || Math.abs(n - current) <= 1
  const shown = []
  let previous = 0
  for (let n = 1; n <= total; n++) {
    if (!offered(n) && !(offered(n - 1) && offered(n + 1))) continue
    if (n - previous > 1) shown.push(null)
    shown.push(n)
    previous = n
  }
  return shown
}
// section#display-forms: a written phone number as its tel: href, or null when it draws no link.
function telHref(shown) {
  if (!/^\+?[0-9 ().-]+$/.test(shown)) return null
  if (/[()]/.test(shown) && !/^(?:\+[0-9]+)?[ .-]*\([0-9 ]+\)[ .-]*[0-9][^()]*$/.test(shown)) return null
  const international = shown.startsWith('+')
  const written = (international ? shown.replace('(0)', '') : shown).replace(/[^0-9]/g, '')
  const digits = international && written.startsWith('440') ? `44${written.slice(3)}` : written
  if (digits === '' || digits.length > 15) return null
  return `tel:${international ? '+' : ''}${digits}`
}
const isButton = (c, el) => el.name === 'button'
const isSpan = (c, el) => el.name === 'span'
// A header menu item's mega layout (site-header.json): the entry whose label its link reads, when it
// is set and has children, by the number of them; null when it draws none; undefined when the case
// cannot say (no single entry has that label).
function megaLayout(c, li) {
  const link = elementsOf(li).find((k) => classesOf(k).includes('salt-nav__link'))
  const entries = (c.input.site?.header?.menu ?? []).filter((m) => link && m?.label === textOf(link))
  if (entries.length !== 1) return undefined
  const n = Array.isArray(entries[0].children) ? entries[0].children.length : 0
  if (entries[0].mega !== true || n === 0) return null
  return n <= 2 ? 'cards' : n <= 4 ? 'grid' : 'rows'
}
const columnTitled = (c, el) => elementsOf(c.parents.get(el) ?? { children: [] }).some((k) => classesOf(k).includes('salt-footer__title'))
// The showcase's filter (ID-4468): on only when filter is sectors or services, the layout is grid
// or list (a value kept under featured is not on), and the case studies the query selects carry two
// or more of its terms (review of #44, F4). A case study's terms are its sector (its sectorRecord, given as
// the sector's id) or its services (their ids), each resolved in the case's own collection of that
// source, in that collection's stored order. null when the filter is not on.
function sectorIds(item) {
  return Array.isArray(item.sectors) ? item.sectors : typeof item.sector === 'string' ? [item.sector] : []
}

function termsOf(c, item, kind) {
  const ids = kind === 'sectors' ? sectorIds(item) : arr(item.services)
  return (c.input.collections?.[kind] ?? []).filter((t) => ids.includes(t.id))
}
function showcaseFilter(c) {
  if (c.sectionId !== 'collection-showcase' || effective(c, 'source') !== 'case-studies') return null
  const kind = effective(c, 'filter')
  if (!['sectors', 'services'].includes(kind) || !['grid', 'list'].includes(effective(c, 'layout'))) return null
  const carried = new Set((c.input.collections?.['case-studies'] ?? []).flatMap((item) => termsOf(c, item, kind).map((t) => t.id)))
  const terms = (c.input.collections?.[kind] ?? []).filter((t) => carried.has(t.id))
  return terms.length >= 2 ? { kind, terms } : null
}
const WHEN = {
  'collection-showcase:list:data-card-style': (c) => !['standard', undefined].includes(effective(c, 'cardStyle')),
  'collection-showcase:root:data-filter': (c) => c.sectionId === 'collection-showcase' && showcaseFilter(c) !== null,
  'collection-showcase:item:data-terms': (c) => c.sectionId === 'collection-showcase' && showcaseFilter(c) !== null,
  // SC-019: the submenu toggle and the theme toggle are a span before script and a button after;
  // each form carries its own attributes.
  'site-header:toggle:type': isButton,
  'site-header:toggle:aria-hidden': isSpan,
  'site-header:theme-toggle:type': isButton,
  'site-header:theme-toggle:aria-pressed': isButton,
  'site-header:theme-toggle:aria-label': isButton,
  'site-header:theme-toggle:aria-hidden': isSpan,
  'site-footer:theme-toggle:type': isButton,
  'site-footer:theme-toggle:aria-pressed': isButton,
  'site-footer:theme-toggle:aria-label': isButton,
  'site-footer:theme-toggle:aria-hidden': isSpan,
  'site-header:phone-icon:data-size': () => false,
  // A mega menu's layout is drawn exactly when the entry is set and has children.
  'site-header:item:data-mega': (c, el) => { const l = megaLayout(c, el); return l === undefined ? undefined : l !== null },
  // SC-024: the consent control is aria-disabled until script hydrates it, which the open consent
  // panel alone shows. No other state says anything of this control.
  'site-footer:consent-control:aria-disabled': (c) => c.input.state?.consentPanelOpen !== true,
  'search-form:input:value': (c) => filledText(c.input.document?.query),
  'site-footer:links:aria-label': (c, el) => !columnTitled(c, el),
  'site-footer:links:aria-labelledby': columnTitled,
  'section:root:data-media': (c) => background(c),
  // A drawn background always has a fit (media.json), and a position unless it is the focal point
  // of an image that stores none (section#background-position).
  'section:background:data-fit': (c) => background(c),
  'section:background:data-focal-x': (c) => (background(c) ? backgroundAt(c) !== null : undefined),
  'section:background:data-focal-y': (c) => (background(c) ? backgroundAt(c) !== null : undefined),
  'section:root:data-divider': (c) => effectiveSetting(c, 'divider') === true,
  'section:root:data-collapse-top': (c) => c.input.context.collapseTop === true,
  'hero:root:data-media-side': (c) => effective(c, 'variant') === 'split' && isImage(c, c.values.image),
  'hero:root:data-align': (c) => effective(c, 'variant') === 'minimal',
  'button:root:target': newTab,
  'button:root:rel': newTab,
  'pagination:page-link:aria-current': currentPage,
  'pagination:page-first-link:aria-current': currentPage,
  'pagination:page-last-link:aria-current': currentPage,
  'tab-set:root:data-tabbed': tabbed,
  'contact-form:input:type': (c, el) => el.name === 'input',
  'contact-form:input:rows': (c, el) => el.name === 'textarea',
  'contact-form:input:autocomplete': (c, el) => ['name', 'email', 'phone'].includes(attr(el, 'name')),
  'tab-set:panel:role': tabbed,
  'tab-set:panel:aria-labelledby': tabbed,
  'tab-set:panel:tabindex': tabbed,
  'tab-set:input:checked': (c, el) => /__tab-1$/.test(attr(el, 'id') ?? ''),
  // A row draws its side only when it has both an image and words.
  'media-text:row:data-media-side': (c, el) => {
    const kids = elementsOf(el).flatMap(classesOf)
    return kids.includes('salt-media-text__media') && kids.includes('salt-media-text__body')
  },
}

// Values the case fixes exactly, where the markup's rule allows a range (from:, an enum), by
// <file>:<role>:<attribute>: the plan's values from the context, the wrapper's from the settings,
// and the media-text sides.
const darkTone = (c) => { const v = effectiveSetting(c, 'toneDark'); return v === 'auto' ? effectiveSetting(c, 'tone') : v }
const groupName = { faq: 'faq', 'collection-showcase': 'showcase' }
const parentOf = (c, el) => c.parents?.get(el)
function rowSide(c, el) {
  const rows = elementsOf(parentOf(c, el) ?? { children: [] })
  const k = rows.indexOf(el)
  if (effective(c, 'mode') === 'alternating') return k % 2 === 0 ? 'left' : 'right'
  // Single: the stored side of the k-th row that renders.
  const fields = c.fieldsDoc.fields.find((f) => f.name === 'rows').fields
  const byName = new Map(fields.map((f) => [f.name, f]))
  const shown = (c.values.rows ?? []).filter((r) => ['image', 'heading', 'content', 'buttons'].some((n) => n === 'image' ? isImage(c, r.image) : filled(byName.get(n), r[n])))
  const row = shown[k]
  return row ? row.mediaSide ?? byName.get('mediaSide').default : undefined
}
// The background's position as section#background-position writes it: [x, y] in per cent, each a
// step of 5, from a named position or the image's stored focal point (each axis snapped to the
// nearest step, halves up), or null for the focal point of an image that stores none.
const NAMED = { 'top-left': [0, 0], top: [50, 0], 'top-right': [100, 0], left: [0, 50], centre: [50, 50], right: [100, 50],
  'bottom-left': [0, 100], bottom: [50, 100], 'bottom-right': [100, 100] }
const snap5 = (v) => Math.min(100, Math.max(0, 5 * Math.floor(v / 5 + 0.5)))
function backgroundAt(c) {
  const bg = c.settings?.backgroundImage ?? {}
  const position = bg.position ?? 'focal-point'
  if (position !== 'focal-point') return NAMED[position]
  const focal = c.input.media?.[bg.image]?.focalPoint
  return focal ? [snap5(focal.x), snap5(focal.y)] : null
}
// A data attribute that mirrors one of the section's fields carries that field's value.
const field = (name) => (c) => { const v = effective(c, name); return v === undefined ? undefined : String(v) }
const VALUE = {
  'button:root:data-style': buttonStyle,
  // pricing.json: a plan's call to action is primary when the plan is featured, secondary otherwise.
  'pricing:action:data-style': (c, el) => {
    const plan = (c.values?.plans ?? []).filter((p) => p.cta?.label === labelOf(el))
    return plan.length === 1 ? (plan[0].featured ? 'primary' : 'secondary') : undefined
  },
  'hero:root:data-align': field('alignment'),
  'hero:root:data-media-side': field('mediaSide'),
  'rich-text:root:data-align': field('alignment'),
  'features:list:data-columns': field('columns'),
  'stats:list:data-columns': field('columns'),
  'logos:list:data-columns': field('columns'),
  'logos:list:data-greyscale': field('greyscale'),
  'gallery:list:data-columns': field('columns'),
  'collection-showcase:root:data-source': field('source'),
  'collection-showcase:list:data-columns': field('columns'),
  // The card style (ID-4468): standard, the default, writes no attribute.
  'collection-showcase:list:data-card-style': (c) => { const v = effective(c, 'cardStyle'); return v && v !== 'standard' ? v : undefined },
  'collection-showcase:root:data-filter': (c) => (showcaseFilter(c) ? effective(c, 'filter') : undefined),
  'carousel:root:data-source': field('source'),
  'search-form:input:value': (c) => c.input.document?.query,
  // The layout follows the number of links: cards for one or two, grid for three or four, rows beyond.
  'site-header:item:data-mega': (c, el) => megaLayout(c, el) ?? undefined,
  // An untitled column's list takes the footer navigation's name.
  'site-footer:links:aria-label': (c, el) => { for (let p = c.parents.get(el); p; p = c.parents.get(p)) if (p.name === 'nav') return attr(p, 'aria-label') },
  'section:background:data-fit': (c) => c.settings?.backgroundImage?.fit ?? 'cover',
  'section:background:data-focal-x': (c) => (backgroundAt(c) ? String(backgroundAt(c)[0]) : undefined),
  'section:background:data-focal-y': (c) => (backgroundAt(c) ? String(backgroundAt(c)[1]) : undefined),
  'section:scrim:data-strength': (c) => c.settings?.backgroundImage?.scrimStrength ?? 'strong',
  'section:root:data-track': (c) => c.track,
  'section:root:data-tone': (c) => effectiveSetting(c, 'tone'),
  'section:root:data-tone-dark': darkTone,
  'section:root:data-spacing': (c) => effectiveSetting(c, 'spacing'),
  'section:root:data-width': (c) => effectiveSetting(c, 'width'),
  // The case study's header band takes its tones from the site, the dark one falling back to the
  // tone as a section's auto does (case-study.json, SC-021).
  'case-study:header:data-tone': (c) => c.input.site?.caseStudy?.headerTone,
  'case-study:header:data-tone-dark': (c) => c.input.site?.caseStudy?.headerToneDark ?? c.input.site?.caseStudy?.headerTone,
  // The section's own id and index, settled for a section case and a nested section alike.
  'accordion:item:name': (c) => (groupName[c.sectionId] && c.index !== undefined ? `${groupName[c.sectionId]}-${c.index}` : undefined),
  'media-text:row:data-media-side': rowSide,
  // A contact field's type and autocomplete follow its name (contact-form.json, SC-016).
  'contact-form:input:type': (c, el) => ({ name: 'text', email: 'email', phone: 'tel' })[attr(el, 'name')],
  'contact-form:input:autocomplete': (c, el) => ({ name: 'name', email: 'email', phone: 'tel' })[attr(el, 'name')],
}

function checkAttrs(alt, el, c) {
  const { anchor } = c
  const problems = []
  // The parser lower-cases names, as HTML does; the markup writes SVG's viewBox in its own case.
  const rules = Object.fromEntries(Object.entries(alt.attrs).map(([n, r]) => [n.toLowerCase(), r]))
  for (const [name, value] of el.attrs) {
    if (name === 'class') continue
    const rule = rules[name]
    if (rule === undefined) { problems.push(`${describe(el)} carries ${name}, which the markup does not declare`); continue }
    // Where the case fixes the value exactly, that is the test, and the template's shape is not.
    const want = VALUE[alt.from?.[name]]?.(c, el)
    if (typeof want === 'string') {
      if (value !== want) problems.push(`${describe(el)} ${name}="${value}" disagrees with the case, which gives ${JSON.stringify(want)}`)
      continue
    }
    if (typeof rule === 'string') { if (!templateMatch(rule, value, name, c, el)) problems.push(`${describe(el)} ${name}="${value}" is not ${JSON.stringify(rule)}`); continue }
    if (rule.enum) { if (!rule.enum.includes(value)) problems.push(`${describe(el)} ${name}="${value}" is not one of ${rule.enum.join(', ')}`); continue }
    if (!templateMatch(rule.value, value, name, c, el)) problems.push(`${describe(el)} ${name}="${value}" is not ${JSON.stringify(rule.value)}`)
  }
  for (const [name, rule] of Object.entries(rules)) {
    if (typeof rule === 'string' || rule.when === undefined) {
      if (!hasAttr(el, name)) problems.push(`${describe(el)} lacks ${name}, which the markup requires`)
      continue
    }
    // A conditional attribute: required where its condition holds, refused where it does not,
    // whenever the condition can be read from the case.
    const holds = WHEN[alt.from?.[name]]?.(c, el)
    if (holds === true && !hasAttr(el, name)) problems.push(`${describe(el)} lacks ${name}, which the markup requires when ${rule.when}`)
    if (holds === false && hasAttr(el, name)) problems.push(`${describe(el)} carries ${name}, which the markup draws only when ${rule.when}`)
  }
  const want = [...alt.classes].sort().join(' ')
  const got = [...new Set(classesOf(el))].sort().join(' ')
  if (want !== got) problems.push(`${describe(el)} has classes "${got}"; the markup gives "${want}"`)
  return problems
}

function matcher(c) {
  // The most telling failure: the furthest element in document order the match reached, then a
  // problem with the element itself over a wrong tag over a gap in the sequence.
  let best = { rank: [-1], msg: 'no element matched' }
  const note = (rank, msg) => {
    for (let k = 0; k < rank.length; k++) {
      if (rank[k] > (best.rank[k] ?? -1)) { best = { rank, msg }; return }
      if (rank[k] < (best.rank[k] ?? -1)) return
    }
    // A tie keeps the first: the markup's own element for that place was tried before the rest.
  }
  const memo = new Map()
  const orders = new Map()
  const order = (el) => {
    if (!el) return -1
    if (!orders.size) [c.root, ...descendants(c.root)].forEach((e, i) => orders.set(e, i))
    return orders.get(el) ?? -1
  }

  // Returns the role bindings of the subtree, or null.
  function one(spec, el, depth, index, where) {
    let byEl = memo.get(el)
    if (!byEl) memo.set(el, (byEl = new Map()))
    if (byEl.has(spec)) return byEl.get(spec)
    // A subtree that matches in the end leaves no failure behind: what it tried on the way is
    // not why the whole failed.
    const before = best
    let result = null
    for (const alt of spec.alts) {
      if (!alt.tags.includes(el.name)) { note([order(el), 1], `${where}: ${describe(el)} where the markup has ${spec.role} (${alt.tags.join(' or ')})`); continue }
      const problems = checkAttrs(alt, el, c)
      // A label drawn as text is the site's label, its listed placeholders replaced (README "Labels").
      if (typeof alt.text === 'string' && !labelMatch(alt.text, labelOf(el), c, el)) problems.push(`${describe(el)} reads "${labelOf(el)}", which is not ${alt.text.split(' (')[0].slice(5)} as the case gives it, its placeholders replaced and nothing appended`)
      if (problems.length) { note([order(el), 2], `${where} [${spec.role}]: ${problems[0]}`); continue }
      let bindings = new Map()
      if (alt.children !== null) {
        const kids = seq(expand(alt.children, alt.doc), 0, elementsOf(el), 0, depth + 1, `${where} > ${describe(el)}`)
        if (!kids) continue
        bindings = kids
      }
      bindings.set(spec.role, [el, ...(bindings.get(spec.role) ?? [])])
      result = bindings
      break
    }
    if (result) best = before
    byEl.set(spec, result)
    return result
  }

  function seq(specs, si, els, ei, depth, where) {
    if (si === specs.length) {
      if (ei === els.length) return new Map()
      note([order(els[ei]), 0], `${where}: ${describe(els[ei])} is not in the markup at this point`)
      return null
    }
    const spec = specs[si]
    const lo = spec.repeat ? (spec.optional ? 0 : spec.repeat.min ?? 0) : spec.optional ? 0 : 1
    const hi = spec.repeat ? spec.repeat.max ?? Infinity : 1
    const taken = []
    while (taken.length < hi && ei + taken.length < els.length) {
      const b = one(spec, els[ei + taken.length], depth, ei + taken.length, where)
      if (!b) break
      taken.push(b)
    }
    for (let k = taken.length; k >= lo; k--) {
      const rest = seq(specs, si + 1, els, ei + k, depth, where)
      if (!rest) continue
      for (const b of taken.slice(0, k)) for (const [role, list] of b) rest.set(role, [...list, ...(rest.get(role) ?? [])])
      return rest
    }
    const at = ei + taken.length
    if (taken.length < lo) note([els[at] ? order(els[at]) : order(els[at - 1] ?? null), 0], `${where}: the markup requires ${spec.role} here${els[at] ? `, found ${describe(els[at])}` : ''}`)
    return null
  }
  return { one, best: () => best.msg }
}

// The section wrapper (section.json) as one tree, with the section's own tree, its variant
// chosen by the case, in place of the wrapper's block element. The block is read against the
// section's own file, everything around it against section.json.
function wrapperSpec(c) {
  const wrapper = markup.get('section')
  const { doc, root, elements } = sectionTree(c)
  const children = mapNodes(wrapper.elements, (n) => {
    if (n.role !== 'block') return n
    return {
      role: 'block',
      element: root.element,
      classes: [...new Set([...(n.classes ?? []), ...(root.classes ?? [])])],
      children: elements,
      extraAttrs: { ...dataRules(doc, 'root'), ...(root.attributes ?? {}) },
      extraId: doc.id,
      attributes: n.attributes,
      childDoc: doc,
    }
  })
  return {
    doc,
    elements,
    spec: {
      role: 'root',
      alts: [{ tags: arr(wrapper.root.element), classes: wrapper.root.classes ?? [], ...withSources([['section', 'root', dataRules(wrapper, 'root')], ['section', 'root', wrapper.root.attributes]]), children, doc: wrapper }],
    },
  }
}

// A view's variant the site sets for all its documents (markup variant.site): the value the case's site gives
// it, or its entry's default in sections.json.
const entryOf = (id) => [...(vocab.components ?? []), ...(vocab.views ?? [])].find((e) => e.id === id)
const siteVariant = (c, mv) => c.input.site?.[mv.site]?.[mv.field] ?? entryOf(c.section)?.variants?.find((v) => v.field === mv.field)?.default

// A chrome component's or a view's own tree, its root the file's root, with each variant the
// case's site chooses applied.
function documentSpec(c) {
  const doc = markup.get(c.section)
  let { root } = doc
  let elements = doc.elements ?? []
  for (const mv of doc.variants ?? []) {
    if (!mv.site) { fail(`markup: ${doc.id}'s variant ${mv.field} names no site key, so no case can choose it`); continue }
    const option = mv.options[siteVariant(c, mv)]
    if (option) ({ root, elements } = applyOption(root, elements, option))
  }
  return {
    doc,
    elements,
    spec: { role: 'root', alts: [{ tags: arr(root.element), classes: root.classes ?? [], ...withSources([[doc.id, 'root', dataRules(doc, 'root')], [doc.id, 'root', root.attributes]]), children: elements, doc }] },
  }
}
// A file and every component it draws, through the components' own uses.
function drawnBy(id, seen = new Set()) {
  if (seen.has(id)) return seen
  seen.add(id)
  for (const used of markup.get(id)?.uses ?? []) drawnBy(used, seen)
  return seen
}
// The element each landmark id names (section#landmarks).
const LANDMARK_ON = {
  main: (el) => el.name === 'main',
  content: (el) => el.name === 'main',
  header: (el) => el.name === 'header',
  footer: (el) => el.name === 'footer',
  nav: (el) => el.name === 'nav',
  'site-navigation': (el) => el.name === 'nav',
  search: (el) => el.name === 'search',
  'skip-link': (el) => el.name === 'a',
}

const HEADING = /^h([1-6])$/

// A section's body headings (section#body-heading-base, SC-025). `base` is the section heading's
// level, or 1 when the section draws none. A title the section draws itself (a card's, a step's, a
// group's, a later row's, a plan's) is base + 1. A heading in a rich-text body counts down from
// the heading above its body, and no rank is skipped on the way down: h2 then h4 fails.
function checkBody(c, where, what, base, body, hasOwn, doc) {
  const inRichText = (h) => {
    for (let p = c.parents.get(h); p; p = c.parents.get(p)) if (classesOf(p).includes('salt-rich-text')) return p
    return null
  }
  const under = hasOwn ? `under the section heading at ${base}` : 'in a section that draws no heading the body base is 1, so'
  let title = base
  let previous = base
  let container = null
  let first = true
  for (const h of body) {
    const level = Number(h.name[1])
    const rich = inRichText(h)
    if (level <= base) fail(`${where}: ${describe(h)} in ${what} ranks at or above ${hasOwn ? `the section heading's level ${base}` : 'h1, the body base of a section that draws no heading'} (section#body-heading-base)`)
    else if (first && level !== base + 1) fail(`${where}: the first heading in ${what} is h${level}; ${under} it is h${base + 1} (section#body-heading-base)`)
    else if (!rich && level !== base + 1) fail(`${where}: ${describe(h)} in ${what} is a title the section draws, so it is h${base + 1}, body base + 1 (section#body-heading-base)`)
    else if (rich) {
      // Each rich-text body starts again from the heading above it.
      if (rich !== container) previous = title
      if (level > previous + 1) fail(`${where}: ${describe(h)} in ${what} follows h${previous}, so a rank is skipped (section#body-heading-base)`)
    }
    if (rich) { container = rich; previous = level } else { title = level; container = null }
    first = false
  }
  // A section that draws headings with none of its own says so, which is what puts the page's h1
  // before them (section#single-h1).
  const declared = doc?.headings?.headingBeforeOwn
  if (!hasOwn && body.length && doc && (typeof declared !== 'string' || /^never\b/.test(declared))) fail(`${where}: ${what} draws headings with no section heading, but contract/markup/${doc.id}.json declares no headings.headingBeforeOwn for it, so nothing puts the page's h1 first (section#body-heading-base)`)
}

function checkMarkup(c) {
  const { at, input, anchor } = c
  const tree = parse(c.html)
  const top = elementsOf(tree)
  if (top.length === 0) {
    if (c.html.replace(/<!--[\s\S]*?-->/g, '').trim() !== '') fail(`${at}.html holds text but no element`)
    c.renders = false
    return
  }
  c.renders = true
  if (top.length !== 1) { fail(`${at}.html must be one ${c.kind === 'section' ? 'section wrapper' : `${c.section} root`}; it has ${top.length} top-level elements`); return }
  const root = top[0]
  c.root = root
  const every = () => [root, ...descendants(root)]
  c.parents = new Map()
  for (const el of [root, ...descendants(root)]) for (const child of elementsOf(el)) c.parents.set(child, el)
  // A quote's rating (card.json), wherever the quote sits: the carousel's slide and the
  // showcase's accordion panel hold their card as prose, so the matcher does not reach it. The
  // quote is the item whose title its own name element shows exactly: the heading in its caption,
  // or, in an accordion panel, the summary of its details. A quote with no name element, or whose
  // name no item or more than one item has, fails; none is skipped. Its rating is named by
  // labels.rating with {n} and {N} replaced, and the stars' data-fill is its share of five in
  // steps of 10, halves up.
  const quoted = [...Object.values(c.input.collections ?? {}).flat(), ...(Array.isArray(c.values?.cards) ? c.values.cards : [])].filter((i) => typeof i?.title === 'string')
  for (const quote of every().filter((e) => classesOf(e).includes('salt-showcase__quote'))) {
    const caption = descendants(quote).find((e) => classesOf(e).includes('salt-showcase__caption'))
    let nameEl = caption && descendants(caption).find((e) => /^h[1-6]$/.test(e.name))
    for (let a = c.parents.get(quote); !nameEl && a; a = c.parents.get(a)) {
      if (a.name === 'details') nameEl = elementsOf(a).find((e) => e.name === 'summary')
    }
    if (!nameEl) { fail(`${at}.html: a quote draws no name element (a heading in its caption, or its accordion item's summary), so no item is known to be its`); continue }
    const name = textOf(nameEl)
    const items = quoted.filter((i) => i.title.replace(/\s+/g, ' ').trim() === name)
    if (items.length !== 1) { fail(`${at}.html: the quote named "${name}" matches ${items.length} items by title; it must match exactly one`); continue }
    const { rating, title } = items[0]
    const ratings = descendants(quote).filter((e) => classesOf(e).includes('salt-showcase__rating'))
    if (typeof rating !== 'number') {
      if (ratings.length) fail(`${at}.html: ${title}'s quote draws a rating, but the item has none`)
      continue
    }
    if (ratings.length !== 1) { fail(`${at}.html: ${title}'s quote draws ${ratings.length} ratings; its item is rated ${rating}`); continue }
    const label = c.input.site?.labels?.rating
    const wantLabel = typeof label === 'string' ? label.replace(/\{(n|N)\}/g, (_, k) => String(k === 'n' ? rating : 5)) : undefined
    if (wantLabel !== undefined && attr(ratings[0], 'aria-label') !== wantLabel) fail(`${at}.html: ${title}'s rating is named "${attr(ratings[0], 'aria-label')}"; labels.rating with the rating ${rating} gives "${wantLabel}"`)
    const stars = descendants(ratings[0]).find((e) => classesOf(e).includes('salt-showcase__stars'))
    const wantFill = String(Math.min(100, Math.max(0, 10 * Math.floor(rating * 2 + 0.5))))
    if (!stars || attr(stars, 'data-fill') !== wantFill) fail(`${at}.html: ${title}'s stars carry data-fill="${stars ? attr(stars, 'data-fill') : ''}"; the rating ${rating} gives "${wantFill}"`)
  }
  // A panel only a visitor opens is drawn, open, if and only if the case's state says so. Asked
  // before the markup is matched, so a case that breaks it is told so first.
  for (const [key, cls, what] of [['consentPanelOpen', 'salt-consent-panel', 'the consent panel'], ['drawerOpen', 'salt-drawer', 'the drawer']]) {
    const isDrawn = every().some((e) => e.name === 'dialog' && classesOf(e).includes(cls))
    const open = c.input.state?.[key] === true
    if (isDrawn && !open) fail(`${at}.html: ${what} is drawn, but the case's state does not say it is open (state.${key})`)
    if (!isDrawn && open) fail(`${at}.html: state.${key} says ${what} is open, but it is not drawn`)
  }
  // The footer's consent control is drawn if and only if the site's consent condition holds: a
  // mechanism wired with at least one category in use (site-footer.json, SC-030). The panel, when
  // drawn, draws the site's boxes, in order, and with no panel no box is drawn.
  if (every().some((e) => e.name === 'footer' && classesOf(e).includes('salt-footer'))) {
    const wired = isObject(c.input.site?.consent) && (c.input.site.consent.categories ?? []).length > 0
    const control = every().some((e) => classesOf(e).includes('salt-footer__consent'))
    if (wired && !control) fail(`${at}.html: the site has a consent mechanism wired (site.consent) with a category in use, but the footer draws no consent control`)
    if (!wired && control) fail(`${at}.html: the footer draws the consent control, but the site has no consent mechanism wired (site.consent) with a category in use; it is drawn only when it has`)
    const boxes = every().filter((e) => classesOf(e).includes('salt-consent-panel__checkbox')).map((e) => attr(e, 'name'))
    const want = (c.input.site?.consent?.categories ?? []).map((k) => k?.id)
    const panel = every().some((e) => classesOf(e).includes('salt-consent-panel'))
    if ((panel ? want : []).join(',') !== boxes.join(',')) fail(`${at}.html: the consent panel draws the boxes ${boxes.join(', ')}; the site's WP Consent API categories are ${want.join(', ')}, one box each, in that order`)
  }
  nestedCase = c.kind === 'section' || !c.nested ? null : c
  const { doc, spec, elements } = c.kind === 'section' ? wrapperSpec(c) : documentSpec(c)
  const m = matcher(c)
  const bindings = m.one(spec, root, 0, 0, '')
  if (!bindings) { fail(`${at}.html: ${m.best()}`); return }

  // Optional elements whose condition the case answers: the background and its scrim, the
  // hero's media, and every section element whose condition is "<field> is set".
  const drawn = (role) => (bindings.get(role) ?? []).length > 0
  const expectations = !c.settingsDoc ? [] : [
    ['background', background(c), 'a background image is set'],
    ['scrim', scrimOn(c), 'a background image is drawn and the scrim is on'],
  ]
  // The case study's two images (case-study.json, SC-034): the hero image when the featured image
  // resolves, and the flow image when caseStudyImage resolves to another media item. Media identity
  // is the case's media id, never the alt text or the file name.
  const caseStudy = doc.id === 'case-study' ? input.document ?? {} : null
  if (caseStudy) {
    expectations.push(['hero-media', isImage(c, caseStudy.image), 'the featured image resolves'])
    expectations.push(['flow-media', isImage(c, caseStudy.caseStudyImage) && caseStudy.caseStudyImage !== caseStudy.image, 'caseStudyImage resolves to a media item other than the featured image'])
    // The aside of the project's facts (SC-036): a row only with a value, and no aside with none.
    const details = (caseStudy.details ?? []).filter((r) => filledText(r?.label) && filledText(r?.value))
    const services = caseStudy.services ?? []
    expectations.push(['detail', details.length > 0, 'a project detail has a label and a value'])
    expectations.push(['client', filledText(caseStudy.client), "the client's name is not empty"])
    const hasSector = filledText(caseStudy.sector) || arr(caseStudy.sectors).length > 0
    expectations.push(['sector', hasSector, "the sector's name is not empty"])
    expectations.push(['services', services.length > 0, 'a delivered service is drawn'])
    const storyDrawn = isImage(c, caseStudy.image) || filledText(caseStudy.challenge) || isImage(c, caseStudy.caseStudyImage) || filledText(caseStudy.solution) ||
      (caseStudy.results ?? []).length > 0 || (caseStudy.gallery ?? []).some((id) => isImage(c, id)) || safeHref(caseStudy.externalUrl)
    expectations.push(['story', storyDrawn, 'a part of the story is drawn'])
    expectations.push(['aside', details.length > 0 || filledText(caseStudy.client) || hasSector || services.length > 0, 'a detail, the client, the sector or a service is drawn'])
  }
  // The sector page (sector.json, the owner's ruling of 15/12/2026 on sectors): the summary when
  // it has words, the picture when the featured image resolves, and the case studies when any
  // points at the sector.
  if (doc.id === 'sector') {
    const sector = input.document ?? {}
    expectations.push(['summary', filledText(sector.summary), 'summary is set'])
    expectations.push(['media', isImage(c, sector.featuredImage), 'the featured image resolves'])
    expectations.push(['case-studies', (sector.caseStudies ?? []).length > 0, "a published case study's sectorRecord is this sector"])
  }
  if (c.sectionId === 'hero') expectations.push(['media', ['split', 'stacked'].includes(effective(c, 'variant')) && isImage(c, c.values.image), 'variant split or stacked with an image'])
  const fieldsByName = new Map((c.fieldsDoc?.fields ?? []).map((f) => [f.name, f]))
  const visitWhen = (nodes) => {
    for (const n of nodes) {
      const m = n.optional && /^([a-z][a-zA-Z0-9]*) is set$/.exec(n.when ?? '')
      if (m && fieldsByName.has(m[1])) expectations.push([n.role, filled(fieldsByName.get(m[1]), c.values?.[m[1]]), n.when])
      visitWhen(n.children ?? [])
    }
  }
  if (c.sectionId) visitWhen(c.kind === 'section' ? elements : sectionTree(c).elements)
  for (const [role, holds, when] of expectations) {
    if (holds && !drawn(role)) fail(`${at}.html: ${role} is not drawn, but ${when} (the markup draws it then)`)
    if (!holds && drawn(role)) fail(`${at}.html: ${role} is drawn, but the markup draws it only when ${when}`)
  }
  // The aside's rows (SC-036): each the document's value, in its order; a service a link exactly
  // when it has a safe public href, to that href, and plain text otherwise. The client is never a
  // link; the sector is one exactly when the case gives a safe sectorHref, which it does only with
  // sector pages on (the owner's ruling of 15/12/2026 on sectors), and plain text otherwise.
  if (caseStudy) {
    const inOrder = descendants(root)
    const rowsOf = (role) => [...(bindings.get(role) ?? [])].sort((a, b) => inOrder.indexOf(a) - inOrder.indexOf(b)).map((row) => elementsOf(row).filter((e) => e.name === 'dd'))
    const details = (caseStudy.details ?? []).filter((r) => filledText(r?.label) && filledText(r?.value))
    rowsOf('detail').forEach((dds, i) => { if (dds.length !== 1 || textOf(dds[0]) !== details[i]?.value) fail(`${at}.html: the aside's detail ${i + 1} draws "${dds.map(textOf).join(' | ')}"; the case gives "${details[i]?.value}" (case-study.json, SC-036)`) })
    for (const role of ['client', 'sector']) {
      for (const dds of rowsOf(role)) {
        if (role === 'sector' && arr(caseStudy.sectors).length) {
          if (dds.length !== caseStudy.sectors.length) fail(`${at}: wrong sector count`)
          dds.forEach((dd, i) => {
            const sector = caseStudy.sectors[i]
            const links = descendants(dd).filter((e) => e.name === 'a')
            if (!sector || textOf(dd) !== sector.title ||
              (safeHref(sector.href) ? links.length !== 1 || attr(links[0], 'href') !== sector.href : links.length)) {
              fail(`${at}: incorrect sector name or link at position ${i + 1}`)
            }
          })
          continue
        }
        if (dds.length !== 1 || textOf(dds[0]) !== caseStudy[role]) fail(`${at}.html: the aside's ${role} draws "${dds.map(textOf).join(' | ')}"; the case gives "${caseStudy[role]}" (case-study.json, SC-036)`)
        const links = dds.flatMap((dd) => descendants(dd).filter((e) => e.name === 'a'))
        if (role === 'client' && links.length) fail(`${at}.html: the aside's client is a link; a client is never a link (SC-035)`)
        if (role === 'sector') {
          const href = safeHref(caseStudy.sectorHref) ? caseStudy.sectorHref : null
          if (href ? links.length !== 1 || attr(links[0], 'href') !== href : links.length) fail(`${at}.html: the aside's sector ${links.length ? `links to ${links.map((a) => attr(a, 'href')).join(', ')}` : 'is plain text'}; ${href ? `it links to its page, ${href}` : 'with no safe sectorHref it is plain text'} (the owner's ruling of 15/12/2026 on sectors)`)
        }
      }
    }
    for (const dds of rowsOf('services')) {
      const services = caseStudy.services ?? []
      if (dds.length !== services.length) fail(`${at}.html: the aside draws ${dds.length} service(s); the case gives ${services.length}`)
      dds.forEach((dd, i) => {
        const svc = services[i] ?? {}
        const link = descendants(dd).find((e) => e.name === 'a')
        if (textOf(dd) !== svc.title) fail(`${at}.html: the aside's service ${i + 1} reads "${textOf(dd)}"; the case gives "${svc.title}"`)
        if (safeHref(svc.href) ? attr(link ?? { attrs: [] }, 'href') !== svc.href : link) fail(`${at}.html: the aside's service ${i + 1} ${link ? `links to ${attr(link, 'href')}` : 'is plain text'}; ${safeHref(svc.href) ? `it links to its page, ${svc.href}` : 'it has no public page, so it is plain text'} (SC-036)`)
      })
    }
  }
  // Each drawn image is its own media item: the hero the featured image, the flow the case-study image.
  if (caseStudy) {
    for (const [role, id] of [['hero-media', caseStudy.image], ['flow-media', caseStudy.caseStudyImage]]) {
      for (const holder of bindings.get(role) ?? []) {
        const img = descendants(holder).find((d) => d.name === 'img')
        const record = input.media?.[id]
        const want = img && record && imageTable ? sourcesOf(imageTable, record, attr(img, 'sizes') ?? '').src : null
        if (imageTable && (!img || attr(img, 'src') !== want)) fail(`${at}.html: the case study's ${role} draws ${img ? attr(img, 'src') : 'no img'}; it draws the media item ${JSON.stringify(id)} (case-study.json, SC-034)`)
      }
    }
  }

  // The showcase's card work (ID-4468): with a case-studies or sectors or services source in a card
  // layout, each drawn card is its collection item in order, and its line, terms and image follow
  // the section's choices. Every item is drawn while a filter is on (count is not applied).
  if (c.sectionId === 'collection-showcase' && ['grid', 'list', 'featured'].includes(effective(c, 'layout'))) {
    const source = effective(c, 'source')
    const items = c.input.collections?.[source] ?? []
    const list = every().find((e) => e.name === 'ul' && classesOf(e).includes('salt-showcase'))
    const lis = list ? elementsOf(list) : []
    const filter = showcaseFilter(c)
    const labels = c.input.site?.labels ?? {}
    const caseStudies = (c.input.collections?.['case-studies'] ?? []).filter((cs) => cs.protected !== true)
    if (filter && lis.length !== items.length) fail(`${at}.html: ${lis.length} card(s) drawn; with the filter on every case study the query selects is drawn, ${items.length} here (collection-showcase.json, count is not applied)`)
    const count = c.values?.query?.count
    if (!filter && Number.isInteger(count) && lis.length > count) fail(`${at}.html: ${lis.length} card(s) drawn; the filter is not on, so the count applies: at most ${count} (collection-showcase.json, the filter group's when)`)
    lis.forEach((li, k) => {
      const item = items[k]
      if (!item) return
      const card = elementsOf(li)[0] ?? { children: [] }
      const parts = elementsOf(card)
      const metas = parts.filter((e) => classesOf(e).includes('salt-showcase__meta'))
      const line = metas.length ? textOf(metas[0]) : null
      let want
      if (source === 'case-studies') {
        const kind = filter ? filter.kind : effective(c, 'cardLine')
        if (kind === 'client' || kind === undefined) want = typeof item.meta === 'string' ? item.meta : null
        else if (kind === 'none') want = null
        else want = termsOf(c, item, kind).map((t) => t.title).join(', ') || null
        const terms = filter ? termsOf(c, item, filter.kind).map((t) => t.id).join(' ') : undefined
        if (attr(li, 'data-terms') !== terms) fail(`${at}.html: card ${k + 1}'s data-terms is ${JSON.stringify(attr(li, 'data-terms'))}; the case gives ${JSON.stringify(terms)} (its ${filter?.kind ?? 'terms'}, only while the filter is drawn)`)
      } else if (source === 'sectors' && effective(c, 'showCount') === true) {
        const n = caseStudies.filter((cs) => sectorIds(cs).includes(item.id)).length
        const label = n === 1 ? labels.projectCountOne : labels.projectCount
        want = n > 0 && typeof label === 'string' ? label.replace('{n}', String(n)) : n > 0 ? line : null
      } else want = line
      if (line !== want) fail(`${at}.html: card ${k + 1}'s line reads ${JSON.stringify(line)}; the case gives ${JSON.stringify(want)} (collection-showcase.json: cardLine, the filter's terms, or a sector's project count)`)
      // The image fallback: a service or sector with no image of its own borrows the image of the
      // first published, unprotected case study with a featured image that points at it, in the case
      // studies' stored order. The project count, above, leaves protected ones out too (review of
      // #44, F5).
      // With the fallback off, or an image of its own, a card draws its own image or none.
      if (['services', 'sectors'].includes(source) && !isImage(c, item.image)) {
        const on = effective(c, 'imageFallback') === true
        const from = on ? caseStudies.find((cs) => isImage(c, cs.image) && (source === 'sectors' ? cs.sector === item.id : arr(cs.services).includes(item.id))) : undefined
        const img = descendants(card).find((e) => e.name === 'img')
        const record = from ? c.input.media[from.image] : null
        const wantSrc = img && record && imageTable ? sourcesOf(imageTable, record, attr(img, 'sizes') ?? '').src : null
        if (from ? !img || (imageTable && attr(img, 'src') !== wantSrc) || attr(img, 'alt') !== record.alt : img) fail(`${at}.html: card ${k + 1} ${img ? `draws ${attr(img, 'src')}` : 'draws no image'}; ${from ? `it borrows ${from.id}'s image, the first published, unprotected case study with a featured image pointing at it` : on ? 'no unprotected case study pointing at it has an image, so it draws none' : 'it has no image and imageFallback is off, so it draws none'} (collection-showcase.json, imageFallback)`)
      }
    })
    // The filter's buttons: All, then each term some card carries, in the term collection's order.
    const buttons = every().filter((e) => classesOf(e).includes('salt-filter__button'))
    const wantButtons = filter ? [['', labels.filterAll], ...filter.terms.map((t) => [t.id, t.title])] : []
    if (buttons.length !== wantButtons.length) fail(`${at}.html: ${buttons.length} filter button(s) drawn; the case gives ${wantButtons.length} (All, then each term a card carries)`)
    buttons.forEach((b, k) => {
      const [term, name] = wantButtons[k] ?? []
      if (attr(b, 'data-term') !== term || (typeof name === 'string' && textOf(b) !== name) || attr(b, 'aria-pressed') !== String(k === 0)) fail(`${at}.html: filter button ${k + 1} is "${textOf(b)}" (data-term ${JSON.stringify(attr(b, 'data-term'))}, aria-pressed ${attr(b, 'aria-pressed')}); the case gives "${name}" (${JSON.stringify(term)}), pressed only on All`)
    })
    const group = every().find((e) => classesOf(e).includes('salt-filter'))
    const wantGroup = filter ? labels[filter.kind === 'sectors' ? 'filterSectors' : 'filterServices'] : undefined
    if (group && typeof wantGroup === 'string' && attr(group, 'aria-label') !== wantGroup) fail(`${at}.html: the filter is named "${attr(group, 'aria-label')}"; the case gives "${wantGroup}"`)
    const status = every().find((e) => attr(e, 'role') === 'status' && classesOf(e).includes('salt-sr-only'))
    if (status && textOf(status) !== '') fail(`${at}.html: the filter's status is drawn empty; only the script writes it`)
  }
  // Related case studies after the article (ID-4468): drawn only while the site has them on, each
  // card a related case study in order, up to three; when every one shares this case study's sector
  // the heading names it once (labels.relatedSector) and no card carries a line.
  if (caseStudy) {
    const on = c.input.site?.caseStudy?.related === true
    const related = (caseStudy.related ?? []).slice(0, 3)
    const section = every().find((e) => e.name === 'section' && classesOf(e).includes('salt-related'))
    if (!on && (caseStudy.related ?? []).length) fail(`${at}.json: document.related is given, but the site has related case studies off`)
    if ((on && related.length > 0) !== Boolean(section)) fail(`${at}.html: the related case studies are ${section ? '' : 'not '}drawn; they are drawn exactly when site.caseStudy.related is on and another case study shares the sector or a service`)
    if (section) {
      const shared = filledText(caseStudy.sector) && related.every((r) => r.sector === caseStudy.sector)
      const labels = c.input.site?.labels ?? {}
      const heading = elementsOf(section).find((e) => e.name === 'h2')
      const want = shared ? labels.relatedSector?.replace('{sector}', caseStudy.sector) : labels.related
      if (typeof want === 'string' && textOf(heading ?? { children: [] }) !== want) fail(`${at}.html: the related heading reads "${heading ? textOf(heading) : ''}"; the case gives "${want}" (${shared ? 'every card shares the sector' : 'not every card shares the sector'})`)
      const cards = descendants(section).filter((e) => classesOf(e).includes('salt-card'))
      if (cards.length !== related.length) fail(`${at}.html: ${cards.length} related card(s) drawn; the case gives ${related.length} (at most three)`)
      cards.forEach((card, k) => {
        const meta = elementsOf(card).find((e) => classesOf(e).includes('salt-showcase__meta'))
        const wantMeta = shared ? null : related[k]?.meta ?? null
        if ((meta ? textOf(meta) : null) !== wantMeta) fail(`${at}.html: related card ${k + 1}'s line reads ${JSON.stringify(meta ? textOf(meta) : null)}; ${shared ? 'every card shares the sector, which the heading names, so no card carries a line' : `the case gives ${JSON.stringify(wantMeta)}`}`)
      })
    }
  }

  // Counts the case fixes: a tab set's panels and controls, and the pagination's window.
  if (doc.id === 'tabs') {
    const n = panelsOf(c)
    const panels = every().filter((e) => classesOf(e).includes('salt-tabs__panel')).length
    const controls = every().filter((e) => classesOf(e).includes('salt-tabs__control')).length
    if (panels !== n) fail(`${at}.html: ${panels} tab panels drawn; the case has ${n} tabs with a label`)
    if (controls !== (tabbed(c) ? n : 0)) fail(`${at}.html: ${controls} tab controls drawn; the case gives ${tabbed(c) ? n : 0} (tab-set.json: tabbed only with more than one panel and a name)`)
  }
  const pages = input.route?.pagination
  const nav = every().find((e) => classesOf(e).includes('salt-pagination'))
  if (pages) {
    const want = pages.total > 1
      ? [...(pages.current > 1 ? ['previous'] : []), ...pageWindow(pages.current, pages.total).map((n) => (n === null ? 'gap' : String(n))), ...(pages.current < pages.total ? ['next'] : [])]
      : []
    const items = nav ? elementsOf(elementsOf(nav)[0] ?? { children: [] }) : []
    const got = items.map((li) => {
      if (classesOf(li).includes('salt-pagination__gap')) return 'gap'
      const a = elementsOf(li)[0]
      return a && attr(a, 'data-step') ? attr(a, 'data-step') : a ? textOf(a) : '?'
    })
    if (want.join(' ') !== got.join(' ')) fail(`${at}.html: the pagination draws [${got.join(', ')}]; page ${pages.current} of ${pages.total} gives [${want.join(', ')}] (pagination.json)`)
  }
  // An archive's and a search's page addresses are their platform's routing, so their expected HTML
  // writes each as the placeholder the runner compares (routedOf in normalise.mjs, SC-023); nowhere
  // else is it one.
  for (const a of every().filter((e) => e.name === 'a' && classesOf(e).includes('salt-pagination__link'))) {
    const placeholder = attr(a, 'href') === '{{salt:page-href}}'
    const routed = ['archive', 'search'].includes(c.section)
    if (routed && !placeholder) fail(`${at}.html: the pagination link "${textOf(a)}" has href ${attr(a, 'href')}; the expected HTML of the ${c.section} view writes {{salt:page-href}} (SC-023)`)
    if (!routed && placeholder) fail(`${at}.html: the pagination link "${textOf(a)}" has the placeholder {{salt:page-href}}, which only the archive and search views' expected HTML writes (SC-023)`)
  }

  // Display forms (section#display-forms, SC-016): the machine forms are fixed and the text is
  // the locale's, so a case that draws a date, a time or a phone names its locale.
  // A rich-text body is editor content: its links are written as stored, not derived.
  const inBody = (e) => { for (let p = c.parents.get(e); p; p = c.parents.get(p)) if (classesOf(p).includes('salt-rich-text')) return true; return false }
  const times = every().filter((e) => e.name === 'time' && !inBody(e))
  const phones = every().filter((e) => e.name === 'a' && (attr(e, 'href') ?? '').startsWith('tel:') && !inBody(e))
  if ((times.length || phones.length) && !input.context.locale) fail(`${at}.json: the case draws a date, time or phone, so context.locale must say how they display (section#display-forms)`)
  const locale = input.context.locale
  for (const t of times) {
    const dt = attr(t, 'datetime') ?? ''
    let text
    if (/^\d{4}-\d{2}-\d{2}$/.test(dt)) text = locale && new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${dt}T00:00:00Z`))
    else if (/^([01]\d|2[0-3]):[0-5]\d$/.test(dt)) text = locale && new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }).format(new Date(`1970-01-01T${dt}:00Z`))
    else { fail(`${at}.html: <time datetime="${dt}"> is not ISO 8601 (YYYY-MM-DD or HH:MM) (section#display-forms)`); continue }
    if (text && textOf(t) !== text) fail(`${at}.html: <time datetime="${dt}"> reads "${textOf(t)}"; ${locale} gives "${text}" (section#display-forms)`)
  }
  for (const a of phones) {
    const want = telHref(textOf(a))
    if (attr(a, 'href') !== want) fail(`${at}.html: the phone link "${textOf(a)}" has href ${attr(a, 'href')}; section#display-forms gives ${want ?? 'no link'}`)
  }
  for (const e of every()) for (const [name, value] of e.attrs) if (value.includes('\\/')) fail(`${at}.html: ${describe(e)} ${name} escapes a slash; JSON in an attribute is written without (section#display-forms)`)

  // The theme toggle's form follows the scheme the case knows (state.themeScheme): none, the empty
  // span server form; light or dark, the button, pressed for dark, with the sun or the moon.
  for (const toggle of every().filter((e) => classesOf(e).includes('salt-theme-toggle'))) {
    const scheme = input.state?.themeScheme
    if (scheme === undefined && toggle.name !== 'span') fail(`${at}.html: the theme toggle is drawn as a button, but the case knows no scheme (state.themeScheme), so it is the span server form`)
    if (scheme !== undefined && toggle.name !== 'button') fail(`${at}.html: the case knows the ${scheme} scheme, so the theme toggle is its button form`)
    if (scheme !== undefined && toggle.name === 'button') {
      const pressed = String(scheme === 'dark')
      if (attr(toggle, 'aria-pressed') !== pressed) fail(`${at}.html: the theme toggle's aria-pressed is ${attr(toggle, 'aria-pressed')}; the ${scheme} scheme gives ${pressed}`)
      const glyphs = descendants(toggle).filter((e) => e.name === 'svg').map((e) => attr(e, 'data-icon'))
      const want = scheme === 'dark' ? 'moon' : 'sun'
      if (glyphs.length !== 1 || glyphs[0] !== want) fail(`${at}.html: the theme toggle draws the ${glyphs.join(' and ') || 'no'} glyph; the ${scheme} scheme gives ${want}`)
    }
  }

  // A page draws the header's scriptless phone layout in its head whenever it draws the header
  // (page.json, SC-019).
  if (c.kind === 'page') {
    // The fallback heading is drawn only when no section claims the h1 (section#fallback-heading).
    if ((bindings.get('fallback-heading') ?? []).length && c.anchor && every().some((e) => attr(e, 'id') === `${c.anchor}__heading`)) {
      fail(`${at}.html: the page draws the fallback heading, but its section's heading claims the h1 (section#fallback-heading)`)
    }
    const header = every().some((e) => e.name === 'header' && classesOf(e).includes('salt-header'))
    const scriptless = (bindings.get('scriptless') ?? []).length > 0
    if (header && !scriptless) fail(`${at}.html: the page draws the header, so its head carries the scriptless phone layout's noscript style (page.json)`)
    if (!header && scriptless) fail(`${at}.html: the page draws no header, so its head carries no scriptless phone layout`)
    // The filter group is drawn visible, so a page drawing one hides it without script from its head
    // (page.json filter-scriptless; review of #44, F2). Any other page may carry the style too, where
    // it hides nothing: a platform cannot always know before printing head (review of #44, N2).
    const filter = every().some((e) => classesOf(e).includes('salt-filter'))
    const filterScriptless = (bindings.get('filter-scriptless') ?? []).length > 0
    if (filter && !filterScriptless) fail(`${at}.html: the page draws a showcase's filter, so its head carries the filter's noscript style (page.json, filter-scriptless)`)
    // The stylesheet is salt.css, served verbatim (SC-018); its address is the platform's.
    for (const link of bindings.get('stylesheet') ?? []) {
      const href = attr(link, 'href') ?? ''
      if (!/(^|\/)salt\.css$/.test(href.replace(/[?#].*$/, ''))) fail(`${at}.html: the page's stylesheet link points at ${href}; its file name is salt.css (page.json)`)
    }
  }

  // aria-current follows the page's path (review of #13, 6): in each navigation (the header's
  // and the drawer's menus, the footer's, a breadcrumb) every link to context.path is current, and
  // no link to another address is. A menu may link the page twice (two footer columns, a parent and
  // its overview child), so both are current. Pagination's current page is the case's page.
  for (const nav of every().filter((e) => e.name === 'nav' && !classesOf(e).includes('salt-pagination'))) {
    const links = descendants(nav).filter((e) => e.name === 'a')
    const current = links.filter((a) => attr(a, 'aria-current') === 'page')
    const path = input.context.path
    if (path === undefined) {
      if (current.length) fail(`${at}.json: ${describe(nav)} marks a link current, but the case gives no context.path to say which page this is`)
      continue
    }
    for (const a of links) {
      const isPath = attr(a, 'href') === path
      if (isPath && attr(a, 'aria-current') !== 'page') fail(`${at}.html: ${describe(nav)}'s link to ${path}, the page's path, lacks aria-current="page"`)
      if (!isPath && attr(a, 'aria-current') === 'page') fail(`${at}.html: ${describe(nav)} marks ${attr(a, 'href')} current, but the page's path is ${path}`)
    }
  }

  // data-current-section marks the menu item whose submenu links the page, and no other item
  // (site-header.json; salt-nextjs's isCurrentNavSection): the item's own link to the page is
  // aria-current's, not this.
  const path = input.context.path
  for (const item of every().filter((e) => e.name === 'li' && classesOf(e).includes('salt-nav__item'))) {
    const submenu = elementsOf(item).find((k) => classesOf(k).includes('salt-nav__submenu'))
    const holds = path !== undefined && Boolean(submenu) && descendants(submenu).some((a) => a.name === 'a' && attr(a, 'href') === path)
    if (holds && !hasAttr(item, 'data-current-section')) fail(`${at}.html: ${describe(item)} has a submenu link to ${path}, the page's path, but no data-current-section`)
    if (!holds && hasAttr(item, 'data-current-section')) fail(`${at}.html: ${describe(item)} carries data-current-section, but no link in its submenu is to ${path ?? 'the page (the case gives no context.path)'}`)
  }

  // A mega menu's links (site-header.json, ID-4466), in the bar and in the drawer's copy alike: the
  // link at each place is its entry's child at that place, and draws the picture's frame, holding
  // the picture exactly when the child's image resolves, and that media item; its label, the child's
  // own, which aria-labelledby names; and its description, the child's own, which aria-describedby
  // names, exactly when the child has one. A link outside a mega menu draws none of them.
  const MEGA_PARTS = ['salt-nav__media', 'salt-nav__label', 'salt-nav__description']
  for (const item of every().filter((e) => e.name === 'li' && classesOf(e).includes('salt-nav__item'))) {
    const submenu = elementsOf(item).find((k) => classesOf(k).includes('salt-nav__submenu'))
    const layout = submenu && megaLayout(c, item)
    const link = elementsOf(item).find((k) => classesOf(k).includes('salt-nav__link'))
    const label = link ? textOf(link) : ''
    if (layout === undefined) {
      // An item that reads no single entry cannot be checked against one, so it may not draw a
      // mega menu at all: otherwise renaming its link would switch off every check below.
      const drawsMega = hasAttr(item, 'data-mega') || (submenu ? descendants(submenu) : []).some((d) => MEGA_PARTS.some((name) => classesOf(d).includes(name)) || hasAttr(d, 'aria-labelledby') || hasAttr(d, 'aria-describedby'))
      if (drawsMega) fail(`${at}.html: the menu item "${label}" draws a mega menu, but no single entry in the case's menu has that label (site-header.json)`)
      continue
    }
    const children = (input.site?.header?.menu ?? []).find((m) => m?.label === label)?.children ?? []
    const submenuId = attr(submenu, 'id') ?? ''
    elementsOf(submenu).filter((k) => classesOf(k).includes('salt-nav__subitem')).forEach((li, i) => {
      const sublink = elementsOf(li).find((k) => classesOf(k).includes('salt-nav__sublink'))
      if (!sublink) return
      const kids = elementsOf(sublink)
      const part = (name) => kids.filter((k) => classesOf(k).includes(name))
      const child = children[i] ?? {}
      const where = `${at}.html: ${label}'s link ${i + 1} (${child.label ?? textOf(sublink)})`
      if (layout === null) {
        if (MEGA_PARTS.some((name) => part(name).length) || hasAttr(sublink, 'aria-labelledby') || hasAttr(sublink, 'aria-describedby')) fail(`${where} draws a mega menu's picture, label or description, but its item is not set to open one with children`)
        return
      }
      const m = i + 1
      const [media, labels, descriptions] = MEGA_PARTS.map(part)
      if (media.length !== 1) fail(`${where} draws ${media.length} picture frames; a link in a mega menu draws one, empty when it has no picture`)
      else {
        const img = descendants(media[0]).find((d) => d.name === 'img')
        const record = isImage(c, child.image) ? input.media[child.image] : null
        if (record && !img) fail(`${where} draws no picture, but the case gives it the media item ${JSON.stringify(child.image)} (site-header.json, the picture rule)`)
        if (!record && img) fail(`${where} draws a picture, but the case gives it none: its frame is drawn empty (site-header.json, the picture rule)`)
        if (record && img && imageTable && attr(img, 'src') !== sourcesOf(imageTable, record, attr(img, 'sizes') ?? '').src) fail(`${where} draws ${attr(img, 'src')}; it draws the media item ${JSON.stringify(child.image)}`)
      }
      const labelId = `${submenuId}-label-${m}`
      if (labels.length !== 1) fail(`${where} draws ${labels.length} label spans; a link in a mega menu draws one, which its aria-labelledby names`)
      else {
        if (textOf(labels[0]) !== String(child.label ?? '').replace(/\s+/g, ' ').trim()) fail(`${where}'s label reads "${textOf(labels[0])}"; the case gives "${child.label}"`)
        if (attr(labels[0], 'id') !== labelId || attr(sublink, 'aria-labelledby') !== labelId) fail(`${where}'s label is ${attr(labels[0], 'id') ?? 'unnamed'} and the link's aria-labelledby ${attr(sublink, 'aria-labelledby') ?? 'missing'}; both are ${labelId} (SC-012)`)
      }
      const descriptionId = `${submenuId}-description-${m}`
      if (!filledText(child.description)) {
        if (descriptions.length || hasAttr(sublink, 'aria-describedby')) fail(`${where} draws a description or aria-describedby, but the case gives the link no description`)
      } else if (descriptions.length !== 1) fail(`${where} draws ${descriptions.length} description spans; the case gives it a description, drawn once and named by aria-describedby`)
      else {
        if (textOf(descriptions[0]) !== child.description.replace(/\s+/g, ' ').trim()) fail(`${where}'s description reads "${textOf(descriptions[0])}"; the case gives "${child.description}", drawn in full`)
        if (attr(descriptions[0], 'id') !== descriptionId || attr(sublink, 'aria-describedby') !== descriptionId) fail(`${where}'s description is ${attr(descriptions[0], 'id') ?? 'unnamed'} and the link's aria-describedby ${attr(sublink, 'aria-describedby') ?? 'missing'}; both are ${descriptionId} (SC-012)`)
      }
    })
  }
  // And each entry set to open a mega menu with children is drawn by an item that reads it, in
  // each copy of the menu the case draws (the bar's and the drawer's): one copy reading the entry
  // must not let the other drop it.
  const navCopies = new Map()
  for (const item of every().filter((e) => e.name === 'li' && classesOf(e).includes('salt-nav__item'))) {
    let nav = c.parents.get(item)
    while (nav && nav.name !== 'nav') nav = c.parents.get(nav)
    const link = elementsOf(item).find((k) => classesOf(k).includes('salt-nav__link'))
    if (!navCopies.has(nav)) navCopies.set(nav, [])
    if (link) navCopies.get(nav).push(textOf(link))
  }
  for (const [nav, navLabels] of navCopies) {
    if (!navLabels.length) continue
    const copy = nav ? `${attr(nav, 'id') ?? describe(nav)} menu` : 'header menu'
    for (const entry of input.site?.header?.menu ?? []) {
      if (entry?.mega !== true || !Array.isArray(entry.children) || entry.children.length === 0) continue
      if (!navLabels.includes(entry.label)) fail(`${at}.html: the case's menu entry "${entry.label}" is set to open a mega menu, but no menu item in the ${copy} reads that label (site-header.json)`)
    }
  }

  // A section's call to action takes the site's arrow, in its label span, when the site supplies
  // one; every other button never does (button.json).
  const ARROWED = ['salt-hero__actions', 'salt-cta__actions', 'salt-media-text__actions', 'salt-process__step', 'salt-showcase__view-all']
  for (const el of [root, ...descendants(root)].filter((e) => classesOf(e).includes('salt-button'))) {
    const arrowed = elementsOf(el).some((k) => classesOf(k).includes('salt-button__label'))
    const parent = c.parents.get(el)
    const callToAction = el.name === 'a' && parent && ARROWED.some((k) => classesOf(parent).includes(k))
    const wants = callToAction && filledText(input.site?.arrow)
    if (wants && !arrowed) fail(`${at}.html: ${describe(el)} "${textOf(el)}" draws no arrow, but the site supplies one (button.json)`)
    if (!wants && arrowed) fail(`${at}.html: ${describe(el)} "${textOf(el)}" draws an arrow, which ${callToAction ? 'the site does not supply' : 'only a section\'s call to action takes'} (button.json)`)
  }

  const all = [root, ...descendants(root)]
  const ctx = input.context
  // Anywhere else the arrow is drawn (a card's title link, a list's link), it is the site's own:
  // with none supplied, no arrow is drawn (arrow.json, zeroState).
  if (!filledText(input.site?.arrow)) {
    const drawn = all.find((el) => classesOf(el).includes('salt-arrow'))
    if (drawn) fail(`${at}.html: ${describe(c.parents.get(drawn) ?? drawn)} draws an arrow, but the case's site supplies none (arrow.json)`)
  }
  const ids = new Map()
  // The contact form's challenge and its two tokens come from the form's own response to a send,
  // never from the page as first drawn, which may be cached (contact-form.json, SC-025). This holds
  // for every case that draws the form, whatever kind it is, and the case must say which it is.
  if (all.some((el) => el.name === 'form' && classesOf(el).includes('salt-contact__form'))) {
    const form = input.route?.form
    const named = (name) => all.filter((el) => attr(el, 'name') === name).length
    const drawn = [named('challengeAnswer'), named('challengeToken'), named('formToken')]
    const whole = drawn.every((n) => n === 1)
    if (!isObject(form)) fail(`${at}.json: the case draws the contact form, so route.form must say how: its state and whether the response issued a challenge (contact-form.json)`)
    else if (!FORM_STATES.includes(form.state)) fail(`${at}.json: route.form.state is ${JSON.stringify(form.state)}; it is one of ${FORM_STATES.join(', ')}`)
    else if (typeof form.challenge !== 'boolean') fail(`${at}.json: route.form.challenge must be true or false: whether the response issued the challenge and its tokens`)
    else if (!whole && drawn.some((n) => n > 0)) fail(`${at}.html: the challenge field and its two tokens (challengeToken, formToken) are drawn together, once each, or not at all (contact-form.json)`)
    else if (form.state === 'open' && (form.challenge || whole)) fail(`${at}: the form as first drawn (route.form.state open) carries no challenge and no token: they come from the form's own response, never a page that may be cached (contact-form.json, SC-025)`)
    else if (form.challenge !== whole) fail(`${at}.html: the challenge and its tokens are drawn when the response issued them (route.form.challenge), and only then (contact-form.json)`)
  }
  // A result is one stat string, so the stat it draws has no suffix span (card.json, SC-025).
  for (const el of all.filter((e) => classesOf(e).includes('salt-stat__suffix'))) {
    for (let p = c.parents.get(el); p; p = c.parents.get(p)) {
      if (['salt-showcase__results', 'salt-case-study-view__results'].some((k) => classesOf(p).includes(k))) fail(`${at}.html: ${describe(el)} splits a result; a result is one stat string, drawn whole as the stat's value (card.json, SC-025)`)
    }
  }
  if (c.kind === 'section') {
    // Headings (section#labelled-by, section#heading-level, section#body-heading-base).
    const headingId = `${anchor}__heading`
    const naming = all.filter((el) => attr(el, 'id') === headingId)
    const headings = all.filter((el) => HEADING.test(el.name))
    if (naming.length) {
      const h = naming[0]
      if (!HEADING.test(h.name)) fail(`${at}.html: ${headingId} is on ${describe(h)}, not a heading`)
      else if (Number(h.name[1]) !== ctx.headingLevel) fail(`${at}.html: the section heading is ${h.name}; the plan gives level ${ctx.headingLevel} (section#heading-level)`)
      if (root.name !== 'section' || attr(root, 'aria-labelledby') !== headingId) fail(`${at}.html: a section with a heading is a section element with aria-labelledby="${headingId}" (section#labelled-by)`)
    } else {
      if (root.name !== 'div' || hasAttr(root, 'aria-labelledby')) fail(`${at}.html: a section with no heading renders as a div with no aria-labelledby (section#labelled-by)`)
      if (doc.headings?.labelledBy && bindings.has(doc.headings.role) && HEADING.test(bindings.get(doc.headings.role)[0].name)) {
        fail(`${at}.html: the ${doc.headings.role} heading carries no id ${headingId}`)
      }
    }
    // The body base is the section heading's level, or 1 when the section draws none (SC-025).
    checkBody(c, `${at}.html`, 'the body', naming.length ? ctx.headingLevel : 1, headings.filter((h) => !naming.includes(h)), naming.length > 0, doc)
    if (headings.filter((h) => h.name === 'h1').length > (naming[0]?.name === 'h1' ? 1 : 0)) fail(`${at}.html: an h1 that is not the section heading claiming it (section#single-h1)`)

    // Ids (SC-012).
    const own = new RegExp(`^${escapeRe(anchor)}__[a-z0-9]+(-[a-z0-9]+)*$`)
    for (const el of all) {
      const id = attr(el, 'id')
      if (id === undefined) continue
      if (ids.has(id)) fail(`${at}.html: id ${id} is drawn twice`)
      ids.set(id, el)
      if (el === root ? id !== anchor : !own.test(id)) fail(`${at}.html: id ${id} is not ${el === root ? `the anchor ${anchor}` : `${anchor}__<part>`} (SC-012)`)
    }
    for (const el of all) {
      for (const name of ['aria-labelledby', 'aria-describedby', 'aria-controls', 'for']) {
        for (const ref of (attr(el, name) ?? '').split(/\s+/).filter(Boolean)) if (!ids.has(ref)) fail(`${at}.html: ${describe(el)} ${name} points at ${ref}, which is not drawn`)
      }
    }

  } else {
    // A view has one h1, its title (section#single-h1); every other heading ranks below it. The
    // chrome draws no h1: the page's belongs to its main.
    const h1s = all.filter((el) => el.name === 'h1')
    const title = doc.headings?.role ? bindings.get(doc.headings.role)?.[0] : undefined
    if ((c.kind === 'view' || c.kind === 'page') && (h1s.length !== 1 || (title && HEADING.test(title.name) && h1s[0] !== title))) fail(`${at}.html: a ${c.kind} draws exactly one h1${c.kind === 'view' ? `, its ${doc.headings?.role ?? 'title'}` : ', a section\'s or the fallback heading'} (section#single-h1); this draws ${h1s.length}`)
    if (c.kind === 'chrome' && h1s.length) fail(`${at}.html: the ${doc.id} draws an h1; the page's h1 belongs to its main (section#single-h1)`)
    // A section nested in a view keeps the body rule: its own heading ranks at the plan's level
    // (2, under the view's h1) and every heading inside it ranks below that (section#body-heading-base).
    // A nested section always has its settled id; the case study's header band, drawn as a band
    // but no section, has none and holds the view's h1.
    for (const nested of all.filter((el) => classesOf(el).includes('salt-section') && attr(el, 'id') !== undefined)) {
      const inside = descendants(nested).filter((el) => HEADING.test(el.name))
      const own = inside.find((el) => attr(el, 'id') === `${attr(nested, 'id')}__heading`)
      // In a view the nested heading is h2, under the view's h1; on a page it is the plan's level.
      const level = c.nested?.headingLevel ?? (c.kind === 'page' ? 1 : 2)
      const base = own ? Number(own.name[1]) : 1
      if (own && base !== level) fail(`${at}.html: the nested section ${attr(nested, 'id')}'s heading is ${own.name}; the plan gives it h${level} (section#heading-level)`)
      checkBody(c, `${at}.html`, `the nested section ${attr(nested, 'id')}'s body`, base, inside.filter((h) => h !== own), Boolean(own), c.nested ? markup.get(c.nested.section) : undefined)
    }
    // Ids (SC-012): a landmark id, a nested section's anchor, or <owner>__<part> with the owner a
    // vocabulary id or one of those anchors.
    const anchors = new Set(all.filter((el) => classesOf(el).includes('salt-section')).map((el) => attr(el, 'id')).filter(Boolean))
    if (anchors.size && !c.nested) fail(`${at}.json: the ${doc.id} nests a section, so document.listing (a view) or document.sections (a page) must describe it (its section, values, track and index)`)
    // The nested section's heading is its values' heading, word for word.
    if (c.nested && filledText(c.values.heading)) {
      const heading = all.find((el) => attr(el, 'id') === `${c.anchor}__heading`)
      // White space collapsed alike on both sides, as textOf reads the drawn heading.
      const want = c.values.heading.replace(/\s+/g, ' ').trim()
      if (heading && textOf(heading) !== want) fail(`${at}.html: the nested section's heading reads ${JSON.stringify(textOf(heading))}; its values give ${JSON.stringify(want)}`)
    }
    const owners = drawnBy(doc.id)
    for (const el of all) {
      const id = attr(el, 'id')
      if (id === undefined) continue
      if (ids.has(id)) fail(`${at}.html: id ${id} is drawn twice`)
      ids.set(id, el)
      const owned = /^([a-z0-9]+(?:-[a-z0-9]+)*)__[a-z0-9]+(-[a-z0-9]+)*$/.exec(id)
      // A landmark id belongs on its landmark element only; a section anchored with one takes the
      // -section suffix (SC-013), so a nested section never carries it.
      if (landmarks.has(id)) {
        if (classesOf(el).includes('salt-section')) fail(`${at}.html: a section anchored with the landmark id ${id} renders as ${id}-section (section#anchors, SC-013)`)
        else if (!LANDMARK_ON[id]?.(el)) fail(`${at}.html: the landmark id ${id} is on ${describe(el)}, not its landmark element`)
        continue
      }
      if (anchors.has(id) && SLUG.test(id)) continue
      // An owner is this file, a component it draws, or a section nested in it (SC-012).
      if (!(owned && (owners.has(owned[1]) || anchors.has(owned[1])))) {
        fail(`${at}.html: id ${id} is not a landmark id, a section's anchor or <owner>__<part> owned by ${doc.id}, a component it draws or a section nested in it (SC-012)`)
      }
    }
    for (const el of all) {
      for (const name of ['aria-labelledby', 'aria-describedby', 'aria-controls', 'for']) {
        for (const ref of (attr(el, name) ?? '').split(/\s+/).filter(Boolean)) if (!ids.has(ref)) fail(`${at}.html: ${describe(el)} ${name} points at ${ref}, which is not drawn`)
      }
    }
  }

  // Images (SC-007, section#priority-media).
  for (const el of all) if (el.name === 'picture' || el.name === 'source') fail(`${at}.html: <${el.name}> is never drawn; an image is one img (SC-007)`)
  const imgs = all.filter((el) => el.name === 'img')
  for (const img of imgs) {
    for (const name of ['src', 'srcset', 'sizes', 'width', 'height', 'alt']) if (!hasAttr(img, name)) fail(`${at}.html: an img lacks ${name} (SC-007)`)
    for (const name of ['width', 'height']) if (hasAttr(img, name) && !/^[1-9][0-9]*$/.test(attr(img, name))) fail(`${at}.html: an img's ${name} is not a whole number of pixels`)
    // The slot's default sizes, srcset and src (contract/image-sizes.json, SC-016).
    if (!imageTable) continue
    const ancestors = []
    for (let p = c.parents.get(img); p; p = c.parents.get(p)) ancestors.push(p)
    const placed = slotOf(img, ancestors, doc.id, (f) => effective(c, f))
    if (!placed) { fail(`${at}.html: ${describe(img)} takes no slot in contract/image-sizes.json's placements`); continue }
    // A drawn slot (the logo) sizes from its own record, matched by the URL template.
    // A drawn slot (the logo) sizes from its own record: the one whose template, filled with a
    // whole number of pixels, is exactly the src.
    const drawnRecord = imageTable.slots[placed.slot]?.drawn && Object.values(input.media ?? {}).find((m) => {
      const [pre, post, ...more] = (m.url ?? '').split('{width}')
      const src = attr(img, 'src') ?? ''
      return post !== undefined && !more.length && src.length > pre.length + post.length && src.startsWith(pre) && src.endsWith(post) &&
        /^[1-9][0-9]*$/.test(src.slice(pre.length, src.length - post.length))
    })
    if (imageTable.slots[placed.slot]?.drawn && !drawnRecord) { fail(`${at}.html: ${describe(img)} src ${attr(img, 'src')} fills no media record's template exactly`); continue }
    // The band is the section's: the case's own, or, in a view, the nested section's data-width.
    const band = placed.fixedBand ?? effectiveSetting(c, 'width') ?? attr(ancestors.find((a) => classesOf(a).includes('salt-section')) ?? { attrs: [] }, 'data-width')
    const sizes = drawnRecord ? drawnSizes(imageTable, placed.slot, drawnRecord, input.site?.logoHeight) : sizesOf(imageTable, placed, band)
    if (attr(img, 'sizes') !== sizes) { fail(`${at}.html: ${describe(img)} sizes="${attr(img, 'sizes')}"; its slot (${placed.slot}${placed.band ? `, band ${band}` : ''}${placed.columns ? `, ${placed.columns} columns` : ''}) gives "${sizes}"`); continue }
    const record = Object.values(input.media ?? {}).find((m) => typeof m.url === 'string' && sourcesOf(imageTable, m, sizes).src === attr(img, 'src'))
    if (!record) { fail(`${at}.html: ${describe(img)} src ${attr(img, 'src')} is not the widest candidate of any media record the case holds`); continue }
    const want = sourcesOf(imageTable, record, sizes)
    if (attr(img, 'srcset') !== want.srcset) fail(`${at}.html: ${describe(img)} srcset is not the candidates contract/image-sizes.json gives for its sizes: ${want.srcset}`)
    for (const name of ['width', 'height']) if (attr(img, name) !== String(record[name])) fail(`${at}.html: ${describe(img)} ${name} is ${attr(img, name)}; the media record says ${record[name]}`)
  }
  const priority = imgs.filter((img) => attr(img, 'fetchpriority') === 'high')
  if (priority.length > 1) fail(`${at}.html: ${priority.length} images claim fetchpriority=high; at most one does (section#priority-media)`)
  for (const img of imgs) {
    const isPriority = priority.includes(img)
    // The header logo is above the fold on every page, so the default scheme's is eager, never
    // lazy (SC-019), and the other scheme's is lazy, so a page fetches no logo it hides (SC-025).
    // No case names a site whose default scheme is dark, so the default here is light.
    let inHeader = false
    for (let p = c.parents.get(img); p; p = c.parents.get(p)) if (p.name === 'header' && classesOf(p).includes('salt-header')) inHeader = true
    const headerLogo = classesOf(img).includes('salt-logo__image') && inHeader
    const otherScheme = headerLogo && classesOf(img).includes('salt-logo__dark')
    const loading = headerLogo && !otherScheme ? 'eager' : 'lazy'
    if (isPriority && hasAttr(img, 'loading')) fail(`${at}.html: the priority image carries loading; it is never lazy (SC-007)`)
    if (!isPriority && attr(img, 'loading') !== loading) fail(`${at}.html: ${loading === 'eager' ? 'the header logo of the default scheme is above the fold, so it must be loading="eager" (SC-019)' : otherScheme ? 'the header logo of the scheme the page does not arrive in must be loading="lazy", so it is not fetched unshown (site-logo.json, SC-025)' : 'an img that is not the priority image must be loading="lazy" (section#priority-media)'}`)
  }
  const backgroundImg = bindings.get('background')?.[0]
  // A role, or the roles the first item may sit in (the carousel's track, list or lone card).
  // A page's priority image is its first section's, by that section's own rule (review of #14, 6).
  const role = (c.kind === 'page' && c.nested ? markup.get(c.sectionId).priorityMedia : doc.priorityMedia)?.role
  const within = arr(role ?? []).flatMap((r) => bindings.get(r) ?? []).flatMap((el) => (el.name === 'img' ? [el] : descendants(el).filter((d) => d.name === 'img')))
  const expected = !ctx.priorityMedia ? null : backgroundImg ?? (within.length ? (c.kind === 'view' ? within.slice(0, 1) : within) : null)
  if (!ctx.priorityMedia && priority.length) fail(`${at}.html: the plan grants no priority media, but an img carries fetchpriority=high`)
  if (expected && !(Array.isArray(expected) ? expected.includes(priority[0]) : priority[0] === expected)) {
    fail(`${at}.html: the priority image must be ${backgroundImg ? 'the section background' : `in ${c.kind === 'page' ? c.sectionId : doc.id}'s ${role}`} (section#priority-media)`)
  }
  if (ctx.priorityMedia && !expected && priority.length) fail(`${at}.html: an img claims priority, but ${doc.id}'s markup gives priority to none here`)
}

// ── 4. The normaliser ─────────────────────────────────────────────────────────────────────────
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'])
const esc = (v) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
function raw(node) {
  if (node.type === 'text') return esc(node.value)
  const inner = node.children.map(raw).join('')
  if (node.name === '#root') return inner
  const attrs = node.attrs.map(([n, v]) => ` ${n}="${esc(v)}"`).join('')
  return VOID.has(node.name) ? `<${node.name}${attrs}>` : `<${node.name}${attrs}>${inner}</${node.name}>`
}

const declaredMask = (el, name, insideForm) =>
  (name === 'action' && el.name === 'form' && classesOf(el).includes('salt-contact__form')) ||
  (insideForm && name === 'value' && el.name === 'input' && attr(el, 'type') === 'hidden' && ['formToken', 'challengeToken'].includes(attr(el, 'name')))

// An icon's fill and stroke are artwork, dropped by design (SC-024); the markup check above still
// holds each to the values icon.json allows. Held here as the form's masks are.
const declaredArtwork = (el, name) => el.name === 'svg' && classesOf(el).includes('salt-icon') && (name === 'fill' || name === 'stroke')

function checkNormaliser(c) {
  if (!c.renders) return
  const canonical = normalise(c.html)
  if (normalise(canonical) !== canonical) fail(`${c.at}.html: normalise is not idempotent on it`)
  const tree = parse(c.html)
  if (normalise(raw(tree)) !== canonical) fail(`${c.at}.html: normalise changes its verdict when the same tree is reserialised`)
  const visit = (el, inForm) => {
    const inside = inForm || (el.name === 'form' && classesOf(el).includes('salt-contact__form'))
    // Icon artwork is dropped by design (SC-007); everything else must count.
    if (el.name === 'svg' && classesOf(el).includes('salt-icon')) { mutate(el, inside); return }
    mutate(el, inside)
    for (const child of elementsOf(el)) visit(child, inside)
  }
  const mutate = (el, inside) => {
    for (let k = 0; k < el.attrs.length; k++) {
      const saved = el.attrs
      const [name, value] = saved[k]
      if (declaredArtwork(el, name)) continue
      // The contact form's declared per-request values are masked by design (SC-016): another
      // value is no difference, but a missing or empty one is. The list is the contract's, held
      // here rather than asked of the normaliser, so a normaliser that masks more is caught.
      const masked = declaredMask(el, name, inside)
      for (const [what, attrs] of [
        ['removing', saved.filter((_, x) => x !== k)],
        ...(masked ? [['emptying', saved.map((a, x) => (x === k ? [name, ''] : a))]] : []),
        ...(masked ? [] : [['changing', saved.map((a, x) => (x === k ? [name, `${value}-mutated`] : a))]]),
      ]) {
        el.attrs = attrs
        if (normalise(raw(tree)) === canonical) fail(`${c.at}.html: ${what} ${name} on ${describe(el)} does not change normalise's output; the normaliser hides a real difference`)
        el.attrs = saved
      }
    }
  }
  for (const el of elementsOf(tree)) visit(el, false)
}

// ── The normaliser's containers agree with the stylesheets ──────────────────────────────────────
{
  const derived = existsSync(path.join(dir, 'styles')) ? containersFrom(path.join(dir, 'styles')) : []
  const listed = [...(CONTAINERS ?? [])].sort()
  for (const c of derived.filter((x) => !listed.includes(x))) fail(`normalise.mjs: the stylesheets make .${c} a flex or grid container, but CONTAINERS lacks it (run node scripts/salt_normalise_containers.mjs --write)`)
  for (const c of listed.filter((x) => !derived.includes(x))) fail(`normalise.mjs: CONTAINERS lists ${c}, which the stylesheets do not make a flex or grid container (run node scripts/salt_normalise_containers.mjs --write)`)
}

// ── Run ───────────────────────────────────────────────────────────────────────────────────────
for (const c of cases) {
  if (!markup.has(c.section) || !c.kind) { fail(`${c.at}: ${c.section} is not a section, the site-header or site-footer, or a view in contract/sections.json`); continue }
  if (!checkInput(c)) continue
  checkMarkup(c)
  checkNormaliser(c)
}

// ── 1. Coverage ───────────────────────────────────────────────────────────────────────────────
const used = { tone: new Set(), toneDark: new Set(), spacing: new Set(), width: new Set() }
for (const s of vocab.sections) {
  const mine = cases.filter((c) => c.section === s.id && c.kind === 'section' && c.fieldsDoc)
  if (!mine.length) { fail(`section ${s.id} has no fixtures (fixtures/${s.id}/<case>.json and .html)`); continue }
  for (const v of s.variants ?? []) {
    for (const o of v.options) {
      if (!mine.some((c) => effective(c, v.field) === o.value && c.renders)) fail(`section ${s.id}: no case renders ${v.field} ${o.value}`)
    }
  }
  const zero = markup.get(s.id)?.zeroState ?? ''
  if (!/^Never\b/.test(zero) && !mine.some((c) => c.renders === false)) fail(`section ${s.id}: no case renders nothing (its zero state: ${zero})`)
  if (!mine.some((c) => c.renders && effectiveSetting(c, 'tone') === 'surface-inverse')) fail(`section ${s.id}: no case on the inverse band (tone surface-inverse)`)
  for (const c of mine.filter((x) => x.renders)) for (const k of Object.keys(used)) used[k].add(c.input.values?.settings?.[k] ?? (k === 'toneDark' ? undefined : effectiveSetting(c, k)))
}
// A view's variants the site sets: every option its entry offers is drawn by a case.
for (const e of vocab.views ?? []) {
  for (const v of e.variants ?? []) {
    const mv = (markup.get(e.id)?.variants ?? []).find((x) => x.field === v.field)
    if (!mv?.site) continue
    for (const o of v.options) if (!cases.some((c) => c.section === e.id && c.renders && siteVariant(c, mv) === o.value)) fail(`view ${e.id}: no case renders ${v.field} ${o.value} (site.${mv.site}.${v.field})`)
  }
}
for (const id of REQUIRED_FILES) {
  if (!cases.some((c) => c.section === id && c.renders)) fail(`${id} has no fixtures (fixtures/${id}/<case>.json and .html), which SC-018 and SC-021 require before 1.0.0`)
}
for (const f of settingsFile.fields.filter((x) => Object.keys(used).includes(x.name))) {
  for (const o of f.options) if (!used[f.name].has(o.value)) fail(`no case renders settings.${f.name} ${o.value}`)
}

if (fails.length) {
  for (const f of fails) console.log(`✗ ${f}`)
  process.exit(1)
}
const rendering = cases.filter((c) => c.renders).length
const files = (kind) => new Set(cases.filter((c) => c.kind === kind).map((c) => c.section)).size
console.log(`PASS: ${cases.length} fixture case(s) over ${files('section')} section(s), ${files('chrome')} chrome file(s), ${files('view')} view(s) and ${files('page')} page file (${rendering} rendering, ` +
  `${cases.length - rendering} rendering nothing): every section input valid against its fields and every other well formed, every expected HTML valid against ` +
  'its markup, every variant option covered; normalise is idempotent and no one-attribute change survives it.')
