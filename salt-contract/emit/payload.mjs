// The Payload emitter: each section's field half, as the Payload `Block` config Salt for Next.js
// composes into its pages collection, generated from contract/fields.
//
// ── A runtime function, not generated source ─────────────────────────────────────────────────
//
// Payload's conditions are functions (`admin.condition`), so the output cannot be plain JSON. Of
// the two ways round that, this is a function the consumer calls when it builds its config,
// `toPayloadBlocks(options)`, returning config objects whose conditions are closures over the
// contract's clauses. Generated TypeScript was the alternative and costs more for nothing: a
// second artefact to commit and keep formatted, a code printer to maintain, and a generated file
// that can be edited by hand and drift silently. Here the closures are the only thing JSON cannot
// carry, and each field also records the clauses it was built from under `custom.salt`, so
// `payloadSnapshot(options)` is the same objects through JSON.stringify: functions and the rich
// text editor drop out, the declarative condition stays. That snapshot is what the consumer
// commits and `checkPayloadSnapshot` diffs, so a renamed field fails the consumer's check before
// anything type-checks.
//
// Pure data: no Payload import, and nothing read but the contract's own files. What the contract
// leaves to the platform is the consumer's to add; `custom.salt` says what each field was
// generated from so it can. A validator is a function and drops out of the snapshot. The keys that
// do reach it (admin components, hooks, initCollapsed, a radio's layout) are PLATFORM_ADDITIONS
// below, the one list `checkPayloadSnapshot` leaves out of the comparison (SC-023); a key outside
// it still fails.
//
// ── Conditions are not compared in 1.0.0 (SC-023) ────────────────────────────────────────────
//
// `admin.condition` is a function, so it is in neither the committed snapshot nor the regenerated
// one. What `checkPayloadSnapshot` sees is the record: the clauses a field carries under
// `custom.salt.condition`, compared like any other generated value, so a snapshot that drops,
// adds or changes that record fails. What it does not see is the function. Whether a field has an
// `admin.condition` at all, and what it does, are both invisible: a consumer that drops a
// generated condition, adds one of its own to a field the contract shows always, or shows a field
// at other times than the clauses say, passes in each case, with or without one of its additions
// on the same field. (A field whose only admin content is a condition serialises as an empty
// `admin`; the check reads an empty `admin` and an absent one as the same thing, on both sides.)
// Whether a consumer's conditions behave as the contract's is therefore not part of conformance
// to 1.0.0; a comparison may come in a later minor.
//
// Byte-stable: objects are built in the contract's order with a fixed key order, and nothing reads
// the clock, the environment or the file system's listing order.
import { readFileSync, writeFileSync } from 'node:fs'

import { allowedFor, categorisedSources, categorySources, clauseHolds, clauses, collectionQueryShape, diffSnapshots, hasVisibleText,
  isFilled, isMainModule, LINK_SHAPE, loadContract, modeAllowed, normaliseLineEndings, parseEmitterArguments, planSections,
  listedSources, resolveCollection, siblingValue, sourceValues, SOURCES, DEFAULT_SOURCES, TEAM_TICK, withSwitches } from './_contract.mjs'

/**
 * Each source's Payload collection and category taxonomy, as Salt for Next.js names them by
 * default. A site that renames a module passes `sources`. Whether a source has categories is the
 * contract's (SC-010, categorisedSources); `taxonomy` only names the collection holding them, and
 * locations' `areas` is the name Salt for Next.js owes. Team has no categories (SC-027), like
 * testimonials, so it names none.
 */
export const SOURCE_DEFAULTS = {
  services: { collection: 'services', taxonomy: 'service-categories' },
  'case-studies': { collection: 'case-studies', taxonomy: 'case-study-types' },
  testimonials: { collection: 'testimonials', taxonomy: null },
  posts: { collection: 'posts', taxonomy: 'topics' },
  team: { collection: 'users', taxonomy: null },
  faqs: { collection: 'faqs', taxonomy: 'faq-categories' },
  locations: { collection: 'locations', taxonomy: 'areas' },
  // The record collections (SC-035): off unless the site names them. Sectors take `pages: true`
  // for the sector pages switch (the owner's ruling of 15/12/2026 on sectors); off, no route.
  clients: { collection: 'clients', taxonomy: null },
  sectors: { collection: 'sectors', taxonomy: null },
}

const snake = (s) => s.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/-/g, '_').toLowerCase()
const pascal = (s) => s.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('')

// ── Conditions ─────────────────────────────────────────────────────────────────────────────────

export { hasVisibleText, isFilled }

/** Whether every clause holds for these siblings, each read by siblingValue. */
export function clausesHold(list, siblingData, defaults = {}) {
  return list.every((c) => clauseHolds(c, siblingValue(siblingData, c.field, defaults)))
}

const conditionFor = (list, defaults) => (_data, siblingData) => clausesHold(list, siblingData, defaults)

// ── Fields ─────────────────────────────────────────────────────────────────────────────────────

function sourcesFrom(options) {
  const given = options.sources
  const installed = given ? SOURCES.filter((s) => s in given) : DEFAULT_SOURCES
  const sources = Object.fromEntries(installed.map((s) => [s, { ...SOURCE_DEFAULTS[s], ...(given?.[s] ?? {}) }]))
  if (sources.team) {
    const auth = options.usersSlug ?? SOURCE_DEFAULTS.team.collection
    if (given?.team?.collection && given.team.collection !== auth) throw new Error('sources.team.collection must be the native users collection (usersSlug)')
    sources.team.collection = auth
  }
  return sources
}

/**
 * The vocabularies more than one select offers, each with the one Postgres type that holds it
 * (salt-nextjs BD-035, SC-023): selects offering the same values in the same order share a type,
 * so the columns of five sections are one `enum_grid_columns` and not five types alike. The name
 * is fixed here, not taken from a field's path, so it does not change with the sections a site
 * emits. The shared settings, a link's parts and a collection-query's parts are one type each
 * already, named by their scope. The site's icons are the exception BD-035 makes: the options are
 * the site's, not a vocabulary of the contract's, and each icon select keeps a type of its own.
 */
export const VOCABULARIES = {
  enum_grid_columns: ['2', '3', '4'],
  enum_button_style: ['primary', 'secondary', 'ghost'],
  enum_alignment: ['left', 'centre'],
  enum_media_side: ['left', 'right'],
}

function enumNameFor(ctx, name, values) {
  if (ctx.enumPrefix) return `${ctx.enumPrefix}_${snake(name)}`
  const shared = values && Object.keys(VOCABULARIES).find((n) => VOCABULARIES[n].join('\0') === values.join('\0'))
  return shared ?? `enum_${[ctx.scope, ...ctx.path, name].map(snake).join('_')}`
}

const defaultsOf = (fields) =>
  Object.fromEntries(fields.filter((f) => f.default !== undefined).map((f) => [f.name, f.default]))

function convertFields(fields, ctx) {
  const defaults = defaultsOf(fields)
  return fields.map((f) => convertField(f, { ...ctx, defaults, siblings: fields }))
}

function convertField(f, ctx) {
  const { options } = ctx
  const salt = {}
  const admin = {}
  const out = { name: f.name }
  if (f.description) admin.description = f.description
  // planSections has validated every condition; this only reads them.
  const list = clauses(f.condition)
  if (list.length) {
    salt.condition = list
    admin.condition = conditionFor(list, ctx.defaults)
  }
  if (f.deprecated) salt.deprecated = f.deprecated
  // A target is never refused, so it is no Payload setting, only the count's to show (ID-3969).
  if (f.target !== undefined) salt.target = f.target
  const below = { ...ctx, path: [...ctx.path, f.name] }

  switch (f.type) {
    case 'text':
    case 'textarea':
      out.type = f.type
      out.label = f.label
      if (f.required) out.required = true
      if (f.maxLength !== undefined) out.maxLength = f.maxLength
      if (f.default !== undefined) out.defaultValue = f.default
      if (f.format) salt.format = f.format
      if (f.maxLines !== undefined) salt.maxLines = f.maxLines
      break
    case 'rich-text': {
      out.type = 'richText'
      out.label = f.label
      if (f.required) out.required = true
      const allowed = allowedFor(f, options.headings)
      salt.allowed = allowed
      if (!ctx.snapshot) {
        if (typeof options.richTextEditor !== 'function') {
          throw new Error(`${ctx.scope}.${[...ctx.path, f.name].join('.')} is rich text: pass richTextEditor(allowed), which returns the Payload editor for that allowed list`)
        }
        out.editor = options.richTextEditor(allowed)
      }
      break
    }
    case 'image':
      out.type = 'upload'
      out.label = f.label
      out.relationTo = options.mediaSlug ?? 'media'
      if (f.required) out.required = true
      if (f.many) {
        out.hasMany = true
        if (f.min !== undefined) out.minRows = f.min
        if (f.max !== undefined) out.maxRows = f.max
      }
      break
    case 'select': {
      // The contract says which selects are radios (the schema's control); its layout is the consumer's.
      out.type = f.control === 'radio' ? 'radio' : 'select'
      out.label = f.label
      if (f.required) out.required = true
      let opts = f.options
      if (f.optionsFrom === 'icons') {
        if (!Array.isArray(options.icons)) {
          throw new Error(`${ctx.scope}.${[...ctx.path, f.name].join('.')} offers the site's icons: pass icons, a list of { value, label }`)
        }
        salt.optionsFrom = 'icons'
        opts = options.icons
      }
      out.enumName = enumNameFor(ctx, f.name, f.optionsFrom ? null : opts.map((o) => o.value))
      out.options = opts.map((o) => ({ label: o.label, value: o.value }))
      if (f.default !== undefined) out.defaultValue = f.default
      break
    }
    case 'boolean':
      out.type = 'checkbox'
      out.label = f.label
      if (f.required) out.required = true
      if (f.default !== undefined) out.defaultValue = f.default
      break
    case 'number':
      out.type = 'number'
      out.label = f.label
      if (f.required) out.required = true
      if (f.min !== undefined) out.min = f.min
      if (f.max !== undefined) out.max = f.max
      if (f.step !== undefined) admin.step = f.step
      if (f.default !== undefined) out.defaultValue = f.default
      break
    case 'list':
      out.type = 'array'
      out.label = f.label
      if (f.required) out.required = true
      if (f.itemLabel) out.labels = { singular: f.itemLabel, plural: f.label }
      if (f.min !== undefined) out.minRows = f.min
      if (f.max !== undefined) out.maxRows = f.max
      if (f.rowLabel) {
        // A link names its row by its label (schema: rowLabel).
        const child = f.fields.find((c) => c.name === f.rowLabel)
        salt.rowLabel = child?.type === 'link' ? `${f.rowLabel}.label` : f.rowLabel
      }
      out.fields = convertFields(f.fields, below)
      break
    case 'group':
      out.type = 'group'
      out.label = f.label
      out.fields = convertFields(f.fields, below)
      break
    case 'relationship': {
      out.type = 'relationship'
      out.label = f.label
      // A link's document and a collection-query's parts have no `to`; their callers set it.
      if (f.to) {
        out.relationTo = f.to === 'users' ? options.usersSlug ?? SOURCE_DEFAULTS.team.collection : ctx.sources[f.to].collection
        if (f.to === 'team') out.filterOptions = { [TEAM_TICK]: { equals: true } }
        salt.to = f.to
        if (f.inverse && ctx.sources[ctx.collection === 'case-studies' ? f.to : ctx.collection]?.projects === true) {
          salt.inverse = f.inverse
        }
      } else if (ctx.link) {
        out.relationTo = [...(options.linkTo ?? ['pages'])]
      }
      if (f.required) out.required = true
      if (f.many) {
        out.hasMany = true
        if (f.min !== undefined) out.minRows = f.min
        if (f.max !== undefined) out.maxRows = f.max
      }
      break
    }
    case 'link': {
      out.type = 'group'
      out.label = f.label
      const withLabel = f.withLabel !== false
      if (!withLabel) salt.withLabel = false
      salt.link = true
      const shape = LINK_SHAPE.filter((p) => withLabel || p.name !== 'label').map((p) => {
        const { requiredWithLink, ...part } = p
        return requiredWithLink && f.required ? { ...part, required: true } : part
      })
      out.fields = convertFields(shape, { ...below, enumPrefix: 'enum_link', link: true })
      break
    }
    case 'collection-query':
      out.type = 'group'
      out.label = f.label
      Object.assign(salt, collectionQuery(f, out, below))
      break
    case 'topics': {
      // The record's own source's topics: a relationship to its taxonomy collection.
      const taxonomy = ctx.sources[ctx.collection]?.taxonomy
      if (!taxonomy) throw new Error(`${ctx.scope}.${f.name}: sources.${ctx.collection}.taxonomy: the contract gives ${ctx.collection} topics; name the collection that holds them`)
      out.type = 'relationship'
      out.label = f.label
      out.relationTo = taxonomy
      if (f.required) out.required = true
      if (f.many) out.hasMany = true
      salt.topicsOf = ctx.collection
      break
    }
    case 'date-time':
      // Stored in UTC; the site's time zone is applied when the date is drawn.
      out.type = 'date'
      out.label = f.label
      if (f.required) out.required = true
      admin.date = { pickerAppearance: 'dayAndTime' }
      break
    case 'time':
      // Payload has no picker that stores a time of day alone, so the contract's HH:MM is text;
      // the consumer adds its time picker (admin.components) and a validator.
      out.type = 'text'
      out.label = f.label
      if (f.required) out.required = true
      salt.format = 'time'
      break
    case 'sections': {
      out.type = 'blocks'
      out.label = f.label
      if (f.required) out.required = true
      out.blocks = sectionBlocks(ctx, f.sections)
      salt.sections = f.sections
      break
    }
    default:
      throw new Error(`${ctx.scope}.${f.name}: no Payload mapping for field type ${f.type}`)
  }
  if (Object.keys(admin).length) out.admin = admin
  if (Object.keys(salt).length) out.custom = { salt }
  return out
}

function collectionQuery(f, out, ctx) {
  const salt = {}
  let offered
  if (f.source) {
    offered = [f.source]
    salt.source = f.source
  } else {
    // The select comes narrowed by planSections, so its source values are the installed ones.
    offered = sourceValues(ctx.siblings.find((s) => s.name === f.sourceField))
    salt.sourceField = f.sourceField
  }
  const collections = offered.map((s) => ctx.sources[s].collection)
  if (offered.includes('team')) salt.userTick = TEAM_TICK
  const withCategories = categorySources(f, ctx.siblings, ctx.categorised)
  const taxonomies = withCategories.map((s) => {
    const taxonomy = ctx.sources[s].taxonomy
    if (!taxonomy) throw new Error(`sources.${s}.taxonomy: the contract gives ${s} categories (SC-010); name the collection that holds them`)
    return taxonomy
  })
  if (f.modes) salt.modes = f.modes
  if (f.max !== undefined) salt.max = f.max
  const shape = collectionQueryShape({ modes: f.modes, max: f.max, hasCategories: withCategories.length > 0 })
  const modeValues = shape[0].options.map((o) => o.value)
  // One Postgres type per vocabulary (salt-nextjs BD-035): the full mode set shares one name, a
  // narrowed set is named by its values.
  const modeEnum = modeValues.length === 3 ? 'enum_query_mode' : `enum_query_mode_${modeValues.map(snake).join('_')}`
  out.fields = convertFields(shape.map(({ part, ...p }) => p), { ...ctx, enumPrefix: 'enum_query' }).map((field) => {
    if (field.name === 'mode') {
      const mode = { ...field, enumName: modeEnum }
      if (!f.sourceField || withCategories.length === 0) return mode
      // By-category follows the block's source select (SC-010): hidden, and refused on save, while
      // it holds a source without categories. Payload passes the block as blockData; without it,
      // nothing is narrowed. A validate replaces Payload's own, so option membership is checked here.
      const select = ctx.siblings.find((s) => s.name === f.sourceField)
      const chosen = (blockData) => siblingValue(blockData, f.sourceField, { [f.sourceField]: select.default })
      const values = mode.options.map((o) => o.value)
      return {
        ...mode,
        filterOptions: ({ options, blockData }) =>
          (blockData ? options.filter((o) => modeAllowed(typeof o === 'string' ? o : o.value, chosen(blockData), withCategories)) : options),
        validate: (value, { blockData } = {}) => {
          if (value === undefined || value === null) return true
          if (!values.includes(value)) return `${value} is not one of its options`
          if (blockData && !modeAllowed(value, chosen(blockData), withCategories)) return 'By category needs a source with categories; choose another mode'
          return true
        },
        custom: { salt: { ...mode.custom?.salt, categoriesFor: withCategories } },
      }
    }
    if (field.name !== 'categories' && field.name !== 'items') return field
    const targets = field.name === 'categories' ? taxonomies : collections
    const relation = { ...field, relationTo: targets.length === 1 ? targets[0] : targets }
    const includesTeam = field.name === 'items' && offered.includes('team')
    const teamFilter = { [TEAM_TICK]: { equals: true } }
    if (includesTeam && targets.length === 1) relation.filterOptions = teamFilter
    if (field.name === 'categories' && f.sourceField) {
      // The picker shows only while the block's source select holds a source with categories
      // (SC-010). That select is on the block, a level above this group; Payload passes the block
      // to a condition as blockData, and without it the mode alone decides.
      const mode = relation.admin.condition
      const select = ctx.siblings.find((s) => s.name === f.sourceField)
      relation.admin = { ...relation.admin, condition: (data, siblingData, extra) => {
        if (!mode(data, siblingData)) return false
        if (!extra?.blockData) return true
        return withCategories.includes(siblingValue(extra.blockData, f.sourceField, { [f.sourceField]: select.default }))
      } }
      relation.custom = { salt: { ...relation.custom.salt, categoriesFor: withCategories } }
    }
    if (targets.length > 1) {
      // Several collections are offered by a sibling source select, so a picker offers only the
      // collection that select names. Its value lives on the block, a level above this group.
      const pick = (source) => (field.name === 'categories' ? ctx.sources[source]?.taxonomy : ctx.sources[source]?.collection)
      relation.filterOptions = ({ relationTo, blockData }) => {
        const chosen = blockData?.[f.sourceField]
        if (chosen !== undefined && chosen !== null && relationTo !== pick(chosen)) return false
        return includesTeam && relationTo === ctx.sources.team.collection ? teamFilter : true
      }
    }
    return relation
  })
  return salt
}

// ── Blocks ─────────────────────────────────────────────────────────────────────────────────────

function blocksOf(planned, base) {
  return planned.map(({ id, section, fields, settings }) => {
    const own = { ...base, scope: id, path: [] }
    const out = convertFields(fields, own)
    if (settings.length) {
      out.push({
        name: 'settings',
        type: 'group',
        label: 'Section settings',
        fields: convertFields(settings, { ...own, scope: 'section' }),
      })
    }
    return {
      slug: id,
      interfaceName: `${pascal(id)}Block`,
      labels: { singular: section.label, plural: section.label },
      fields: out,
    }
  })
}

// The blocks of a collection's sections field: those of its sections the site can carry, as the
// page's blocks are built; one whose sources the site lacks (an FAQ without faqs) is left out.
function sectionBlocks(ctx, ids) {
  const planned = planSections(ctx.contract, { installed: listedSources(ctx.sources) }).sections
  return blocksOf(ids.flatMap((id) => planned.filter((p) => p.id === id)), ctx)
}

function build(options, snapshot) {
  const contract = options.contract ?? loadContract()
  const sources = sourcesFrom(options)
  const plan = planSections(contract, { installed: listedSources(sources), sections: options.sections })
  const categorised = categorisedSources(contract)
  return blocksOf(plan.sections, { options, snapshot, sources, categorised, contract })
}

// Each installed source's collection fields: { slug, custom.salt.collection, fields }. A field
// whose relationship points at a source the site does not install is left out and named under
// custom.salt.leftOut, as Payload refuses a relationship to a collection it does not have.
function buildCollections(options, snapshot) {
  const contract = options.contract ?? loadContract()
  const sources = sourcesFrom(options)
  const categorised = categorisedSources(contract)
  const wanted = options.collections ?? SOURCES
  return SOURCES.filter((s) => wanted.includes(s) && s in sources && contract.collections?.[s]).map((source) => {
    const fields = withSwitches(resolveCollection(contract, source).fields, sources)
    const leftOut = []
    const kept = fields.filter((f) => {
      if (f.type === 'relationship' && f.to !== 'users' && !(f.to in sources)) { leftOut.push(`${f.name} (the source ${f.to})`); return false }
      return true
    })
    const base = { options, snapshot, sources, categorised, contract, scope: `collection_${snake(source)}`, path: [], collection: source }
    return {
      slug: sources[source].collection,
      custom: { salt: { collection: source, ...(source === 'team' ? { userTick: TEAM_TICK } : {}), ...(leftOut.length ? { leftOut } : {}) } },
      fields: convertFields(kept, base),
    }
  })
}

/**
 * Every section's Payload block config, conditions as functions.
 *
 * options:
 *   mediaSlug       the upload collection behind every image field ('media')
 *   usersSlug       the native auth collection for post credit and the logical team source ('users')
 *   linkTo          collections an internal link may point at (['pages'])
 *   headings        the body heading levels a site offers, as ['h3', 'h4']; narrows each rich
 *                   text field that allows headings, and may not add one the contract refuses
 *   icons           the site's icon registry, [{ value, label }]; required when a section uses it
 *   sources         { [source id]: { collection?, taxonomy? } } for the sources the site has;
 *                   all of them but clients and sectors, which are off unless named (SC-035), with SOURCE_DEFAULTS' slugs, when left out;
 *                   sectors: { pages: true } turns sector pages on (the owner's ruling of 15/12/2026 on sectors)
 *   richTextEditor  (allowed) => the Payload editor for that allowed list; required for rich text
 *   sections        the section ids to emit, in this order; one the site's sources cannot carry
 *                   throws. Left out or null: every section in sections.json the sources can
 *                   carry. planSections in _contract.mjs decides, for every emitter
 *   contract        a loaded contract (loadContract()), for tests
 */
export function toPayloadBlocks(options = {}) {
  return build(options, false)
}

/** The blocks as deterministic JSON: what a consumer commits, and what drift is measured against. */
export function serialisePayloadBlocks(blocks) {
  return JSON.stringify(blocks, (key, value) => (key === 'editor' ? undefined : value), 2) + '\n'
}

/** The snapshot of the blocks these options give. Needs no richTextEditor. */
export function payloadSnapshot(options = {}) {
  return serialisePayloadBlocks(build(options, true))
}

/**
 * Each collection source's fields, as the documents of the site's Payload collection store them:
 * [{ slug, custom: { salt: { collection } }, fields }], one per installed source in the contract's
 * source order, `slug` its collection (SOURCE_DEFAULTS, or options.sources). Merge the fields
 * into the existing collection config. For team this is the auth collection: retain its access,
 * slug hooks and security fields, never registering a second collection or duplicate fields.
 * Takes toPayloadBlocks' options, and `collections`: the source ids to emit, of
 * those installed (every installed source when left out). A post's sections field holds the
 * blocks toPayloadBlocks would give for those sections.
 */
export function toPayloadCollections(options = {}) {
  return buildCollections(options, false)
}

/** The collections' snapshot, as payloadSnapshot is the blocks'. Needs no richTextEditor. */
export function payloadCollectionsSnapshot(options = {}) {
  return serialisePayloadBlocks(buildCollections(options, true))
}

// ── Drift ──────────────────────────────────────────────────────────────────────────────────────

const keyOf = (item) => (item && typeof item === 'object' ? item.slug ?? item.name ?? item.value : undefined)

/**
 * The keys a consumer may add to a field of a block (SC-023), each as its path from the field, and
 * the only keys `checkPayloadSnapshot` leaves out of the comparison:
 *
 *   admin.components    Payload's admin components for the field: a list's row label, a notice
 *                       beside an input. They change the admin screen and nothing that is stored.
 *   admin.initCollapsed whether a list or group starts collapsed in the admin
 *   admin.layout        a radio's layout
 *   hooks               the field's hooks; functions, so only their slots reach a snapshot
 *
 * A path is left out whole, with everything under it, and only on a field: a block's own keys, an
 * option and `custom.salt` are compared in full. Every other key of `admin` (its description, its
 * step) is the contract's and still compares, so a listed key cannot carry a change to one. An
 * `admin` holding nothing, with or without these keys taken out, compares as an absent one.
 */
export const PLATFORM_ADDITIONS = ['admin.components', 'admin.initCollapsed', 'admin.layout', 'hooks']

const isRecord = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x)

// `obj` without what `keys` leads to; the same object when it has nothing there.
function without(obj, [key, ...rest]) {
  if (!isRecord(obj) || !(key in obj)) return obj
  if (rest.length) {
    const below = without(obj[key], rest)
    return below === obj[key] ? obj : { ...obj, [key]: below }
  }
  const { [key]: gone, ...kept } = obj
  return kept
}

// Fields as they are compared, at every depth: without the consumer's additions, and with an
// `admin` that holds nothing read as an absent one. A field whose only admin content is a
// condition serialises as `"admin": {}`, since the function drops out, so an empty admin says no
// more than none. `empty` says which of the two every such field is given: none, for comparing
// bytes, or an empty one, so that the diff names the key inside `admin` that differs.
function comparable(fields, empty) {
  if (!Array.isArray(fields)) return fields
  return fields.map((field) => {
    if (!isRecord(field)) return field
    let own = PLATFORM_ADDITIONS.reduce((f, p) => without(f, p.split('.')), field)
    if (isRecord(own.admin) && Object.keys(own.admin).length === 0) own = without(own, ['admin'])
    if (empty && !('admin' in own)) own = { ...own, admin: {} }
    // A sections field (a post's layout) holds blocks, whose fields are compared as a block's are.
    if (Array.isArray(own.blocks)) own = { ...own, blocks: comparableBlocks(own.blocks, empty) }
    return 'fields' in own ? { ...own, fields: comparable(own.fields, empty) } : own
  })
}
const comparableBlocks = (blocks, empty = false) =>
  (Array.isArray(blocks) ? blocks.map((b) => (isRecord(b) && 'fields' in b ? { ...b, fields: comparable(b.fields, empty) } : b)) : blocks)

/**
 * Regenerate with `options` and compare with a committed snapshot (its text). `ok` is true only
 * when the two are byte-identical once the consumer's additions (PLATFORM_ADDITIONS, and nothing
 * else) and any `admin` left holding nothing are taken out of the fields of both; `problems` names
 * each difference by path, as `blocks[hero].fields[heading] is in the snapshot and no longer
 * generated`. Conditions are not compared (SC-023; this file's header).
 */
export function checkPayloadSnapshot(snapshot, options = {}) {
  return checkAgainst(payloadSnapshot(options), snapshot, 'blocks')
}

function checkAgainst(generated, snapshot, at) {
  const now = normaliseLineEndings(generated)
  snapshot = normaliseLineEndings(snapshot)
  if (now === snapshot) return { ok: true, problems: [] }
  let parsed
  try { parsed = JSON.parse(snapshot) } catch (e) { return { ok: false, problems: [`the snapshot is not JSON: ${e.message}`] } }
  const problems = []
  diffSnapshots(comparableBlocks(parsed, true), comparableBlocks(JSON.parse(now), true), at, keyOf, problems)
  if (problems.length) return { ok: false, problems }
  const was = comparableBlocks(parsed)
  const regenerated = comparableBlocks(JSON.parse(now))
  // Same structure: the bytes still have to agree, in the snapshot as committed (its formatting)
  // and in what is compared (its key order). A regenerated snapshot fixes either.
  if (serialisePayloadBlocks(parsed) === snapshot && serialisePayloadBlocks(was) === serialisePayloadBlocks(regenerated)) return { ok: true, problems: [] }
  return { ok: false, problems: ['the snapshot differs from the generated text only in formatting; regenerate it'] }
}

/**
 * checkPayloadSnapshot for the collections' snapshot (payloadCollectionsSnapshot): the same
 * comparison, the same PLATFORM_ADDITIONS left out, problems named by path from `collections`.
 */
export function checkPayloadCollectionsSnapshot(snapshot, options = {}) {
  return checkAgainst(payloadCollectionsSnapshot(options), snapshot, 'collections')
}

// ── CLI ────────────────────────────────────────────────────────────────────────────────────────
// node emit/payload.mjs --check <snapshot.json> [--options <options.json>]   exit 1 on drift
// node emit/payload.mjs --write <snapshot.json> [--options <options.json>]
// The options file holds the JSON-expressible options (mediaSlug, linkTo, headings, icons, sources,
// sections). A consumer with its options in code calls checkPayloadSnapshot instead.

if (isMainModule(import.meta.url)) {
  let args
  try { args = parseEmitterArguments(process.argv.slice(2)) } catch (e) {
    console.error(`✗ ${e.message}`)
    console.error('usage: payload.mjs --check <snapshot.json> | --write <snapshot.json> [--options <options.json>]')
    process.exit(2)
  }
  const { check, write, options: optionsFile } = args
  const options = optionsFile ? JSON.parse(readFileSync(optionsFile, 'utf8')) : {}
  if (write) {
    writeFileSync(write, payloadSnapshot(options))
    console.log(`wrote ${write}`)
  } else if (check) {
    const { ok, problems } = checkPayloadSnapshot(readFileSync(check, 'utf8'), options)
    if (!ok) {
      for (const p of problems) console.log(`✗ ${p}`)
      console.log(`${check} has drifted from @lightlysaltedhq/salt-contract; regenerate it with --write and review the change`)
      process.exit(1)
    }
    console.log(`PASS: ${check} matches the contract`)
  }
}
