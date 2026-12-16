// Proves each check in check_salt_fixtures.mjs can fail, on a throwaway copy of the package that
// carries only the fixture sets a test needs. A gate that has never been seen to fail is not known
// to check anything. Also pins the normaliser's rules, each in both directions, and runs the
// reference adapter through the adapter protocol.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { compare, normalise } from '../salt-contract/normalise.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const script = path.join(here, 'check_salt_fixtures.mjs')
const adapter = path.join(here, 'salt_fixture_reference_adapter.mjs')
const pkg = path.join(here, '..', 'salt-contract')

function copy(sections, edit = () => {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'salt-fixtures-gate-'))
  cpSync(path.join(pkg, 'contract'), path.join(dir, 'contract'), { recursive: true })
  cpSync(path.join(pkg, 'normalise.mjs'), path.join(dir, 'normalise.mjs'))
  cpSync(path.join(pkg, 'README.md'), path.join(dir, 'README.md'))
  cpSync(path.join(pkg, 'styles'), path.join(dir, 'styles'), { recursive: true })
  for (const s of sections) cpSync(path.join(pkg, 'fixtures', s), path.join(dir, 'fixtures', s), { recursive: true })
  const file = (rel) => path.join(dir, 'fixtures', rel)
  const io = {
    dir,
    json: (rel, change) => {
      const doc = JSON.parse(readFileSync(file(rel), 'utf8'))
      change(doc)
      writeFileSync(file(rel), JSON.stringify(doc, null, 2) + '\n')
    },
    html: (rel, from, to) => {
      const text = readFileSync(file(rel), 'utf8')
      assert.ok(text.includes(from), `${rel} holds ${from}`)
      writeFileSync(file(rel), text.replace(from, to))
    },
    read: (rel) => readFileSync(file(rel), 'utf8'),
    write: (rel, text) => writeFileSync(path.join(dir, rel), text),
    remove: (rel) => rmSync(file(rel), { recursive: true, force: true }),
  }
  edit(io)
  return dir
}

function run(dir) {
  try {
    return { code: 0, out: execFileSync(process.execPath, [script, dir], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) }
  } catch (e) {
    return { code: e.status, out: `${e.stdout}${e.stderr}` }
  }
}

function expectFail(sections, edit, pattern) {
  const dir = copy(sections, edit)
  try {
    const r = run(dir)
    assert.notEqual(r.code, 0, `expected a failure, got:\n${r.out}`)
    assert.match(r.out, pattern)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// A partial copy fails for the sections it leaves out, so this asserts only that the edit adds no
// complaint matching the pattern.
function expectNoComplaint(sections, edit, pattern) {
  const dir = copy(sections, edit)
  try {
    assert.doesNotMatch(run(dir).out, pattern)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const HERO = ['hero']
const SPLIT = 'hero/split-image-left'

test('the package as it stands passes', () => {
  const r = run(pkg)
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /^PASS: \d+ fixture case/)
})

test('a copy of one complete section passes its own checks', () => {
  const dir = copy(HERO)
  try {
    const r = run(dir)
    assert.doesNotMatch(r.out, /fixtures\/hero\/|section hero:/, r.out)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

// ── 1. Coverage ───────────────────────────────────────────────────────────────────────────────
test('coverage: a section with no fixtures fails', () => {
  expectFail(HERO, (io) => io.remove('hero'), /section hero has no fixtures/)
})
test('coverage: a variant option no case renders fails', () => {
  expectFail(HERO, (io) => {
    for (const c of ['minimal-centre-inverse-dark-alt', 'minimal-left-brand-tint-collapsed']) { io.remove(`hero/${c}.json`); io.remove(`hero/${c}.html`) }
  }, /section hero: no case renders variant minimal/)
})
test('coverage: a section with no case that renders nothing fails', () => {
  expectFail(HERO, (io) => { io.remove('hero/empty.json'); io.remove('hero/empty.html') }, /section hero: no case renders nothing/)
})
test('coverage: a section with no case on the inverse band fails', () => {
  expectFail(HERO, (io) => {
    for (const c of ['full-bleed-background-inverse', 'minimal-centre-inverse-dark-alt']) io.json(`hero/${c}.json`, (d) => { d.values.settings.tone = 'surface' })
  }, /section hero: no case on the inverse band/)
})
test('coverage: a shared setting value no case uses fails', () => {
  expectFail(HERO, (io) => io.json('hero/full-bleed-background-inverse.json', (d) => { d.values.settings.spacing = 'md' }), /no case renders settings\.spacing lg/)
})
test('coverage: an input without its expected HTML fails', () => {
  expectFail(HERO, (io) => io.remove(`${SPLIT}.html`), /split-image-left\.json has no split-image-left\.html/)
})
test('coverage: a case name that is not kebab case fails', () => {
  expectFail(HERO, (io) => { io.write('fixtures/hero/Split_Case.json', readFileSync(path.join(pkg, 'fixtures', `${SPLIT}.json`), 'utf8')); io.write('fixtures/hero/Split_Case.html', readFileSync(path.join(pkg, 'fixtures', `${SPLIT}.html`), 'utf8')) },
    /Split_Case: a case name is lower-case kebab/)
})

// ── 2. Inputs ─────────────────────────────────────────────────────────────────────────────────
test('inputs: a field the contract does not define fails', () => {
  expectFail(HERO, (io) => io.json(`${SPLIT}.json`, (d) => { d.values.title = 'x' }), /values\.title: the fields contract has no field/)
})
test('inputs: a select value outside its options fails', () => {
  expectFail(HERO, (io) => io.json(`${SPLIT}.json`, (d) => { d.values.variant = 'banner' }), /values\.variant is "banner", not one of the field's options/)
})
test('inputs: a list over its max fails', () => {
  expectFail(HERO, (io) => io.json(`${SPLIT}.json`, (d) => { d.values.buttons.push(d.values.buttons[0]) }), /values\.buttons has 3 rows; the field's max is 2/)
})
test('inputs: a required field left out fails', () => {
  expectFail(HERO, (io) => io.json(`${SPLIT}.json`, (d) => { delete d.values.buttons[0].link }), /values\.buttons\[0\]\.link is required/)
})
test('inputs: an image naming media the case lacks fails', () => {
  expectFail(HERO, (io) => io.json(`${SPLIT}.json`, (d) => { d.values.image = 'missing' }), /values\.image names media "missing"/)
})
test('inputs: an internal link to a document the case lacks fails', () => {
  expectFail(HERO, (io) => io.json(`${SPLIT}.json`, (d) => { d.values.buttons[0].link.document = 'nowhere' }), /link\.document names "nowhere"/)
})
test('inputs: a shared setting with a wrong type fails', () => {
  expectFail(HERO, (io) => io.json(`${SPLIT}.json`, (d) => { d.values.settings.divider = 'yes' }), /values\.settings\.divider must be a boolean/)
})
test('inputs: a case with no anchor fails', () => {
  expectFail(HERO, (io) => io.json(`${SPLIT}.json`, (d) => { delete d.values.settings.anchorId }), /anchorId must be set/)
})
test('inputs: an anchor that is a landmark id fails', () => {
  expectFail(HERO, (io) => io.json(`${SPLIT}.json`, (d) => { d.values.settings.anchorId = 'main' }), /anchorId must be set, a slug and not a landmark id/)
})
test('inputs: a context heading level out of range fails', () => {
  expectFail(HERO, (io) => io.json(`${SPLIT}.json`, (d) => { d.context.headingLevel = 7 }), /context\.headingLevel must be 1 to 6/)
})
test('inputs: a track number beyond the section\'s place on the page fails', () => {
  expectFail(HERO, (io) => io.json('hero/split-image-right-later.json', (d) => { d.context.track = 'hero-4' }), /context\.track hero-4 counts 4 hero sections, but only 3 sections come up to this one/)
})
test('inputs: an h2 with no heading rendered before it fails (section#single-h1)', () => {
  expectFail(HERO, (io) => io.json('hero/split-image-right-later.json', (d) => { delete d.context.headingRendered }), /this section claims the h1/)
})
test('inputs: an h1 after a heading has rendered fails', () => {
  expectFail(HERO, (io) => io.json(`${SPLIT}.json`, (d) => { d.context.headingRendered = true }), /a heading rendered earlier, so this one is 2/)
})
test('inputs: no priority media for the first section fails (section#priority-media)', () => {
  expectFail(HERO, (io) => io.json(`${SPLIT}.json`, (d) => { d.context.priorityMedia = false }), /context\.priorityMedia is false for section 0; the plan grants the priority image to the first section \(index 0\), and to a later one only when none before it has a principal image/)
})
test('inputs: a later section may hold the priority image, as the first that has one (SC-026)', () => {
  const dir = copy(HERO, (io) => {
    io.json('hero/split-image-right-later.json', (d) => { d.context.priorityMedia = true })
    io.html('hero/split-image-right-later.html', ' loading="lazy" decoding="async"', ' fetchpriority="high" decoding="async"')
  })
  try {
    assert.doesNotMatch(run(dir).out, /fixtures\/hero\/|section hero:/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  // The context alone is not enough: the image must then carry the priority.
  expectFail(HERO, (io) => io.json('hero/split-image-right-later.json', (d) => { d.context.priorityMedia = true }), /the priority image must be in hero's image \(section#priority-media\)/)
})
test('inputs: a context with no index fails', () => {
  expectFail(HERO, (io) => io.json(`${SPLIT}.json`, (d) => { delete d.context.index }), /context\.index, the plan's index/)
})
test('inputs: rich text with an element its field does not allow fails', () => {
  expectFail(['rich-text'], (io) => io.json('rich-text/left-eyebrow-heading-body.json', (d) => { d.values.body += '<table><tr><td>x</td></tr></table>' }), /values\.body uses <table>/)
})
// No field carries a maxLength since the ruling of 19/11/2026 (every text length is a target), so
// these give the features intro its old limit of 300 back, in the copy only.
const withIntroLimit = (io) => {
  const at = path.join(io.dir, 'contract', 'fields', 'features.json')
  const doc = JSON.parse(readFileSync(at, 'utf8'))
  const intro = doc.fields.find((f) => f.name === 'intro')
  delete intro.target
  intro.maxLength = 300
  writeFileSync(at, JSON.stringify(doc, null, 2) + '\n')
}
test('inputs: a text over its maxLength fails', () => {
  expectFail(['features'], (io) => { withIntroLimit(io); io.json('features/many-items-linked.json', (d) => { d.values.intro = 'x'.repeat(301) }) }, /values\.intro is 301 characters; maxLength is 300/)
})
test('ID-3969: a text over its target is no fault', () => {
  const dir = copy(['features'], (io) => io.json('features/many-items-linked.json', (d) => { d.values.intro = 'x'.repeat(301) }))
  try { assert.doesNotMatch(run(dir).out, /values\.intro/) } finally { rmSync(dir, { recursive: true, force: true }) }
})
test('ID-3968: a length counts code points, a CRLF as one', () => {
  // 300 characters: 298 astral ones (596 UTF-16 units), a CRLF and an x.
  const at = (intro) => {
    const dir = copy(['features'], (io) => { withIntroLimit(io); io.json('features/many-items-linked.json', (d) => { d.values.intro = intro }) })
    try { return run(dir).out } finally { rmSync(dir, { recursive: true, force: true }) }
  }
  assert.doesNotMatch(at('🌱'.repeat(298) + '\r\n' + 'x'), /maxLength/)
  assert.match(at('🌱'.repeat(299) + '\r\n' + 'x'), /values\.intro is 301 characters; maxLength is 300/)
})

// ── 3. Markup ─────────────────────────────────────────────────────────────────────────────────
const markupFails = (from, to, pattern) => expectFail(HERO, (io) => io.html(`${SPLIT}.html`, from, to), pattern)

test('markup: an attribute the markup does not declare fails', () => {
  markupFails('data-track="hero-1"', 'data-track="hero-1" data-theme="x"', /<section\.salt-section> carries data-theme, which the markup does not declare/)
})
test('markup: a required attribute left out fails', () => {
  markupFails(' decoding="async"', '', /<img\.salt-hero__image> lacks decoding, which the markup requires/)
})
test('markup: a data attribute value outside its vocabulary fails', () => {
  markupFails('data-media-side="left"', 'data-media-side="top"', /data-media-side="top" disagrees with the case, which gives "left"/)
})
test('markup: a literal attribute with another value fails', () => {
  markupFails('data-block="hero"', 'data-block="banner"', /data-block="banner" is not "hero"/)
})
test('markup: a class the markup does not give fails', () => {
  markupFails('class="salt-hero__subheading"', 'class="salt-hero__subheading salt-lede"', /has classes "salt-hero__subheading salt-lede"; the markup gives "salt-hero__subheading"/)
})
test('markup: a class left out fails', () => {
  markupFails('class="salt-block salt-hero"', 'class="salt-hero"', /has classes "salt-hero"; the markup gives "salt-block salt-hero"/)
})
test('markup: elements out of order fail', () => {
  markupFails('<p class="salt-eyebrow">Bristol and Bath</p>\n        <h1 id="hero-split__heading">Gardens designed to be lived in</h1>',
    '<h1 id="hero-split__heading">Gardens designed to be lived in</h1>\n        <p class="salt-eyebrow">Bristol and Bath</p>', /split-image-left\.html: .*salt-hero__text/)
})
test('markup: an element the markup does not have fails', () => {
  markupFails('<div class="salt-hero__media">', '<hr>\n      <div class="salt-hero__media">', /<hr> is not in the markup at this point|where the markup has media/)
})
test('markup: a wrong tag fails', () => {
  markupFails('<p class="salt-hero__subheading">We plan, plant and look after gardens across the West Country.</p>',
    '<div class="salt-hero__subheading">We plan, plant and look after gardens across the West Country.</div>', /split-image-left\.html: .*salt-hero__subheading/)
})
test('markup: a variant drawing an element its option removes fails', () => {
  expectFail(HERO, (io) => io.json(`${SPLIT}.json`, (d) => { d.values.variant = 'minimal' }), /split-image-left\.html/)
})
test('markup: a section heading at the wrong level fails', () => {
  expectFail(HERO, (io) => io.json(`${SPLIT}.json`, (d) => { d.context.headingLevel = 2 }), /the section heading is h1; the plan gives level 2/)
})
test('markup: a named heading inside a div wrapper fails', () => {
  expectFail(HERO, (io) => { io.html(`${SPLIT}.html`, '<section class="salt-section" id="hero-split" aria-labelledby="hero-split__heading"', '<div class="salt-section" id="hero-split"'); io.html(`${SPLIT}.html`, '</section>', '</div>') },
    /a section with a heading is a section element with aria-labelledby/)
})
test('markup: a section element with no heading fails', () => {
  expectFail(HERO, (io) => io.html('hero/minimal-left-brand-tint-collapsed.html', '<div class="salt-section" id="intro"', '<section class="salt-section" id="intro"'),
    /minimal-left-brand-tint-collapsed\.html: .*(section with no heading renders as a div|where the markup has)/)
})
test('markup: a heading id that is not <anchor>__heading fails', () => {
  markupFails('<h1 id="hero-split__heading">', '<h1 id="hero-split-heading">', /id="hero-split-heading" is not "<anchor>__heading"/)
})
test('markup: an id that is not <anchor>__<part> fails', () => {
  expectFail(['tabs'], (io) => {
    for (const from of ['id="tabs-many__panel-1"', 'aria-controls="tabs-many__panel-1"']) {
      try { io.html('tabs/many-tabbed.html', from, from.replace('tabs-many__panel-1', 'panel-1')) } catch { /* one form is enough */ }
    }
  }, /id panel-1 is not tabs-many__<part>|is not "<anchor>__panel-<n>"/)
})
test('markup: a reference to an id that is not drawn fails', () => {
  markupFails('aria-labelledby="hero-split__heading"', 'aria-labelledby="hero-split__title"', /aria-labelledby/)
})
test('markup: a nested heading at the section heading\'s level fails', () => {
  expectFail(['features'], (io) => {
    const rel = 'features/many-items-linked.html'
    const text = readFileSync(path.join(io.dir, 'fixtures', rel), 'utf8')
    io.write(`fixtures/${rel}`, text.replace(/<h3>/g, '<h2>').replace(/<\/h3>/g, '</h2>'))
  }, /ranks at or above the section heading's level 2/)
})
test('markup: an img without sizes fails', () => {
  expectFail(HERO, (io) => {
    const rel = `fixtures/${SPLIT}.html`
    io.write(rel, readFileSync(path.join(io.dir, rel), 'utf8').replace(/ sizes="[^"]*"/, ''))
  }, /lacks sizes/)
})
test('markup: an img without width fails (SC-007)', () => {
  markupFails(' width="1600"', '', /lacks width/)
})
test('markup: a picture element fails (SC-007)', () => {
  markupFails('<img class="salt-hero__image"', '<picture><source srcset="/a.avif"></picture>\n        <img class="salt-hero__image"', /picture|<source>/)
})
test('markup: a lazy priority image fails', () => {
  markupFails('fetchpriority="high"', 'fetchpriority="high" loading="lazy"', /the priority image carries loading; it is never lazy/)
})
test('markup: an eager image that is not the priority image fails', () => {
  expectFail(HERO, (io) => io.html('hero/split-image-right-later.html', ' loading="lazy"', ''), /must be loading="lazy"/)
})
test('markup: a priority image the plan does not grant fails', () => {
  expectFail(HERO, (io) => io.json(`${SPLIT}.json`, (d) => { d.context.priorityMedia = false }), /the plan grants no priority media/)
})
test('markup: the block\'s image taking priority over a section background fails', () => {
  expectFail(HERO, (io) => {
    io.html('hero/full-bleed-background-inverse.html', ' fetchpriority="high"', ' loading="lazy"')
  }, /the priority image must be the section background|must be loading="lazy"/)
})
test('markup: two top-level elements fail', () => {
  expectFail(HERO, (io) => io.write(`fixtures/${SPLIT}.html`, readFileSync(path.join(pkg, 'fixtures', `${SPLIT}.html`), 'utf8') + '<p>x</p>\n'), /must be one section wrapper/)
})

// Conditional attributes and elements: required where the case says the condition holds,
// refused where it says it does not (the seven mutations the review of #10 made).
test('when: a section with a background image must carry data-media', () => {
  expectFail(HERO, (io) => io.html('hero/full-bleed-background-inverse.html', ' data-media ', ' '), /lacks data-media, which the markup requires when/)
})
test('when: a background image with the scrim on must draw the scrim', () => {
  expectFail(HERO, (io) => io.html('hero/full-bleed-background-inverse.html', '  <div class="salt-section__scrim" data-strength="strong"></div>\n', ''), /scrim is not drawn, but a background image is drawn and the scrim is on/)
})
test('when: data-divider follows the divider setting, both ways', () => {
  expectFail(HERO, (io) => io.html('hero/stacked-image-divider.html', ' data-divider', ''), /lacks data-divider, which the markup requires when/)
  expectFail(HERO, (io) => io.html(`${SPLIT}.html`, 'data-track="hero-1"', 'data-divider data-track="hero-1"'), /carries data-divider, which the markup draws only when/)
})
test('when: target and rel follow the link\'s newTab, both ways', () => {
  expectFail(HERO, (io) => io.html('hero/split-no-image-new-tab.html', ' target="_blank"', ''), /lacks target, which the markup requires when newTab/)
  expectFail(HERO, (io) => io.html(`${SPLIT}.html`, 'data-track-control="cta"><span class="salt-button__label">See our work', 'data-track-control="cta" rel="noopener noreferrer"><span class="salt-button__label">See our work'), /carries rel, which the markup draws only when newTab/)
})
test('when: aria-current marks the current page and no other', () => {
  expectFail(['listing'], (io) => {
    io.html('listing/cards-with-pagination.html', ' aria-current="page">2', '>2')
    io.html('listing/cards-with-pagination.html', 'aria-label="Page 1">1', 'aria-label="Page 1" aria-current="page">1')
  }, /carries aria-current, which the markup draws only when|lacks aria-current, which the markup requires when/)
})
test('when: the first tab is checked and no other', () => {
  expectFail(['tabs'], (io) => {
    io.html('tabs/many-tabbed.html', 'id="tabs-many__tab-1" checked', 'id="tabs-many__tab-1"')
    io.html('tabs/many-tabbed.html', 'id="tabs-many__tab-2"', 'id="tabs-many__tab-2" checked')
  }, /lacks checked, which the markup requires when first panel|carries checked, which the markup draws only when first panel/)
})
test('when: a split hero with an image carries data-media-side', () => {
  markupFails(' data-media-side="left"', '', /lacks data-media-side, which the markup requires when/)
})
test('when: an element whose field is set must be drawn', () => {
  markupFails('<p class="salt-eyebrow">Bristol and Bath</p>\n', '', /eyebrow is not drawn, but eyebrow is set/)
})

// Values the case fixes exactly (review G1, G2, G4).
test('values: data-track must be the context\'s track', () => {
  expectFail(HERO, (io) => io.html('hero/split-image-right-later.html', 'data-track="hero-2"', 'data-track="hero-3"'), /data-track="hero-3" disagrees with the case, which gives "hero-2"/)
})
test('values: data-tone and data-tone-dark must be the settings\' tones', () => {
  expectFail(HERO, (io) => io.html('hero/split-image-right-later.html', 'data-tone-dark="surface"', 'data-tone-dark="brand-tint"'), /data-tone-dark="brand-tint" disagrees with the case, which gives "surface"/)
})
test('values: an accordion group named for another section index fails', () => {
  expectFail(['collection-showcase'], (io) => {
    const rel = 'fixtures/collection-showcase/accordion-testimonials.html'
    io.write(rel, readFileSync(path.join(io.dir, rel), 'utf8').replaceAll('name="showcase-3"', 'name="showcase-1"'))
  }, /name="showcase-1" (is not "showcase-<section index>"|disagrees with the case, which gives "showcase-3")/)
})
test('values: alternating media-text sides count from 0', () => {
  expectFail(['media-text'], (io) => {
    const rel = 'fixtures/media-text/alternating-inverse.html'
    const text = readFileSync(path.join(io.dir, rel), 'utf8')
    io.write(rel, text.replaceAll('data-media-side="left"', 'X').replaceAll('data-media-side="right"', 'data-media-side="left"').replaceAll('X', 'data-media-side="right"'))
  }, /data-media-side="right" disagrees with the case, which gives "left"/)
})
test('values: a single-mode row takes its stored side', () => {
  expectFail(['media-text'], (io) => io.html('media-text/single-many-rows.html', 'data-media-side="right"', 'data-media-side="left"'), /data-media-side="left" disagrees with the case, which gives "right"/)
})

// The normaliser's containers follow the stylesheets (review G3).
test('containers: a flex container the normaliser does not list fails', () => {
  expectFail(HERO, (io) => io.write('styles/zz.css', '.salt-new-row {\n  display: flex;\n}\n'), /the stylesheets make \.salt-new-row a flex or grid container, but CONTAINERS lacks it/)
})
test('containers: a listed container the stylesheets do not make one fails', () => {
  expectFail(HERO, (io) => {
    const src = readFileSync(path.join(pkg, 'normalise.mjs'), 'utf8')
    io.write('normalise.mjs', src.replace("export const CONTAINERS = new Set([\n", "export const CONTAINERS = new Set([\n  'salt-hero__text',\n"))
  }, /CONTAINERS lists salt-hero__text, which the stylesheets do not make/)
})
test('containers: a conditional or contextual flex rule is not a container', async () => {
  const { containersFrom } = await import('./salt_normalise_containers.mjs')
  const dir = mkdtempSync(path.join(tmpdir(), 'salt-styles-'))
  try {
    writeFileSync(path.join(dir, 'a.css'), '@layer base { .salt-a { display: grid; } }\n@media (min-width: 40rem) { .salt-b { display: flex; } }\n.salt-grid .salt-c { display: flex; }\n.salt-d[open] { display: flex; }\n.salt-e, .salt-f { display: inline-flex; }\n.salt-g { display: block; }\n')
    assert.deepEqual(containersFrom(dir), ['salt-a', 'salt-e', 'salt-f'])
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

// The contract gaps the fixtures found, closed (SC-016 unit, item 5) and the counts the case
// fixes (item 6).
test('gaps: a name on the accordion\'s own div fails; it belongs on each details', () => {
  expectFail(['faq'], (io) => io.html('faq/many.html', '<div class="salt-accordion">', '<div class="salt-accordion" name="faq-2">'), /<div\.salt-accordion> carries name, which the markup does not declare/)
})
test('gaps: an aria-label on the tab set\'s generic div fails; it belongs on the radiogroup', () => {
  expectFail(['tabs'], (io) => io.html('tabs/many-tabbed.html', '<div class="salt-tabs" data-tabbed>', '<div class="salt-tabs" data-tabbed aria-label="Services">'), /<div\.salt-tabs> carries aria-label, which the markup does not declare/)
})
// SC-025: a section that draws no heading has body base 1, wherever it sits on the page, so its
// body headings and card titles rise a level and no rank is skipped.
test('gaps: body headings kept a level down in a section that draws no heading fail (SC-025)', () => {
  expectFail(['rich-text'], (io) => { io.html('rich-text/body-only-no-heading.html', '<h3>Materials</h3>', '<h4>Materials</h4>'); io.html('rich-text/body-only-no-heading.html', '<h2>Our approach</h2>', '<h3>Our approach</h3>') },
    /body-only-no-heading\.html: the first heading in the body is h3; in a section that draws no heading the body base is 1, so it is h2 \(section#body-heading-base\)/)
  expectFail(['carousel'], (io) => {
    const rel = 'fixtures/carousel/inline-no-name-list.html'
    io.write(rel, readFileSync(path.join(io.dir, rel), 'utf8').replace(/<h2/g, '<h3').replace(/<\/h2>/g, '</h3>'))
  }, /inline-no-name-list\.html: the first heading in the body is h3; .* it is h2/)
})
test('gaps: a rank skipped under a section heading fails', () => {
  expectFail(['features'], (io) => {
    const rel = 'fixtures/features/many-items-linked.html'
    io.write(rel, readFileSync(path.join(io.dir, rel), 'utf8').replace(/<h3>/g, '<h4>').replace(/<\/h3>/g, '</h4>'))
  }, /the first heading in the body is h4; under the section heading at 2 it is h3 \(section#body-heading-base\)/)
  expectFail(['archive'], (io) => {
    const rel = 'fixtures/archive/topic.html'
    io.write(rel, readFileSync(path.join(io.dir, rel), 'utf8').replace(/<h3>/g, '<h4>').replace(/<\/h3>/g, '</h4>'))
  }, /the first heading in the nested section posts's body is h4; under the section heading at 2 it is h3/)
})
test('inputs: a case study\'s result split into a value and a suffix fails (SC-025)', () => {
  expectFail(['collection-showcase'], (io) => io.json('collection-showcase/featured-case-studies.json', (d) => { d.collections['case-studies'][0].results[1] = { value: '3', suffix: ' years', label: 'To first full harvest' } }),
    /collections\.case-studies\[0\]\.results\[1\] is a result: one stat string and a label, nothing else/)
})
test('contact: the form as first drawn carries no challenge or token; a response draws them when issued (SC-025)', () => {
  const FIELD = '        <div class="salt-contact__field">\n          <label class="salt-contact__label" for="enquire__challenge">{{salt:challenge-question}}</label>\n          <input class="salt-contact__input salt-contact__input--short" id="enquire__challenge" name="challengeAnswer" type="text" inputmode="numeric" autocomplete="off" required aria-describedby="enquire__status">\n        </div>\n'
  const CHALLENGE_TOKEN = '        <input type="hidden" name="challengeToken" value="{{salt:challenge-token}}">\n'
  const FORM_TOKEN = '        <input type="hidden" name="formToken" value="{{salt:form-token}}">\n'
  const TRAP = '        <div class="salt-sr-only salt-contact__trap"'
  const restore = (io) => io.html('contact/form-open.html', TRAP, `${FIELD}${CHALLENGE_TOKEN}${FORM_TOKEN}${TRAP}`)
  const open = /form-open: the form as first drawn \(route\.form\.state open\) carries no challenge and no token/
  const together = /form-invalid\.html: the challenge field and its two tokens \(challengeToken, formToken\) are drawn together, once each, or not at all/
  expectFail(['contact'], (io) => io.json('contact/form-open.json', (d) => { d.route.form.challenge = true }), open)
  expectFail(['contact'], restore, open)
  expectFail(['contact'], (io) => io.json('contact/form-invalid.json', (d) => { d.route.form.challenge = false }), /form-invalid\.html: the challenge and its tokens are drawn when the response issued them/)
  // The seven ways review of #19 walked past the first version of this check.
  // 1. The old open form, with the case no longer saying how the form is drawn.
  expectFail(['contact'], (io) => { restore(io); io.json('contact/form-open.json', (d) => { delete d.route.form }) }, /form-open\.json: the case draws the contact form, so route\.form must say how/)
  // 2 and 3. No state, or one the contract does not know.
  expectFail(['contact'], (io) => { restore(io); io.json('contact/form-open.json', (d) => { delete d.route.form.state; d.route.form.challenge = true }) }, /form-open\.json: route\.form\.state is undefined; it is one of open, invalid, sent/)
  expectFail(['contact'], (io) => { restore(io); io.json('contact/form-open.json', (d) => { d.route.form.state = 'first'; d.route.form.challenge = true }) }, /form-open\.json: route\.form\.state is "first"; it is one of open, invalid, sent/)
  // 4 to 6. The three are drawn together or not at all.
  expectFail(['contact'], (io) => io.html('contact/form-invalid.html', FIELD, ''), together)
  expectFail(['contact'], (io) => { io.html('contact/form-invalid.html', CHALLENGE_TOKEN, ''); io.html('contact/form-invalid.html', FORM_TOKEN, '') }, together)
  expectFail(['contact'], (io) => io.html('contact/form-invalid.html', FORM_TOKEN, ''), together)
  // 7. Whether the response issued them is always said.
  expectFail(['contact'], (io) => io.json('contact/form-invalid.json', (d) => { delete d.route.form.challenge }), /form-invalid\.json: route\.form\.challenge must be true or false/)
})
test('rules: a rank skipped on the way down a body fails, and a title is base + 1 (review of #19, 3)', () => {
  expectFail(['rich-text'], (io) => io.html('rich-text/body-only-no-heading.html', '<h3>Materials</h3>', '<h4>Materials</h4>'), /body-only-no-heading\.html: <h4> in the body follows h2, so a rank is skipped \(section#body-heading-base\)/)
  expectFail(['features'], (io) => {
    const rel = 'fixtures/features/many-items-linked.html'
    io.write(rel, readFileSync(path.join(io.dir, rel), 'utf8').replace('<h3><a class="salt-card__link" href="https://example.com/seo">', '<h5><a class="salt-card__link" href="https://example.com/seo">').replace('Search that works<span class="salt-arrow" aria-hidden="true">&#x2060;→</span></a></h3>', 'Search that works<span class="salt-arrow" aria-hidden="true">&#x2060;→</span></a></h5>'))
  }, /many-items-linked\.html: <h5> in the body is a title the section draws, so it is h3, body base \+ 1/)
})
test('rules: a section that draws headings with none of its own declares headingBeforeOwn (review of #19, 4)', () => {
  expectFail(['pricing'], (io) => {
    const rel = 'contract/markup/pricing.json'
    const doc = JSON.parse(readFileSync(path.join(io.dir, rel), 'utf8'))
    delete doc.headings.headingBeforeOwn
    io.write(rel, JSON.stringify(doc, null, 2) + '\n')
  }, /one-plan-inverse\.html: the body draws headings with no section heading, but contract\/markup\/pricing\.json declares no headings\.headingBeforeOwn/)
})
// A view's listing with no heading of its own: a div, and its card titles at h2 (body base 1).
const headingless = (io) => {
  io.json('archive/topic.json', (d) => { delete d.document.listing.values.heading })
  const rel = 'fixtures/archive/topic.html'
  const text = readFileSync(path.join(io.dir, rel), 'utf8')
  const close = text.lastIndexOf('</section>')
  io.write(rel, (text.slice(0, close) + '</div>' + text.slice(close + '</section>'.length))
    .replace('<section class="salt-section" id="posts" aria-labelledby="posts__heading"', '<div class="salt-section" id="posts"')
    .replace('        <h2 id="posts__heading">Latest posts</h2>\n', ''))
}
test('rules: a nested section that draws no heading has body base 1 too (review of #19, 6)', () => {
  expectFail(['archive'], headingless, /topic\.html: the first heading in the nested section posts's body is h3; in a section that draws no heading the body base is 1, so it is h2/)
  const dir = copy(['archive'], (io) => {
    headingless(io)
    const rel = 'fixtures/archive/topic.html'
    io.write(rel, readFileSync(path.join(io.dir, rel), 'utf8').replace(/<h3>/g, '<h2>').replace(/<\/h3>/g, '</h2>'))
  })
  try {
    const r = run(dir)
    assert.ok(!/body-heading-base/.test(r.out), r.out)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
test('markup: a suffix span inside a result fails (review of #19, 8)', () => {
  expectFail(['collection-showcase'], (io) => io.html('collection-showcase/featured-case-studies.html', '<p class="salt-stat__value">3 years</p>', '<p class="salt-stat__value">3<span class="salt-stat__suffix"> years</span></p>'), /featured-case-studies\.html: <span\.salt-stat__suffix> splits a result; a result is one stat string/)
})
test('contact: a link in the details or the privacy line without its class fails (SC-025)', () => {
  expectFail(['contact'], (io) => io.html('contact/form-open.html', '<a class="salt-contact__link" href="/privacy/">', '<a href="/privacy/">'), /form-open\.html: .*salt-contact__link/)
  expectFail(['contact'], (io) => io.html('contact/closed-with-details.html', '<a class="salt-contact__link" href="mailto:', '<a href="mailto:'), /closed-with-details\.html: .*salt-contact__link/)
})
test('team: a card\'s email or phone link without its class fails (SC-028)', () => {
  expectFail(['collection-showcase'], (io) => io.html('collection-showcase/grid-team-contacts.html', '<li><a class="salt-showcase__contact-link" href="mailto:rosa@', '<li><a href="mailto:rosa@'), /grid-team-contacts\.html: .*salt-showcase__contact-link/)
  expectFail(['collection-showcase'], (io) => io.html('collection-showcase/grid-team-contacts.html', '<li><a class="salt-showcase__contact-link" href="tel:01174960123">', '<li><a href="tel:01174960123">'), /grid-team-contacts\.html: .*salt-showcase__contact-link/)
})
test('sc-028: the drawer\'s close button with no morph svg fails', () => {
  expectFail(['site-header'], (io) => io.html('site-header/drawer-open.html', `<button class="salt-drawer__close" type="button" aria-label="Close menu">
        <svg class="salt-icon salt-menu-morph" data-icon="menu" aria-hidden="true">
          <path class="salt-menu-morph__bar"></path>
          <path class="salt-menu-morph__bar"></path>
          <path class="salt-menu-morph__bar"></path>
        </svg>
      </button>`, '<button class="salt-drawer__close" type="button" aria-label="Close menu"></button>'), /drawer-open\.html: .*the markup requires drawer-close here, found <button\.salt-drawer__close>/)
})
test('gaps: a lone carousel card granted priority must take it', () => {
  expectFail(['carousel'], (io) => io.html('carousel/inline-one-card.html', ' fetchpriority="high"', ' loading="lazy"'), /the priority image must be in carousel's track,list,single/)
})
test('gaps: a background with no focal point writes the fit alone', () => {
  expectFail(HERO, (io) => io.html('hero/full-bleed-background-no-focal-point.html', 'data-fit="cover"', 'data-fit="cover" data-focal-x="50" data-focal-y="50"'), /carries data-focal-x, which the markup draws only when/)
})
test('no inline style (SC-029): a focal point snaps to steps of 5, halves up, and no style attribute is declared', () => {
  // 32.5 is halfway between 30 and 35, so it takes 35; 32.4 stays at 30.
  expectFail(HERO, (io) => io.json('hero/full-bleed-background-inverse.json', (d) => { d.media.meadow.focalPoint.x = 32.5 }), /data-focal-x="30" disagrees with the case, which gives "35"/)
  expectNoComplaint(HERO, (io) => io.json('hero/full-bleed-background-inverse.json', (d) => { d.media.meadow.focalPoint.x = 32.4 }), /data-focal-x/)
  // A named position gives its steps: top right is 100 0.
  expectFail(HERO, (io) => io.json('hero/full-bleed-background-inverse.json', (d) => { d.values.settings.backgroundImage.position = 'top-right' }), /data-focal-x="30" disagrees with the case, which gives "100"/)
  expectFail(HERO, (io) => io.html('hero/full-bleed-background-inverse.html', 'data-fit="cover"', 'style="object-fit: cover" data-fit="cover"'), /carries style, which the markup does not declare/)
  expectFail(HERO, (io) => io.html('hero/full-bleed-background-inverse.html', ' data-spacing="lg"', ' data-spacing="lg" style="--salt-section-space: var(--space-section-lg)"'), /carries style, which the markup does not declare/)
})
test('gaps: a link-form button without the site\'s arrow fails, and one with it on a site with none', () => {
  expectFail(['process'], (io) => io.html('process/timeline-many.html', '<span class="salt-button__label">Book a visit<span class="salt-arrow" aria-hidden="true">&#x2060;→</span></span>', 'Book a visit'), /"Book a visit" draws no arrow, but the site supplies one/)
  expectFail(HERO, (io) => io.html('hero/split-image-right-later.html', '>Aftercare plans</a>', '><span class="salt-button__label">Aftercare plans<span class="salt-arrow" aria-hidden="true">&#x2060;→</span></span></a>'), /draws an arrow, which the site does not supply/)
  expectFail(HERO, (io) => io.html(`${SPLIT}.html`, '<span class="salt-button__label">See our work<span class="salt-arrow" aria-hidden="true">&#x2060;→</span></span>', 'See our work'), /"See our work" draws no arrow, but the site supplies one/)
})
test('gaps: the ungrouped index is one list with no group', () => {
  expectFail(['collection-showcase'], (io) => io.html('collection-showcase/index-posts-ungrouped.html', '<ul class="salt-showcase__index" role="list">', '<div class="salt-showcase__group">\n      <ul class="salt-showcase__index" role="list">'), /index-posts-ungrouped\.html/)
})
test('counts: the pagination window must be the one the page gives', () => {
  expectFail(['listing'], (io) => io.html('listing/cards-pagination-gaps.html', '          <li class="salt-pagination__gap" aria-hidden="true">…</li>\n', ''), /the pagination draws \[previous, 1, 4, 5, 6, gap, 9, next\]; page 5 of 9 gives \[previous, 1, gap, 4, 5, 6, gap, 9, next\]/)
  expectFail(['listing'], (io) => io.html('listing/cards-with-pagination.html', '<li><a class="salt-pagination__link" data-step="next"', '<li><a class="salt-pagination__link" data-step="nextx"'), /cards-with-pagination\.html/)
})
test('counts: a tab set must draw a panel per tab and controls only when tabbed', () => {
  expectFail(['tabs'], (io) => {
    const rel = 'fixtures/tabs/many-tabbed.html'
    const text = readFileSync(path.join(io.dir, rel), 'utf8')
    io.write(rel, text.replace(/\n *<div class="salt-tabs__panel" id="tabs-many__panel-3"[\s\S]*?\n {10}<\/div>(?=\n {8}<\/div>)/, ''))
  }, /tab panels drawn; the case has 3 tabs|many-tabbed\.html/)
  expectFail(['tabs'], (io) => io.html('tabs/no-name-stacked.html', '<div class="salt-tabs">', '<div class="salt-tabs" data-tabbed>'), /carries data-tabbed, which the markup draws only when/)
})

// Display forms (SC-016, section#display-forms).
const LIST = 'collection-showcase/list-posts-dated'
test('display: a case that draws a date names its locale', () => {
  expectFail(['collection-showcase'], (io) => io.json(`${LIST}.json`, (d) => { delete d.context.locale }), /draws a date, time or phone, so context\.locale must say/)
})
test('display: a date not in the locale\'s long form fails', () => {
  expectFail(['collection-showcase'], (io) => io.html(`${LIST}.html`, '>12 March 2026<', '>12/03/2026<'), /reads "12\/03\/2026"; en-GB gives "12 March 2026"/)
})
test('display: a datetime that is not ISO 8601 fails', () => {
  expectFail(['collection-showcase'], (io) => io.html(`${LIST}.html`, 'datetime="2026-03-12"', 'datetime="12/03/2026"'), /is not ISO 8601/)
})
test('display: a phone href not built by the rule fails', () => {
  expectFail(['contact'], (io) => io.html('contact/closed-with-details.html', 'href="tel:01174960123"', 'href="tel:+441174960123"'), /has href tel:\+441174960123; section#display-forms gives tel:01174960123/)
})
test('display: JSON with escaped slashes in an attribute fails', () => {
  expectFail(['locations'], (io) => io.html('locations/one-office-open.html', 'data-timezone="Europe/London"', 'data-timezone="Europe\\/London"'), /escapes a slash/)
})

// The contact form in the fixtures (SC-016, item 4).
test('form: a field whose type does not follow its name fails', () => {
  expectFail(['contact'], (io) => io.html('contact/form-open.html', 'name="email" type="email"', 'name="email" type="text"'), /type="text" disagrees with the case, which gives "email"/)
})
test('form: the message without rows fails', () => {
  expectFail(['contact'], (io) => io.html('contact/form-open.html', ' rows="6"', ''), /<textarea\.salt-contact__input> lacks rows/)
})
test('form: a placeholder written for a value the normaliser does not mask fails the mutation proof', () => {
  expectFail(['contact'], (io) => {
    const src = readFileSync(path.join(pkg, 'normalise.mjs'), 'utf8')
    io.write('normalise.mjs', src
      .replace("['formToken', 'challengeToken'].includes(attrOf(el, 'name'))", "['formToken', 'challengeToken', 'returnTo'].includes(attrOf(el, 'name'))")
      .replace("PLACEHOLDERS[attrOf(el, 'name')]]", "PLACEHOLDERS[attrOf(el, 'name')] ?? '{{salt:return}}']"))
  }, /changing value on <input> does not change normalise's output/)
})

// Image sizes (SC-016, item 1).
test('images: the logo declares its drawn width in px, as Salt for Next.js does', async () => {
  const { drawnSizes, sourcesOf, slotOf } = await import('./salt_image_slots.mjs')
  const table = JSON.parse(readFileSync(path.join(pkg, 'contract/image-sizes.json'), 'utf8'))
  const wordmark = { url: '/u/mark-{width}.png', width: 600, height: 80 }
  // site-logo.tsx's own example: a 600x80 wordmark at logoHeight 48 draws 360px.
  assert.equal(drawnSizes(table, 'logo', wordmark, 48), '360px')
  assert.equal(drawnSizes(table, 'logo', wordmark), '240px')
  assert.deepEqual(slotOf({ attrs: [['class', 'salt-logo__image salt-logo__light']], children: [] }, [], 'site-header', () => undefined), { slot: 'logo', band: false })
  const { srcset, src } = sourcesOf(table, wordmark, '240px')
  assert.equal(src, '/u/mark-600.png')
  assert.ok(srcset.endsWith('/u/mark-384.png 384w, /u/mark-600.png 600w'), srcset)
})

test('images: sizes other than the slot\'s default for the band fails', () => {
  expectFail(HERO, (io) => {
    const rel = `fixtures/${SPLIT}.html`
    const text = readFileSync(path.join(io.dir, rel), 'utf8')
    io.write(rel, text.replace(/sizes="[^"]*"/, 'sizes="100vw"'))
  }, /sizes="100vw"; its slot \(half, band default\) gives/)
})
test('images: a srcset missing a candidate width fails', () => {
  expectFail(HERO, (io) => io.html(`${SPLIT}.html`, 'https://uploads.example/terrace-32.jpg 32w, ', ''), /srcset is not the candidates contract\/image-sizes\.json gives/)
})
test('images: a src that is not the widest width listed fails', () => {
  expectFail(HERO, (io) => io.html(`${SPLIT}.html`, 'src="https://uploads.example/terrace-1600.jpg"', 'src="https://uploads.example/terrace-1200.jpg"'), /is not the widest candidate of any media record/)
})
test('images: a candidate wider than the upload fails, and so does leaving out its own width', () => {
  expectFail(HERO, (io) => io.html(`${SPLIT}.html`, 'https://uploads.example/terrace-1600.jpg 1600w"', 'https://uploads.example/terrace-1600.jpg 1600w, https://uploads.example/terrace-1920.jpg 1920w"'), /srcset is not the candidates contract\/image-sizes\.json gives/)
  expectFail(HERO, (io) => io.json(`${SPLIT}.json`, (d) => { d.media.terrace.width = 1700 }), /src https:\/\/uploads\.example\/terrace-1600\.jpg is not the widest candidate|width is 1600; the media record says 1700/)
})
test('images: a media record that carries its own sizes fails', () => {
  expectFail(HERO, (io) => io.json(`${SPLIT}.json`, (d) => { d.media.terrace.sizes = '100vw' }), /media\.terrace\.sizes: a media record holds url, width, height/)
})
test('images: the srcset rule drops candidates below the viewport floor only for a bare vw share', async () => {
  const { widthsFor } = await import('./salt_image_slots.mjs')
  const table = JSON.parse(readFileSync(path.join(pkg, 'contract/image-sizes.json'), 'utf8'))
  assert.deepEqual(widthsFor(table, '100vw'), [640, 750, 828, 1080, 1200, 1920, 2048, 3840])
  assert.deepEqual(widthsFor(table, '(min-width: 64rem) 19rem, (min-width: 40rem) 50vw, 100vw').at(0), 384)
  assert.deepEqual(widthsFor(table, 'calc(100vw - 2rem)'), table.candidates)
})

test('form: a normaliser that masks an empty token fails the mutation proof', () => {
  expectFail(['contact'], (io) => {
    const src = readFileSync(path.join(pkg, 'normalise.mjs'), 'utf8')
    io.write('normalise.mjs', src.replace(" && attrOf(el, 'value') !== ''\n", '\n'))
  }, /emptying value on <input> does not change normalise's output/)
})
test('display: a phone written with an extension in brackets draws no link', () => {
  expectFail(['contact'], (io) => io.html('contact/closed-with-details.html', '<a class="salt-contact__link" href="tel:01174960123">0117 496 0123</a>', '<a class="salt-contact__link" href="tel:0117496012323">0117 496 0123 (23)</a>'), /section#display-forms gives no link/)
})
test('arrows: a drawn arrow needs the site to supply one', () => {
  expectFail(['page'], (io) => io.json('page/filter-showcase.json', (d) => { delete d.site.arrow }), /draws an arrow, but the case's site supplies none/)
})

test('arrows: only a section\'s call to action takes the site\'s arrow', () => {
  expectFail(['pricing'], (io) => {
    io.json('pricing/three-plans-featured.json', (d) => { d.site = { ...(d.site ?? {}), arrow: '→' } })
    io.html('pricing/three-plans-featured.html', '>Choose Starter</a>', '><span class="salt-button__label">Choose Starter<span class="salt-arrow" aria-hidden="true">&#x2060;→</span></span></a>')
  }, /"Choose Starter[^"]*" draws an arrow, which only a section's call to action takes/)
})

// The site chrome and the page views (SC-018).
const HEADER = 'site-header/menu-submenus-phone-cta-sticky'
const SWAPS = 'site-header/light-and-dark-logo'
test('chrome: the chrome and the views SC-018 names are required', () => {
  expectFail(HERO, () => {}, /site-header has no fixtures \(fixtures\/site-header\/<case>\.json and \.html\), which SC-018 and SC-021 require/)
  expectFail(HERO, () => {}, /not-found has no fixtures/)
})
test('chrome: a chrome or view case passes its own checks', () => {
  const dir = copy(['site-header', 'post', 'archive'])
  try {
    const r = run(dir)
    assert.doesNotMatch(r.out, /fixtures\/(site-header|post|archive)\//, r.out)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
test('chrome: a site key that is not declared fails, and logoHeight must be whole px', () => {
  expectFail(['site-header'], (io) => io.json(`${HEADER}.json`, (d) => { d.site.logoHeightPx = 48 }), /site\.logoHeightPx is not a declared site key/)
  expectFail(['site-header'], (io) => io.json(`${HEADER}.json`, (d) => { d.site.logoHeight = '48px' }), /site\.logoHeight is the logo's drawn height, a whole number of px/)
})
test('chrome: the chrome never holds priority media, and a view must say whether it does', () => {
  expectFail(['site-header'], (io) => io.json(`${HEADER}.json`, (d) => { d.context.priorityMedia = false }), /the chrome never holds the priority image/)
  expectFail(['post'], (io) => io.json('post/full.json', (d) => { delete d.context.priorityMedia }), /context\.priorityMedia must say whether the plan grants this view/)
})
test('chrome: a case under the wrong kind key fails', () => {
  expectFail(['post'], (io) => io.json('post/full.json', (d) => { d.chrome = d.view; delete d.view }), /unknown key chrome/)
})
test('SC-023: the archive and search views\' expected HTML writes pagination addresses as the placeholder, and no other case does', () => {
  expectFail(['archive'], (io) => io.html('archive/topic.html', 'data-step="next" rel="next" href="{{salt:page-href}}"', 'data-step="next" rel="next" href="/journal/topic/soil/page/2/"'),
    /archive\/topic\.html: the pagination link "Next" has href \/journal\/topic\/soil\/page\/2\/; the expected HTML of the archive view writes \{\{salt:page-href\}\}/)
  expectFail(['search'], (io) => io.html('search/results.html', 'data-step="next" rel="next" href="{{salt:page-href}}"', 'data-step="next" rel="next" href="/search/?q=hedge&amp;page=2"'),
    /search\/results\.html: the pagination link "Next" has href \/search\/\?q=hedge&page=2; the expected HTML of the search view writes \{\{salt:page-href\}\}/)
  expectFail(['listing'], (io) => io.html('listing/cards-with-pagination.html', 'href="/journal/page/3/" aria-label="Page 3"', 'href="{{salt:page-href}}" aria-label="Page 3"'),
    /listing\/cards-with-pagination\.html: the pagination link "3" has the placeholder/)
})
for (const [view, name, first, second, other] of [
  ['archive', 'topic', '/blog/topics/soil', '/blog/topics/soil?page=2', ['a card address changed', 'href="/journal/catching-rain/"', 'href="/blog/catching-rain"']],
  ['search', 'results', '/?s=hedge', '/?s=hedge&amp;paged=2', ['a result address changed', 'href="/services/hedge-cutting/"', 'href="/service/hedge-cutting"']],
]) {
  test(`SC-023: routedOf hides the shape of a pagination address and nothing else of the ${view} view's pagination`, async () => {
    const { routedOf, PLACEHOLDERS } = await import('../salt-contract/normalise.mjs')
    const expected = readFileSync(path.join(pkg, 'fixtures', view, `${name}.html`), 'utf8')
    const drawn = (html) => compare(routedOf(expected), routedOf(html)).equal
    const own = (html) => html.replace(`href="${PLACEHOLDERS.pageHref}" aria-label="Page 1"`, `href="${first}" aria-label="Page 1"`).replaceAll(PLACEHOLDERS.pageHref, second)
    assert.ok(expected.includes(PLACEHOLDERS.pageHref) && !own(expected).includes(PLACEHOLDERS.pageHref))
    assert.ok(drawn(own(expected)), 'another URL shape is no difference')
    // Without routedOf the same output differs, so only the cases the runner reads through it are spared.
    assert.equal(compare(expected, own(expected)).equal, false)
    const breaks = (what, from, to) => {
      const html = own(expected)
      assert.ok(html.includes(from), `${what}: the page holds ${from}`)
      assert.equal(drawn(html.replace(from, to)), false, what)
    }
    breaks('a page link left out', `<li><a class="salt-pagination__link" href="${second}" aria-label="Page 2">2</a></li>`, '')
    breaks('the current page unmarked', ' aria-current="page">1</a>', '>1</a>')
    breaks('another page marked current', 'aria-label="Page 2">', 'aria-label="Page 2" aria-current="page">')
    breaks('a label changed', 'aria-label="Page 2"', 'aria-label="2"')
    breaks('the next link\'s words changed', '>Next</a>', '>Older</a>')
    breaks('rel dropped', ' rel="next"', '')
    breaks('a link with no address', ` href="${first}" aria-label="Page 1"`, ' aria-label="Page 1"')
    breaks('a link with an empty address', `href="${first}" aria-label="Page 1"`, 'href="" aria-label="Page 1"')
    breaks('a link whose address is white space', `href="${first}" aria-label="Page 1"`, 'href=" \t" aria-label="Page 1"')
    breaks('a span where a link is drawn', `<a class="salt-pagination__link" href="${first}" aria-label="Page 1" aria-current="page">1</a>`, '<span class="salt-pagination__link" aria-current="page">1</span>')
    // Any other link is not a pagination link, so its address still compares.
    breaks(...other)
  })
}
test('SC-023: the team showcase draws its items in the order its input gives them', () => {
  const at = path.join(pkg, 'fixtures', 'collection-showcase', 'grid-team-contacts')
  const input = JSON.parse(readFileSync(`${at}.json`, 'utf8'))
  assert.equal(input.values.source, 'team')
  assert.deepEqual(input.values.query, { mode: 'automatic', count: 3 })
  const links = [...readFileSync(`${at}.html`, 'utf8').matchAll(/<h3><a class="salt-card__link" href="([^"]+)">([^<]+)/g)]
  const drawn = links.map((m) => m[2])
  assert.deepEqual(drawn, input.collections.team.map((item) => item.title))
  assert.deepEqual(links.map((m) => m[1]), input.collections.team.map((item) => item.href))
  // Not alphabetical by name or by title, so an adapter that sorts either way fails the case.
  assert.notDeepEqual(drawn, [...drawn].sort())
})
test('SC-023: a view\'s rich text is given as stored, so the level it is drawn at is refused in the input', () => {
  expectFail(['post'], (io) => io.json('post/full.json', (d) => { d.document.body = d.document.body.replace(/h3>/g, 'h1>') }),
    /post\/full\.json document\.body holds <h1>; rich text is given as stored, its headings h2 to h6/)
})
test('chrome: a view with a second h1 fails, and so does an h1 in the chrome', () => {
  // Inside content the markup leaves open (a nested section's block, the drawer's panel), so the
  // heading rule itself is what fails.
  expectFail(['archive'], (io) => io.html('archive/author.html', '<p class="salt-archive__bio">', '<p class="salt-archive__bio"><h1>Again</h1>'), /a view draws exactly one h1, its title \(section#single-h1\); this draws 2/)
  expectFail(['site-header'], (io) => io.html('site-header/drawer-open.html', '<div class="salt-drawer__panel">', '<div class="salt-drawer__panel">\n        <h1>Menu</h1>'), /the site-header draws an h1; the page's h1 belongs to its main/)
})
test('chrome: an id that is no landmark, anchor or vocabulary-owned part fails', () => {
  expectFail(['archive'], (io) => io.html('archive/author.html', '<p class="salt-archive__bio">', '<p class="salt-archive__bio"><span id="intro-1">x</span>'), /id intro-1 is not a landmark id, a section's anchor or <owner>__<part>/)
  expectFail(['archive'], (io) => io.html('archive/author.html', '<p class="salt-archive__bio">', '<p class="salt-archive__bio"><span id="nowhere__intro">x</span>'), /id nowhere__intro is not a landmark id/)
})
test('chrome: the logo\'s sizes is its drawn width at site.logoHeight', () => {
  expectFail(['site-header'], (io) => io.json(`${HEADER}.json`, (d) => { d.site.logoHeight = 40 }), /sizes="180px"; its slot \(logo\) gives "150px"/)
})
test('chrome: a logo is matched to its record by the exact template, never by prefix', () => {
  // The dark image's own record is renamed away; a record whose template is a prefix of its src
  // must not stand in for it.
  expectFail(['site-header'], (io) => io.json(`${SWAPS}.json`, (d) => {
    const dark = d.site.logo.dark
    d.media[dark].url = 'https://uploads.example/hollow-oak-night-{width}.png'
    d.media.prefix = { url: 'https://uploads.example/hollow-oak-{width}.png', width: 480, height: 120, alt: '' }
  }), /src https:\/\/uploads\.example\/hollow-oak-dark-480\.png fills no media record's template exactly/)
})

// Review of #13, 1 and 2: landmark ids on their own elements; owners from this file only.
test('chrome: a nested section anchored with a landmark id fails, and a landmark id off its element', () => {
  expectFail(['archive'], (io) => {
    const rel = 'fixtures/archive/topic.html'
    io.write(rel, readFileSync(path.join(io.dir, rel), 'utf8').replace('id="posts"', 'id="site-navigation"').replaceAll('posts__heading', 'site-navigation__heading'))
    io.json('archive/topic.json', (d) => { d.document.listing.values.settings.anchorId = 'site-navigation' })
  }, /a section anchored with the landmark id site-navigation renders as site-navigation-section/)
  expectFail(['archive'], (io) => io.html('archive/author.html', '<p class="salt-archive__bio">', '<p class="salt-archive__bio"><span id="main">x</span>'), /the landmark id main is on <span>, not its landmark element/)
})
test('chrome: an id owned by a file this one does not draw fails', () => {
  expectFail(['site-footer'], (io) => io.html('site-footer/consent-panel-open.html', 'id="site-footer__consent-statistics-description">', 'id="site-footer__consent-statistics-description"><span id="site-header__submenu-2">x</span>'), /id site-header__submenu-2 is not a landmark id, a section's anchor or <owner>__<part> owned by site-footer/)
})

test('chrome: a nested section\'s card titles rank below its heading (review of #13, 3)', () => {
  expectFail(['archive'], (io) => {
    const rel = 'fixtures/archive/topic.html'
    io.write(rel, readFileSync(path.join(io.dir, rel), 'utf8').replace(/<h3>/g, '<h2>').replace(/<\/h3>/g, '</h2>'))
  }, /<h2> in the nested section posts's body ranks at or above the section heading's level 2/)
})

test('images: a related service card takes the grid\'s card slot, three columns in the full band (review of #13, 5; SC-019)', async () => {
  const { slotOf, sizesOf } = await import('./salt_image_slots.mjs')
  const table = JSON.parse(readFileSync(path.join(pkg, 'contract/image-sizes.json'), 'utf8'))
  const list = { name: 'ul', attrs: [['class', 'salt-grid salt-showcase salt-related__list']], children: [] }
  const media = { name: 'div', attrs: [['class', 'salt-showcase__media']], children: [] }
  const placed = slotOf({ attrs: [], children: [] }, [media, list], 'service', () => undefined)
  // No shared stylesheet gives a view's main a measure, so the grid spans the full band (SC-019).
  assert.equal(placed.fixedBand, 'full')
  assert.equal(sizesOf(table, placed, placed.fixedBand), table.slots.card.bands.full['3'])
})

test('chrome: aria-current marks the link to context.path, and only it (review of #13, 6)', () => {
  const FOOT = 'site-footer/columns-socials-copyright'
  expectFail(['site-footer'], (io) => io.json(`${FOOT}.json`, (d) => { d.context.path = '/journal/' }), /marks \/about\/ current, but the page's path is \/journal\//)
  expectFail(['site-footer'], (io) => io.html(`${FOOT}.html`, ' aria-current="page">About us', '>About us'), /link to \/about\/, the page's path, lacks aria-current="page"/)
  expectFail(['post'], (io) => io.json('post/full.json', (d) => { delete d.context.path }), /marks a link current, but the case gives no context\.path/)
  expectFail(['site-header'], (io) => io.html('site-header/light-and-dark-logo.html', /<a class="salt-nav__link" href="(\/[a-z]+\/)">/.exec(readFileSync(path.join(pkg, 'fixtures/site-header/light-and-dark-logo.html'), 'utf8'))[0],
    /<a class="salt-nav__link" href="(\/[a-z]+\/)">/.exec(readFileSync(path.join(pkg, 'fixtures/site-header/light-and-dark-logo.html'), 'utf8'))[0].replace('">', '" aria-current="page">')), /marks \/[a-z]+\/ current, but the page's path is \//)
})
test('chrome: a menu that links the current page twice marks both current (review of #13, A)', () => {
  const FOOT = 'site-footer/columns-socials-copyright'
  const dir = copy(['site-footer'], (io) => io.html(`${FOOT}.html`, '<a class="salt-footer__link" href="/about/" aria-current="page">About us</a>',
    '<a class="salt-footer__link" href="/about/" aria-current="page">About us</a></li>\n            <li><a class="salt-footer__link" href="/about/" aria-current="page">Who we are</a>'))
  try {
    const r = run(dir)
    assert.doesNotMatch(r.out, /fixtures\/site-footer\//, r.out)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('chrome: a nested section takes its anchor, spacing and track from document.listing (review of #13, 8)', () => {
  expectFail(['archive'], (io) => io.json('archive/topic.json', (d) => { d.document.listing.values.settings.anchorId = 'stories' }), /<section\.salt-section> id="posts" is not "<anchor>"/)
  expectFail(['archive'], (io) => io.json('archive/topic.json', (d) => { d.document.listing.values.settings.spacing = 'lg' }), /data-spacing="md" disagrees with the case, which gives "lg"/)
  expectFail(['archive'], (io) => io.json('archive/topic.json', (d) => { d.document.listing.track = 'listing-2' }), /data-track="listing-1" disagrees with the case, which gives "listing-2"/)
  expectFail(['archive'], (io) => io.json('archive/topic.json', (d) => { delete d.document.listing }), /the archive nests a section, so document\.listing \(a view\) or document\.sections \(a page\) must describe it/)
})

test('chrome: a nested section with a background image must draw it, as a section case does (review of #13, B)', () => {
  const withImage = (d) => { d.document.listing.values.settings.backgroundImage = { image: 'soil' }; d.media.soil.focalPoint = { x: 30, y: 60 } }
  const tag = 'data-track="listing-1"'
  // Without data-media: refused, as for a section case.
  expectFail(['archive'], (io) => io.json('archive/topic.json', withImage), /<section\.salt-section> lacks data-media, which the markup requires when a background image is/)
  // With data-media but no background layer: the layer is required.
  expectFail(['archive'], (io) => { io.json('archive/topic.json', withImage); io.html('archive/topic.html', tag, `data-media ${tag}`) }, /background is not drawn, but a background image is set/)
  // With the layer but no fit or focal point: both are required.
  expectFail(['archive'], (io) => {
    io.json('archive/topic.json', withImage)
    const u = (w) => `https://uploads.example/soil-health-${w}.jpg`
    const bg = `<img class="salt-section__media" src="${u(800)}" srcset="${u(640)} 640w, ${u(750)} 750w, ${u(800)} 800w" sizes="100vw" width="800" height="600" alt="" aria-hidden="true" loading="lazy" decoding="async">` +
      '\n    <div class="salt-section__scrim" data-strength="strong"></div>'
    io.html('archive/topic.html', tag, `data-media ${tag}`)
    io.html('archive/topic.html', '    <div class="salt-section__content">', `    ${bg}\n    <div class="salt-section__content">`)
  }, /<img\.salt-section__media> lacks data-fit, which the markup requires/)
})

test('chrome: data-current-section marks the item whose submenu links the page, and no other (review of #13, C)', () => {
  expectFail(['site-header'], (io) => {
    io.html(`${HEADER}.html`, '<li class="salt-nav__item" data-current-section>', '<li class="salt-nav__item">')
    io.html(`${HEADER}.html`, '<li class="salt-nav__item">\n          <a class="salt-nav__link" href="/journal/">', '<li class="salt-nav__item" data-current-section>\n          <a class="salt-nav__link" href="/journal/">')
  }, /<li\.salt-nav__item> carries data-current-section, but no link in its submenu is to \/services\/planting-plans\//)
})

test('chrome: document.listing\'s values give the nested heading\'s text, and its anchor once (review of #13, D; #14, 1)', () => {
  expectFail(['archive'], (io) => io.json('archive/topic.json', (d) => { d.document.listing.values.heading = 'Older posts' }), /the nested section's heading reads "Latest posts"; its values give "Older posts"/)
  expectFail(['archive'], (io) => io.json('archive/topic.json', (d) => { d.document.listing.values.heading = 3 }), /document\.listing\.values\.heading must be a string/)
  expectFail(['archive'], (io) => io.json('archive/topic.json', (d) => { d.document.listing.anchorId = 'stories' }), /document\.listing\.anchorId: the nested section is described by values, headingLevel, track, index/)
})

test('chrome: the gate requires exactly the runner\'s list of chrome and view files, from one place (review of #13, E)', async () => {
  const { REQUIRED_FILES } = await import('../salt-contract/conformance.mjs')
  const dir = copy(HERO)
  try {
    const missing = [...run(dir).out.matchAll(/✗ ([a-z-]+) has no fixtures \(fixtures\/[a-z-]+\/<case>\.json and \.html\), which SC-018 and SC-021 require/g)].map((m) => m[1])
    assert.deepEqual(missing.sort(), [...REQUIRED_FILES].sort())
  } finally { rmSync(dir, { recursive: true, force: true }) }
  const src = readFileSync(script, 'utf8')
  assert.match(src, /import \{[^}]*\bREQUIRED_FILES\b[^}]*\} from '\.\.\/salt-contract\/conformance\.mjs'/, 'the gate imports the runner\'s list')
  assert.doesNotMatch(src, /\[[^\]]*'not-found'[^\]]*\]/, 'the gate keeps no list of its own')
})

// The case study view (SC-021).
test('sc-021: the case study view is required: the package without its fixtures fails, naming it alone', () => {
  const others = readdirSync(path.join(pkg, 'fixtures')).filter((s) => s !== 'case-study')
  const dir = copy(others)
  try {
    const r = run(dir)
    assert.notEqual(r.code, 0, r.out)
    const missing = [...r.out.matchAll(/✗ ([a-z-]+) has no fixtures/g)].map((m) => m[1])
    assert.deepEqual(missing, ['case-study'], r.out)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
test('sc-021: the case study cases pass their own checks', () => {
  const dir = copy(['case-study'])
  try { assert.doesNotMatch(run(dir).out, /fixtures\/case-study\//, run(dir).out) } finally { rmSync(dir, { recursive: true, force: true }) }
})
const FLOW_OPEN = '      <div class="salt-case-study-view__flow-media">'
// Cut the indented element that opens with `open`, through its close at the same indent.
const cutting = (rel, open) => (io) => {
  const t = io.read(rel)
  const start = t.indexOf(open)
  const close = `\n${open.match(/^ */)[0]}</div>\n`
  io.write(`fixtures/${rel}`, t.slice(0, start) + t.slice(t.indexOf(close, start) + close.length))
}
test('sc-034: the hero image is the featured image, first in the story, and the only priority image', () => {
  expectFail(['case-study'], (io) => io.html('case-study/full.html', 'fetchpriority="high" decoding="async"', 'loading="lazy" decoding="async"'), /fixtures\/case-study\/full\.html: the priority image must be in case-study's hero-image/)
  // The flow image claiming priority beside the hero.
  expectFail(['case-study'], (io) => io.html('case-study/full.html', 'alt="The glasshouse half reglazed, its frames stripped back to bare timber" loading="lazy"', 'alt="The glasshouse half reglazed, its frames stripped back to bare timber" fetchpriority="high"'), /2 images claim fetchpriority=high/)
  // No featured image: the flow image is not promoted to priority.
  expectFail(['case-study'], (io) => io.html('case-study/flow-only.html', 'alt="A shaded courtyard of ferns and multi-stemmed birches beside the river" loading="lazy"', 'alt="A shaded courtyard of ferns and multi-stemmed birches beside the river" fetchpriority="high"'), /fixtures\/case-study\/flow-only\.html: an img claims priority, but case-study's markup gives priority to none here/)
  // The hero image back inside the header row, as before the header row (SC-036).
  expectFail(['case-study'], (io) => {
    const t = io.read('case-study/full.html')
    const start = t.indexOf('      <div class="salt-case-study-view__media">')
    const end = t.indexOf('      </div>\n', start) + '      </div>\n'.length
    const hero = t.slice(start, end)
    io.write('fixtures/case-study/full.html', (t.slice(0, start) + t.slice(end)).replace('    </header>\n', hero + '    </header>\n'))
  }, /fixtures\/case-study\/full\.html: .*<header\.salt-case-study-view__header>: <div\.salt-case-study-view__media> is not in the markup at this point/)
  // The hero image after the challenge: it opens the story.
  expectFail(['case-study'], (io) => {
    const t = io.read('case-study/full.html')
    const start = t.indexOf('      <div class="salt-case-study-view__media">')
    const end = t.indexOf('      </div>\n', start) + '      </div>\n'.length
    const hero = t.slice(start, end)
    const rest = t.slice(0, start) + t.slice(end)
    const flow = rest.indexOf('      <div class="salt-case-study-view__flow-media">')
    io.write('fixtures/case-study/full.html', rest.slice(0, flow) + hero + rest.slice(flow))
  }, /fixtures\/case-study\/full\.html: .*<div\.salt-case-study-view__story> \[flow-media\]: <div\.salt-case-study-view__media> has classes "salt-case-study-view__media"; the markup gives "salt-case-study-view__flow-media"/)
  // The band's hero image takes the story's slot, the aside beside it or not (SC-036).
  expectFail(['case-study'], (io) => io.html('case-study/band.html', 'sizes="(min-width: 44rem) 42rem, calc(100vw - 2rem)"', 'sizes="(min-width: 64rem) 60rem, 100vw"'), /fixtures\/case-study\/band\.html: <img> sizes="\(min-width: 64rem\) 60rem, 100vw"; its slot \(story\) gives/)
})
test('sc-034: the case-study image is drawn between the challenge and the solution, once, and never in an empty wrapper', () => {
  // Absent from the case, but drawn.
  expectFail(['case-study'], (io) => io.json('case-study/full.json', (d) => { delete d.document.caseStudyImage }), /fixtures\/case-study\/full\.html: flow-media is drawn, but the markup draws it only when caseStudyImage resolves/)
  // Given, but not drawn.
  expectFail(['case-study'], cutting('case-study/full.html', FLOW_OPEN), /fixtures\/case-study\/full\.html: flow-media is not drawn, but caseStudyImage resolves/)
  // Not resolving: no empty wrapper is kept.
  expectFail(['case-study'], (io) => io.json('case-study/flow-only.json', (d) => { d.document.caseStudyImage = 'missing' }), /flow-only\.(json|html): /)
  // The same media item in both fields: drawn once, in the hero.
  expectFail(['case-study'], (io) => io.json('case-study/full.json', (d) => { d.document.caseStudyImage = 'walled-garden' }), /fixtures\/case-study\/full\.html: flow-media is drawn, but the markup draws it only when caseStudyImage resolves to a media item other than the featured image/)
  // Identity is the media id: two records with the same alt text and file name are still two items.
  expectFail(['case-study'], (io) => io.json('case-study/duplicate.json', (d) => { d.media['hedge-copy'] = { ...d.media.hedge }; d.document.caseStudyImage = 'hedge-copy' }), /fixtures\/case-study\/duplicate\.html: flow-media is not drawn, but caseStudyImage resolves to a media item other than the featured image/)
  // The flow image drawing the featured image's item instead of its own.
  expectFail(['case-study'], (io) => io.html('case-study/full.html', 'https://uploads.example/walled-garden-glasshouse-1800.jpg"', 'https://uploads.example/walled-garden-2400.jpg"'), /fixtures\/case-study\/full\.html: the case study's flow-media draws https:\/\/uploads\.example\/walled-garden-2400\.jpg; it draws the media item "walled-garden-glasshouse"/)
  // Out of place: after the solution.
  expectFail(['case-study'], (io) => {
    const t = io.read('case-study/full.html')
    const start = t.indexOf(FLOW_OPEN)
    const end = t.indexOf('      </div>\n', start) + '      </div>\n'.length
    const flow = t.slice(start, end)
    const rest = t.slice(0, start) + t.slice(end)
    const gallery = rest.indexOf('      <section class="salt-case-study-view__section" aria-labelledby="case-study__gallery-heading">')
    io.write('fixtures/case-study/full.html', rest.slice(0, gallery) + flow + rest.slice(gallery))
  }, /fixtures\/case-study\/full\.html: .*<div\.salt-case-study-view__flow-media> where the markup has gallery \(section\)/)
  // The removed aside markup is refused.
  expectFail(['case-study'], (io) => io.html('case-study/full.html', '<article class="salt-case-study-view">', '<article class="salt-case-study-view" data-media="aside" data-aside-rows="4">'), /<article\.salt-case-study-view> carries data-media, which the markup does not declare/)
  expectFail(['case-study'], (io) => io.json('case-study/full.json', (d) => { d.site.caseStudy = { media: 'aside' } }), /site\.caseStudy is \{ header, headerTone, headerToneDark, related \}/)
})
test('sc-036: the story images take the story slot, and a gallery frame a column of its grid, with or without the aside', () => {
  // The old content slot, and the story slot on a gallery frame, are refused.
  expectFail(['case-study'], (io) => io.html('case-study/full.html', 'sizes="(min-width: 44rem) 42rem, calc(100vw - 2rem)"', 'sizes="(min-width: 64rem) 60rem, 100vw"'), /fixtures\/case-study\/full\.html: <img> sizes="\(min-width: 64rem\) 60rem, 100vw"; its slot \(story\) gives/)
  expectFail(['case-study'], (io) => io.html('case-study/no-solution.html', 'sizes="(min-width: 48.01rem) 13rem, (min-width: 44rem) 20.25rem, (min-width: 40.01rem) calc((100vw - 3.5rem) / 2), calc(100vw - 2rem)"', 'sizes="(min-width: 44rem) 42rem, calc(100vw - 2rem)"'), /fixtures\/case-study\/no-solution\.html: <img> sizes="[^"]*"; its slot \(story-gallery\) gives/)
  expectFail(['case-study'], (io) => io.html('case-study/full.html', 'sizes="(min-width: 48.01rem) 13rem, (min-width: 44rem) 20.25rem, (min-width: 40.01rem) calc((100vw - 3.5rem) / 2), calc(100vw - 2rem)"', 'sizes="(min-width: 44rem) 42rem, calc(100vw - 2rem)"'), /fixtures\/case-study\/full\.html: <img> sizes="[^"]*"; its slot \(story-gallery\) gives/)
})
test('sc-036: the aside draws a row only with a value, and is not drawn with none', () => {
  const ROW = (kind) => new RegExp(`\\n        <div class="salt-case-study-view__detail salt-case-study-view__${kind}">[\\s\\S]*?\\n        </div>`)
  const without = (rel, re) => (io) => io.write(`fixtures/${rel}`, io.read(rel).replace(re, ''))
  // A row drawn though the case gives no value, and a value with no row.
  expectFail(['case-study'], (io) => io.json('case-study/full.json', (d) => { d.document.sector = ' ' }), /full\.html: sector is drawn, but the markup draws it only when the sector's name is not empty/)
  expectFail(['case-study'], without('case-study/full.html', ROW('client')), /full\.html: client is not drawn, but the client's name is not empty/)
  // The row's value is the case's.
  expectFail(['case-study'], (io) => io.html('case-study/full.html', '>Hospitality and food<', '>Food<'), /full\.html: the aside's sector draws "Food"; the case gives "Hospitality and food"/)
  // No facts: no aside at all, and an empty aside is refused.
  expectFail(['case-study'], (io) => io.html('case-study/minimal.html', '    </header>\n  </article>', '    </header>\n    <aside class="salt-case-study-view__aside" aria-label="Project details">\n      <dl class="salt-case-study-view__details"></dl>\n    </aside>\n  </article>'), /minimal\.html: aside is drawn, but the markup draws it only when a detail, the client, the sector or a service is drawn/)
  expectFail(['case-study'], (io) => io.json('case-study/sector-plain-service.json', (d) => { delete d.document.sector; d.document.services = [] }), /sector-plain-service\.html: aside is drawn, but the markup draws it only when/)
  // The aside follows the story in the source, so it never leads on a narrow screen.
  expectFail(['case-study'], (io) => {
    const t = io.read('case-study/full.html')
    const start = t.indexOf('    <aside class="salt-case-study-view__aside"')
    const end = t.indexOf('    </aside>\n', start) + '    </aside>\n'.length
    const aside = t.slice(start, end)
    const rest = t.slice(0, start) + t.slice(end)
    io.write('fixtures/case-study/full.html', rest.replace('    <div class="salt-case-study-view__story">\n', aside + '    <div class="salt-case-study-view__story">\n'))
  }, /fixtures\/case-study\/full\.html: .*<article\.salt-case-study-view>: <div\.salt-case-study-view__story> is not in the markup at this point/)
  // No part of the story drawn: no empty story wrapper.
  expectFail(['case-study'], (io) => io.html('case-study/minimal.html', '    </header>\n  </article>', '    </header>\n    <div class="salt-case-study-view__story"></div>\n  </article>'), /fixtures\/case-study\/minimal\.html: story is drawn, but the markup draws it only when a part of the story is drawn/)
  // The facts never repeat in the header.
  expectFail(['case-study'], (io) => io.html('case-study/full.html', '<h1>Restoring the walled garden</h1>', '<h1>Restoring the walled garden</h1>\n        <p class="salt-case-study-view__client">Hollin Farm</p>'), /fixtures\/case-study\/full\.html: .*<p\.salt-case-study-view__client> has classes "salt-case-study-view__client"; the markup gives "salt-case-study-view__summary"/)
})
test('sc-036: a service links only to its own public page, and is plain text without one', () => {
  // A service with no public page drawn as a link, and a linked one drawn plain.
  expectFail(['case-study'], (io) => io.html('case-study/sector-plain-service.html', '>Site survey<', '><a class="salt-case-study-view__service-link" href="/services/site-survey/">Site survey</a><'), /the aside's service 2 links to \/services\/site-survey\/; it has no public page, so it is plain text/)
  expectFail(['case-study'], (io) => io.html('case-study/sector-plain-service.html', '<a class="salt-case-study-view__service-link" href="/services/orchard-planting/">Orchard planting</a>', 'Orchard planting'), /the aside's service 1 is plain text; it links to its page, \/services\/orchard-planting\//)
  // A guessed address is refused.
  expectFail(['case-study'], (io) => io.html('case-study/full.html', 'href="/services/garden-design/"', 'href="/services/garden-design"'), /the aside's service 1 links to \/services\/garden-design; it links to its page, \/services\/garden-design\//)
  // The client is never a link.
  expectFail(['case-study'], (io) => io.html('case-study/full.html', '>Hollin Farm<', '><a href="/clients/hollin-farm/">Hollin Farm</a><'), /full\.html: the aside's client is a link; a client is never a link/)
})
const BAND = 'case-study/band.html'
const BAND_HEADER = '<header class="salt-section salt-case-study-view__header" data-tone="brand-tint" data-tone-dark="surface-inverse" data-spacing="md" data-width="default">'
test('sc-021: a header band is required of some case, and the site gives it as header band with its tones', () => {
  expectFail(['case-study'], (io) => io.json('case-study/band.json', (d) => { delete d.site.caseStudy.header }), /view case-study: no case renders header band \(site\.caseStudy\.header\)/)
  expectFail(['case-study'], (io) => io.json('case-study/band.json', (d) => { delete d.site.caseStudy.headerTone }), /site\.caseStudy is .*with a band only, its tone/)
  expectFail(['case-study'], (io) => io.json('case-study/full.json', (d) => { d.site.caseStudy = { headerTone: 'surface' } }), /fixtures\/case-study\/full\.json: site\.caseStudy is .*with a band only/)
})
test('sc-021: the header band is drawn as a section band: its tones the site\'s, md spacing and the default width', () => {
  expectFail(['case-study'], (io) => io.html(BAND, 'data-tone="brand-tint"', 'data-tone="surface"'), /data-tone="surface" disagrees with the case, which gives "brand-tint"/)
  expectFail(['case-study'], (io) => io.html(BAND, 'data-tone-dark="surface-inverse"', 'data-tone-dark="brand-tint"'), /data-tone-dark="brand-tint" disagrees with the case, which gives "surface-inverse"/)
  expectFail(['case-study'], (io) => io.json('case-study/band.json', (d) => { delete d.site.caseStudy.headerToneDark }), /data-tone-dark="surface-inverse" disagrees with the case, which gives "brand-tint"/)
  expectFail(['case-study'], (io) => io.html(BAND, ' data-spacing="md"', ' data-spacing="lg"'), /data-spacing="lg" is not "md"/)
  expectFail(['case-study'], (io) => io.html(BAND, ' data-width="default"', ''), /<header\.salt-section\.salt-case-study-view__header> lacks data-width, which the markup requires/)
  expectFail(['case-study'], (io) => io.html(BAND, ' data-width="default"', ' data-width="default" style="--salt-section-space: var(--space-section-md)"'), /<header\.salt-section\.salt-case-study-view__header> carries style, which the markup does not declare/)
  expectFail(['case-study'], (io) => io.html(BAND, 'class="salt-section salt-case-study-view__header"', 'class="salt-case-study-view__header"'), /<header\.salt-case-study-view__header> has classes "salt-case-study-view__header"; the markup gives "salt-case-study-view__header salt-section"/)
})
test('sc-021: the band\'s parts sit in its content div, and only a band\'s article carries data-header', () => {
  expectFail(['case-study'], (io) => io.html(BAND, `${BAND_HEADER}\n      <div class="salt-section__content">`, BAND_HEADER), /<p\.salt-case-study-view__back> where the markup has header-content \(div\)/)
  expectFail(['case-study'], (io) => io.html(BAND, ' data-header="band"', ''), /<article\.salt-case-study-view> lacks data-header, which the markup requires/)
  expectFail(['case-study'], (io) => io.html('case-study/minimal.html', '<article class="salt-case-study-view">', '<article class="salt-case-study-view" data-header="band">'), /fixtures\/case-study\/minimal\.html: .*<article\.salt-case-study-view> carries data-header, which the markup does not declare/)
})

// SC-019's markup gaps, closed.
const SC019_HEADER = 'site-header/menu-submenus-phone-cta-sticky'
test('sc-019: the span form of the submenu toggle carries no type, the button form does', () => {
  expectFail(['site-header'], (io) => io.html(`${SC019_HEADER}.html`, '<span class="salt-nav__toggle" ', '<span class="salt-nav__toggle" type="button" '), /<span\.salt-nav__toggle> carries type, which the markup draws only when button form/)
})
test('sc-019: the theme toggle\'s span server form carries none of the button\'s attributes', () => {
  expectFail(['site-header'], (io) => io.html('site-header/theme-toggle.html', '<span class="salt-theme-toggle" aria-hidden="true"></span>', '<span class="salt-theme-toggle" aria-hidden="true" aria-pressed="false"></span>'), /<span\.salt-theme-toggle> carries aria-pressed, which the markup draws only when button form/)
  expectFail(['site-footer'], (io) => io.html('site-footer/display-preferences.html', '<span class="salt-theme-toggle" aria-hidden="true"></span>', '<button class="salt-theme-toggle" type="button" aria-pressed="false"></button>'), /<button\.salt-theme-toggle> lacks aria-label, which the markup requires when button form/)
})
test('sc-019: the drawer and the consent panel are drawn open', () => {
  expectFail(['site-header'], (io) => io.html('site-header/drawer-open.html', '<dialog class="salt-drawer" open', '<dialog class="salt-drawer"'), /<dialog\.salt-drawer> lacks open, which the markup requires/)
  expectFail(['site-footer'], (io) => io.html('site-footer/consent-panel-open.html', '<dialog class="salt-consent-panel" open', '<dialog class="salt-consent-panel"'), /<dialog\.salt-consent-panel> lacks open, which the markup requires/)
})
test('sc-024: the consent control is aria-disabled="true" everywhere but beside its open panel', () => {
  const CONTROL = ' data-salt-consent-preferences="" aria-disabled="true">'
  const HYDRATED = ' data-salt-consent-preferences="">'
  const lacks = /<button\.salt-button> lacks aria-disabled, which the markup requires when until script hydrates/
  const carries = /<button\.salt-button> carries aria-disabled, which the markup draws only when until script hydrates/
  // Every footer with a consent mechanism wired and its panel closed draws the control disabled (SC-030).
  for (const name of ['columns-socials-copyright', 'consent-wired']) expectFail(['site-footer'], (io) => io.html(`site-footer/${name}.html`, CONTROL, HYDRATED), lacks)
  // Only script opens the panel, so the control beside it has hydrated.
  expectFail(['site-footer'], (io) => io.html('site-footer/consent-panel-open.html', HYDRATED, CONTROL), carries)
  // The drawer's state says nothing of this control.
  const drawer = copy(['site-footer'], (io) => io.json('site-footer/consent-wired.json', (d) => { d.state = { drawerOpen: true } }))
  try { assert.doesNotMatch(run(drawer).out, /aria-disabled/, run(drawer).out) } finally { rmSync(drawer, { recursive: true, force: true }) }
  // The state decides, not the case's name: with the dialog and its state both gone, the control is the server's again.
  const DIALOG = /\s*<dialog class="salt-consent-panel"[\s\S]*<\/dialog>/
  expectFail(['site-footer'], (io) => {
    io.json('site-footer/consent-panel-open.json', (d) => { delete d.state })
    const rel = 'fixtures/site-footer/consent-panel-open.html'
    const html = readFileSync(path.join(io.dir, rel), 'utf8')
    assert.match(html, DIALOG)
    io.write(rel, html.replace(DIALOG, ''))
  }, lacks)
  expectFail(['site-footer'], (io) => io.html('site-footer/consent-wired.html', CONTROL, ' data-salt-consent-preferences="" aria-disabled="false">'), /<button\.salt-button> aria-disabled="false" is not "true"/)
  expectFail(['site-footer'], (io) => io.html('site-footer/consent-wired.html', CONTROL, ' data-salt-consent-preferences="" disabled>'), /<button\.salt-button> carries disabled, which the markup does not declare/)
})
test('sc-024: a panel is drawn open if and only if the case\'s state says so', () => {
  const DIALOG = /\s*<dialog class="salt-(?:consent-panel|drawer)"[\s\S]*<\/dialog>/
  const undrawn = (set, name) => (io) => {
    const rel = `fixtures/${set}/${name}.html`
    const html = readFileSync(path.join(io.dir, rel), 'utf8')
    assert.match(html, DIALOG)
    io.write(rel, html.replace(DIALOG, ''))
  }
  // The open dialog without its state, and with the state false.
  expectFail(['site-footer'], (io) => io.json('site-footer/consent-panel-open.json', (d) => { delete d.state }), /consent-panel-open\.html: the consent panel is drawn, but the case's state does not say it is open \(state\.consentPanelOpen\)/)
  expectFail(['site-footer'], (io) => io.json('site-footer/consent-panel-open.json', (d) => { d.state = { consentPanelOpen: false } }), /the consent panel is drawn, but the case's state does not say it is open/)
  expectFail(['site-header'], (io) => io.json('site-header/drawer-open.json', (d) => { delete d.state }), /drawer-open\.html: the drawer is drawn, but the case's state does not say it is open \(state\.drawerOpen\)/)
  // The state without the dialog.
  expectFail(['site-footer'], undrawn('site-footer', 'consent-panel-open'), /consent-panel-open\.html: state\.consentPanelOpen says the consent panel is open, but it is not drawn/)
  expectFail(['site-footer'], (io) => io.json('site-footer/display-preferences.json', (d) => { d.state = { consentPanelOpen: true } }), /display-preferences\.html: state\.consentPanelOpen says the consent panel is open, but it is not drawn/)
  expectFail(['site-header'], undrawn('site-header', 'drawer-open'), /drawer-open\.html: state\.drawerOpen says the drawer is open, but it is not drawn/)
  expectFail(['site-footer'], (io) => io.json('site-footer/display-preferences.json', (d) => { d.state = { drawerOpen: true } }), /display-preferences\.html: state\.drawerOpen says the drawer is open, but it is not drawn/)
})
test('sc-024: a panel\'s state is true or false, and nothing else', () => {
  for (const [set, name, key] of [['site-footer', 'consent-panel-open', 'consentPanelOpen'], ['site-header', 'drawer-open', 'drawerOpen']]) {
    for (const value of ['false', 'true', {}, [], 1, 0, null]) {
      expectFail([set], (io) => io.json(`${set}/${name}.json`, (d) => { d.state = { [key]: value } }), new RegExp(`${name}\\.json: state\\.${key} is true or false; it is `))
    }
  }
  for (const state of ['open', [], 1, null]) expectFail(['site-footer'], (io) => io.json('site-footer/display-preferences.json', (d) => { d.state = state }), /display-preferences\.json: state is an object/)
})
test('sc-024: every state is documented, and the README\'s state row and the gate agree', () => {
  const readme = readFileSync(path.join(pkg, 'README.md'), 'utf8')
  assert.ok(readme.includes('`drawerOpen` (') && readme.includes('`themeScheme`'))
  expectFail(['site-footer'], (io) => io.json('site-footer/display-preferences.json', (d) => { d.state = { menuOpen: true } }), /state\.menuOpen is not a documented state \(consentPanelOpen, drawerOpen, themeScheme\)/)
  expectFail(['site-footer'], (io) => io.write('README.md', readme.replace('`drawerOpen` (', '`searchOpen`: the search is open. `drawerOpen` (')), /README\.md documents the state searchOpen, which the gate does not know/)
  expectFail(['site-footer'], (io) => io.write('README.md', readme.replace('`drawerOpen` (', 'The drawer (')), /README\.md's `state` row does not document drawerOpen, a state the gate knows/)
  expectFail(['site-footer'], (io) => io.write('README.md', readme.replace('| `state` |', '| `states` |')), /README\.md: no `state` row/)
  expectFail(['site-footer'], (io) => rmSync(path.join(io.dir, 'README.md')), /README\.md is missing, so the states a case may carry are documented nowhere/)
})
test('sc-019: the search input keeps the query', () => {
  expectFail(['search'], (io) => io.html('search/results.html', ' value="hedge"', ''), /<input\.salt-search__input> lacks value, which the markup requires when a query is set/)
  expectFail(['search'], (io) => io.html('search/results.html', ' value="hedge"', ' value="hedges"'), /value="hedges" disagrees with the case, which gives "hedge"/)
})
test('sc-019: an untitled footer column\'s list takes the nav\'s name', () => {
  expectFail(['site-footer'], (io) => io.html('site-footer/single-flat-menu-inverse.html', 'role="list" aria-label="Footer">', 'role="list">'), /<ul\.salt-footer__links> lacks aria-label, which the markup requires when the column has no title/)
  expectFail(['site-footer'], (io) => io.html('site-footer/single-flat-menu-inverse.html', 'role="list" aria-label="Footer">', 'role="list" aria-label="Links">'), /aria-label="Links" disagrees with the case, which gives "Footer"/)
})
test('sc-019: the header logo loads eagerly, the footer\'s lazily', () => {
  expectFail(['site-header'], (io) => {
    const rel = 'fixtures/site-header/light-and-dark-logo.html'
    io.write(rel, readFileSync(path.join(io.dir, rel), 'utf8').replaceAll('loading="eager"', 'loading="lazy"'))
  }, /the header logo of the default scheme is above the fold, so it must be loading="eager"/)
  // SC-025: only the default scheme's logo is eager; the other scheme's is lazy.
  expectFail(['site-header'], (io) => {
    const rel = 'fixtures/site-header/light-and-dark-logo.html'
    io.write(rel, readFileSync(path.join(io.dir, rel), 'utf8').replace(/(salt-logo__dark[^>]*)loading="lazy"/, '$1loading="eager"'))
  }, /the header logo of the scheme the page does not arrive in must be loading="lazy"/)
  expectFail(['site-footer'], (io) => {
    const rel = 'fixtures/site-footer/single-flat-menu-inverse.html'
    io.write(rel, readFileSync(path.join(io.dir, rel), 'utf8').replace(/(salt-logo__image[^>]*)loading="lazy"/, '$1loading="eager"'))
  }, /an img that is not the priority image must be loading="lazy"/)
})
test('sc-019: the header phone glyph carries no data-size', () => {
  expectFail(['site-header'], (io) => io.html(`${SC019_HEADER}.html`, 'data-icon="phone" ', 'data-icon="phone" data-size="sm" '), /carries data-size, which the markup draws only when never on the header phone glyph/)
})

// The page (SC-019).
const PAGE = 'page/header-section-footer'
test('page: a page drawing the header must carry the scriptless style in its head', () => {
  expectFail(['page'], (io) => {
    const rel = `fixtures/${PAGE}.html`
    io.write(rel, readFileSync(path.join(io.dir, rel), 'utf8').replace(/ *<noscript>[\s\S]*?<\/noscript>\n/, ''))
  }, /the page draws the header, so its head carries the scriptless phone layout's noscript style/)
})
test('page: the salt.css link is required in the head', () => {
  expectFail(['page'], (io) => io.html(`${PAGE}.html`, '    <link rel="stylesheet" href="/salt.css">\n', ''), /page\/header-section-footer\.html: .*(requires stylesheet|where the markup has stylesheet)/)
})
test('page: a nested section is read against its own root', () => {
  expectFail(['page'], (io) => io.html(`${PAGE}.html`, 'data-align="left"', 'data-align="justify"'), /data-align="justify" disagrees with the case, which gives "left"/)
})
test('page: one h1 on the page, the section\'s or the fallback', () => {
  expectFail(['page'], (io) => io.html('page/fallback-heading.html', '<h1 class="salt-sr-only">Hartley Gardens</h1>\n', ''), /a page draws exactly one h1, a section's or the fallback heading \(section#single-h1\); this draws 0/)
})
test('page: document.sections describes the page\'s one section', () => {
  expectFail(['page'], (io) => io.json(`${PAGE}.json`, (d) => { d.document.sections.push(d.document.sections[0]) }), /document\.sections lists the page's one section/)
})

test('page: the page kind is defined once, in the runner, and the gate imports it (review of #14, 10)', () => {
  const src = readFileSync(script, 'utf8')
  assert.match(src, /import \{[^}]*\bfileKind\b[^}]*\} from '\.\.\/salt-contract\/conformance\.mjs'/)
  assert.doesNotMatch(src, /id === 'page'/, 'the gate names no page kind of its own')
})

test('pageOf: WordPress-shaped body attributes and footer delivery do not count (review of #14, 2)', async () => {
  const { pageOf } = await import('../salt-contract/normalise.mjs')
  const head = '<head><link rel="stylesheet" href="/salt.css"></head>'
  const ours = `<html>${head}<body><a class="salt-skip-link" href="#main">Skip</a><main id="main"></main></body></html>`
  const wp = `<html>${head}<body class="home page-template-default page page-id-2 wp-custom-logo"><a class="salt-skip-link" href="#main">Skip</a><main id="main"></main>` +
    `<link rel='stylesheet' id='salt-print-css' href='/print.css' media='print'><style id='global-styles-inline-css'>body{}</style>` +
    `<script type="speculationrules">{}</script><script src='/wp-includes/js/x.js' id='x-js'></script></body></html>`
  same(pageOf(ours), pageOf(wp))
  // next/font's className on body too; a real body element still counts.
  same(pageOf(ours), pageOf(ours.replace('<body>', '<body class="__variable_a1b2">')))
  differ(pageOf(ours), pageOf(wp.replace('</main>', '</main><p>Extra</p>')))
})

test("pageOf: the filter's noscript counts only on a page that draws a filter (review of #44, N1, N2)", async () => {
  const { pageOf } = await import('../salt-contract/normalise.mjs')
  const noscript = '<noscript><style>.salt-filter{--salt-filter-scriptless:none}</style></noscript>'
  const page = (head, body) => `<html><head><link rel="stylesheet" href="/salt.css">${head}</head><body>${body}</body></html>`
  const filterless = '<main id="main"></main>'
  same(pageOf(page('', filterless)), pageOf(page(noscript, filterless)))
  const filtered = '<main id="main"><div class="salt-filter" role="group"></div></main>'
  differ(pageOf(page(noscript, filtered)), pageOf(page('', filtered)))
})

test('pageOf: the stylesheet link is its rel and its file name only (review of #14, 3)', async () => {
  const { pageOf } = await import('../salt-contract/normalise.mjs')
  const page = (link) => `<html><head>${link}</head><body></body></html>`
  same(pageOf(page('<link rel="stylesheet" href="/salt.css">')),
    pageOf(page(`<link rel='stylesheet' id='salt-css' href='https://example.com/wp-content/themes/salt/salt.css?ver=6.6' media='all' data-precedence="default">`)))
})

test('page: the stylesheet link points at salt.css (review of #14, 4)', () => {
  expectFail(['page'], (io) => io.html(`${PAGE}.html`, 'href="/salt.css"', 'href="/site.css"'), /the page's stylesheet link points at \/site\.css; its file name is salt\.css/)
})

test('chrome: the theme toggle\'s form follows the scheme the case knows (review of #14, 7)', () => {
  // No known scheme: the span server form, never the button.
  expectFail(['site-header'], (io) => io.html('site-header/theme-toggle.html', '<span class="salt-theme-toggle" aria-hidden="true"></span>',
    '<button class="salt-theme-toggle" type="button" aria-pressed="false" aria-label="Colour theme"></button>'), /the theme toggle is drawn as a button, but the case knows no scheme \(state\.themeScheme\), so it is the span server form/)
  // A known dark scheme: pressed, with the moon.
  expectFail(['site-header'], (io) => io.html('site-header/theme-toggle-button.html', 'aria-pressed="true"', 'aria-pressed="false"'), /the theme toggle's aria-pressed is false; the dark scheme gives true/)
  expectFail(['site-header'], (io) => io.html('site-header/theme-toggle-button.html', 'data-icon="moon"', 'data-icon="sun"'), /the theme toggle draws the sun glyph; the dark scheme gives moon/)
})

// A page's section carries its own values, which its block is read against (review of #14, 1, 5, 6).
test('page: a section\'s values are checked against its own fields (review of #14, 1)', () => {
  expectFail(['page'], (io) => io.json(`${PAGE}.json`, (d) => { d.document.sections[0].values.title = 'x' }), /document\.sections\[0\]\.values\.title: the fields contract has no field of that name/)
  expectFail(['page'], (io) => io.json(`${PAGE}.json`, (d) => { d.document.sections[0].values.alignment = 'right' }), /document\.sections\[0\]\.values\.alignment is "right", not one of the field's options/)
  expectFail(['page'], (io) => io.json(`${PAGE}.json`, (d) => { d.document.sections[0].values.heading = 'Who we are' }), /the nested section's heading reads "About us"; its values give "Who we are"/)
})
test('page: a nested hero takes its variant and conditions from its own values (review of #14, 5)', () => {
  expectFail(['page'], (io) => io.html('page/hero-minimal-centre.html', 'data-align="centre"', 'data-align="left"'), /data-align="left" disagrees with the case, which gives "centre"/)
  expectFail(['page'], (io) => io.html('page/hero-split-image.html', ' data-media-side="left"', ''), /<div\.salt-block\.salt-hero> lacks data-media-side, which the markup requires when an image is drawn/)
  expectFail(['page'], (io) => io.json('page/hero-split-image.json', (d) => { d.document.sections[0].values.variant = 'stacked' }), /data-variant="split" is not "stacked"/)
})
test('page: the first section\'s hero image is the page\'s priority image (review of #14, 6)', () => {
  expectFail(['page'], (io) => io.html('page/hero-split-image.html', ' fetchpriority="high"', ' loading="lazy"'), /the priority image must be in hero's image \(section#priority-media\)/)
})

test('page: the first section holds the priority image, so a lazy hero image fails (settling a)', () => {
  expectFail(['page'], (io) => {
    io.json('page/hero-split-image.json', (d) => { d.context.priorityMedia = false })
    io.html('page/hero-split-image.html', ' fetchpriority="high"', ' loading="lazy"')
  }, /context\.priorityMedia is false, but the page's section is its first \(index 0\), which the plan grants the priority image/)
})

test('page: a nested section keeps the section rules for its index and track (settling b)', () => {
  expectFail(['page'], (io) => io.json('page/hero-split-image.json', (d) => { d.document.sections[0].index = 3; d.document.sections[0].track = 'hero-9' }), /document\.sections\[0\]\.index is 3, but a page's one section is its first, index 0/)
  expectFail(['page'], (io) => io.json('page/hero-split-image.json', (d) => { d.document.sections[0].track = 'hero-9' }), /document\.sections\[0\]\.track hero-9 counts 9 hero sections, but only 1 come up to this one/)
  expectFail(['archive'], (io) => io.json('archive/topic.json', (d) => { delete d.document.listing.index }), /document\.listing\.index counts the page's sections from 0, and is required/)
})

test('pageOf: a print, disabled or alternate salt.css link is a difference; media=all is not (settling c)', async () => {
  const { pageOf } = await import('../salt-contract/normalise.mjs')
  const page = (link) => `<html><head>${link}</head><body></body></html>`
  const ours = pageOf(page('<link rel="stylesheet" href="/salt.css">'))
  same(ours, pageOf(page('<link rel="stylesheet" href="/salt.css" media="all">')))
  differ(ours, pageOf(page('<link rel="stylesheet" href="/salt.css" media="print">')))
  differ(ours, pageOf(page('<link rel="stylesheet" href="/salt.css" disabled>')))
  differ(ours, pageOf(page('<link rel="alternate stylesheet" href="/salt.css">')))
})

// A page around faq/one-inverse: its section first (index 0), so its heading is the h1 and its
// accordion's group faq-0.
function faqPage(io, name) {
  const faq = JSON.parse(readFileSync(path.join(pkg, 'fixtures/faq/one-inverse.json'), 'utf8'))
  const page = JSON.parse(readFileSync(path.join(pkg, `fixtures/${PAGE}.json`), 'utf8'))
  page.document.sections = [{ section: 'faq', values: faq.values, headingLevel: 1, track: 'faq-1', index: 0 }]
  page.collections = faq.collections
  io.write('fixtures/page/faq-first.json', JSON.stringify(page, null, 2))
  const shell = readFileSync(path.join(pkg, `fixtures/${PAGE}.html`), 'utf8')
  const section = readFileSync(path.join(pkg, 'fixtures/faq/one-inverse.html'), 'utf8')
    .replace('<h2 id="faq-one__heading">One quick question</h2>', '<h1 id="faq-one__heading">One quick question</h1>').replaceAll('name="faq-1"', `name="${name}"`)
  io.write('fixtures/page/faq-first.html', shell.replace(/<section class="salt-section" id="about-us"[\s\S]*?\n {6}<\/section>/, section.trim().replace(/\n/g, '\n      ')))
}
test('page: a nested faq\'s group name is faq-<its index> (settling d)', () => {
  const dir = copy(['page'], (io) => faqPage(io, 'faq-0'))
  try { assert.doesNotMatch(run(dir).out, /fixtures\/page\/faq-first/, run(dir).out) } finally { rmSync(dir, { recursive: true, force: true }) }
  expectFail(['page'], (io) => faqPage(io, 'faq-1'), /name="faq-1" disagrees with the case, which gives "faq-0"/)
})

test('markup: a button\'s data-style is its row\'s stored style (settling e)', () => {
  // split-image-left stores primary then secondary; media-text rows default to secondary.
  markupFails('data-style="secondary" data-track-control="cta"><span class="salt-button__label">Get in touch', 'data-style="ghost" data-track-control="cta"><span class="salt-button__label">Get in touch',
    /data-style="ghost" disagrees with the case, which gives "secondary"/)
  expectFail(['media-text'], (io) => io.html('media-text/single-one-row-first.html', 'data-style="secondary"', 'data-style="primary"'), /data-style="primary" disagrees with the case, which gives "secondary"/)
  // pricing.json: primary when the plan is featured.
  expectFail(['pricing'], (io) => io.html('pricing/three-plans-featured.html', 'data-style="primary"', 'data-style="secondary"'), /data-style="secondary" disagrees with the case, which gives "primary"/)
})

test('page: the first section\'s heading claims the h1, derived, and a fallback h1 beside it fails (settling f)', () => {
  expectFail(['page'], (io) => io.json(`${PAGE}.json`, (d) => { d.document.sections[0].headingLevel = 2 }), /document\.sections\[0\]\.headingLevel is 2, but the page's first section claims the h1 \(section#single-h1\)/)
  expectFail(['page'], (io) => io.html(`${PAGE}.html`, '<main id="main" tabindex="-1">', '<main id="main" tabindex="-1">\n      <h1 class="salt-sr-only">About us</h1>'), /the page draws the fallback heading, but its section's heading claims the h1 \(section#fallback-heading\)/)
  // With no headingLevel given, the level is derived, and the page still passes.
  const dir = copy(['page'], (io) => io.json(`${PAGE}.json`, (d) => { delete d.document.sections[0].headingLevel }))
  try { assert.doesNotMatch(run(dir).out, /fixtures\/page\//, run(dir).out) } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('page: the nested heading is compared with white space collapsed on both sides (settling g)', () => {
  const dir = copy(['page'], (io) => io.json(`${PAGE}.json`, (d) => { d.document.sections[0].values.heading = 'About\n  us ' }))
  try { assert.doesNotMatch(run(dir).out, /fixtures\/page\/header-section-footer/, run(dir).out) } finally { rmSync(dir, { recursive: true, force: true }) }
  expectFail(['page'], (io) => io.json(`${PAGE}.json`, (d) => { d.document.sections[0].values.heading = 'About\n  them' }), /the nested section's heading reads "About us"; its values give "About them"/)
})

// ── 4. The normaliser ─────────────────────────────────────────────────────────────────────────
test('normaliser: one that drops an attribute fails the mutation check', () => {
  expectFail(HERO, (io) => {
    const src = readFileSync(path.join(pkg, 'normalise.mjs'), 'utf8')
    io.write('normalise.mjs', src.replace("const attrs = node.attrs\n", "const attrs = node.attrs.filter(([n]) => n !== 'data-track')\n"))
  }, /removing data-track on <section\.salt-section> does not change normalise's output/)
})
test('normaliser: one that ignores attribute values fails the mutation check', () => {
  expectFail(HERO, (io) => {
    const src = readFileSync(path.join(pkg, 'normalise.mjs'), 'utf8')
    io.write('normalise.mjs', src.replace("if (name === 'src') return stripOrigin(value.trim())", "if (name === 'src' || name === 'alt') return name === 'alt' ? '' : stripOrigin(value.trim())"))
  }, /changing alt on <img\.salt-hero__image> does not change normalise's output/)
})
test('normaliser: an icon\'s fill and stroke are the only attributes of it left out of the mutation check (SC-024)', () => {
  expectFail(['features'], (io) => {
    const src = readFileSync(path.join(pkg, 'normalise.mjs'), 'utf8')
    io.write('normalise.mjs', src.replace("n !== 'fill' && n !== 'stroke'", "n !== 'fill' && n !== 'stroke' && n !== 'data-size'"))
  }, /removing data-size on <svg\.salt-icon> does not change normalise's output/)
  // The gate still holds each to the two values icon.json allows, and requires both.
  const ICON = 'features/many-items-linked.html'
  expectFail(['features'], (io) => io.html(ICON, 'fill="none" stroke="currentColor"', 'fill="red" stroke="currentColor"'), /<svg\.salt-icon> fill="red" is not one of none, currentColor/)
  expectFail(['features'], (io) => io.html(ICON, 'fill="none" stroke="currentColor"', 'fill="none" stroke="2"'), /<svg\.salt-icon> stroke="2" is not one of currentColor, none/)
  expectFail(['features'], (io) => io.html(ICON, ' fill="none" stroke="currentColor"', ' fill="none"'), /<svg\.salt-icon> lacks stroke, which the markup requires/)
  expectFail(['features'], (io) => io.html(ICON, ' fill="none" stroke="currentColor"', ' fill="none" stroke="currentColor" stroke-width="2"'), /<svg\.salt-icon> carries stroke-width, which the markup does not declare/)
  const dir = copy(['features'], (io) => io.html(ICON, 'fill="none" stroke="currentColor"', 'fill="currentColor" stroke="none"'))
  try { assert.doesNotMatch(run(dir).out, /fixtures\/features\//, run(dir).out) } finally { rmSync(dir, { recursive: true, force: true }) }
})
test('normaliser: one that is not idempotent fails', () => {
  expectFail(HERO, (io) => {
    const src = readFileSync(path.join(pkg, 'normalise.mjs'), 'utf8')
    io.write('normalise.mjs', src.replace('return serialise(root)\n}', "return serialise(root) + 'x'\n}"))
  }, /normalise is not idempotent/)
})

const same = (a, b) => assert.equal(normalise(a), normalise(b))
const differ = (a, b) => assert.notEqual(normalise(a), normalise(b))

test('normalise: attribute order and name case do not count', () => {
  same('<a href="/x" class="salt-button" data-style="primary">Go</a>', '<A DATA-STYLE="primary" CLASS="salt-button" HREF="/x">Go</A>')
})
test('normalise: white space at block boundaries does not count, between inline elements it does', () => {
  same('<div>\n  <p>One</p>\n  <p>Two</p>\n</div>', '<div><p>One</p><p>Two</p></div>')
  same('<p>\n  Read   more\n</p>', '<p>Read more</p>')
  same('<div>\n  <img src="a">\n</div>', '<div><img src="a"></div>')
  differ('<p><a>x</a> <a>y</a></p>', '<p><a>x</a><a>y</a></p>')
  // A template's line break between two inline elements is a space a browser draws.
  differ('<p><span>£49</span>\n  <span>a month</span></p>', '<p><span>£49</span><span>a month</span></p>')
  same('<p><span>£49</span>\n  <span>a month</span></p>', '<p><span>£49</span> <span>a month</span></p>')
  differ('<li><svg class="salt-icon"></svg>\n  Priority support</li>', '<li><svg class="salt-icon"></svg>Priority support</li>')
  differ('<p>Read more</p>', '<p>Readmore</p>')
})
test('normalise: a br ends a line, so the space either side of it does not count, and it is neither a space nor a paragraph (ID-3966)', () => {
  const br = '<p>First line<br>Second line</p>'
  same('<p>First line <br>Second line</p>', br)
  same('<p>First line<br> Second line</p>', br)
  same('<p>First line\n  <br />\n  Second line</p>', br)
  same('<p><strong>First line </strong><br>Second line</p>', '<p><strong>First line</strong><br>Second line</p>')
  // The controls: a space, no space, two paragraphs, two breaks.
  differ('<p>First line Second line</p>', br)
  differ('<p>First lineSecond line</p>', br)
  differ('<p>First line</p><p>Second line</p>', br)
  differ('<p>First line<br><br>Second line</p>', br)
  // A no-break space is not white space, and pre keeps its own.
  differ('<p>First line&nbsp;<br>Second line</p>', br)
  differ('<pre>First line <br>Second line</pre>', '<pre>First line<br>Second line</pre>')
  // Between two inline elements, away from a br, a space still counts.
  differ('<p><em>First</em> <em>line</em><br>Second line</p>', '<p><em>First</em><em>line</em><br>Second line</p>')
})
test('normalise: boolean attribute forms are one form', () => {
  same('<details open="">x</details>', '<details open>x</details>')
  same('<input required="required">', '<input required>')
  same('<div data-divider=""></div>', '<div data-divider></div>')
  differ('<div data-divider></div>', '<div></div>')
  differ('<div data-divider="true"></div>', '<div data-divider></div>')
})
test('normalise: character references are one form', () => {
  same('<p title="it&#39;s">it&#x27;s &amp; that</p>', '<p title="it\'s">it\'s &amp; that</p>')
  differ('<p>it&#39;s</p>', '<p>its</p>')
})
test('normalise: the upload host in src and srcset does not count, the path does', () => {
  same('<img src="https://cms.example/u/a.jpg" srcset="https://cms.example/u/a-640.jpg 640w,https://cms.example/u/a.jpg 1600w">',
    '<img src="/u/a.jpg" srcset="/u/a-640.jpg 640w, /u/a.jpg 1600w">')
  differ('<img src="https://cms.example/u/a.jpg">', '<img src="https://cms.example/u/b.jpg">')
  differ('<img srcset="/u/a.jpg 640w">', '<img srcset="/u/a.jpg 641w">')
  differ('<a href="https://one.example/x">x</a>', '<a href="https://two.example/x">x</a>')
})
test('normalise: class order and spacing do not count, a class does', () => {
  same('<p class="salt-a  salt-b">x</p>', '<p class="salt-b salt-a">x</p>')
  differ('<p class="salt-a">x</p>', '<p class="salt-a salt-b">x</p>')
})
test('normalise: style spacing does not count, a declaration does', () => {
  same('<div style="--salt-section-space: var(--space-section-md);"></div>', '<div style="--salt-section-space:var(--space-section-md)"></div>')
  differ('<div style="object-fit: cover"></div>', '<div style="object-fit: contain"></div>')
})
test('normalise: a framework\'s own attributes on an image are not masked (SC-024)', () => {
  const img = (extra = '', style = 'object-fit: cover') => `<img class="salt-hero__image" src="/u/a.jpg" alt="" style="${style}"${extra}>`
  differ(img(), img(' data-nimg="1"'))
  differ(img(), img(' data-nimg="fill"'))
  differ(img(), img('', 'color: transparent; object-fit: cover'))
  differ('<img src="/u/a.jpg" alt="">', '<img src="/u/a.jpg" alt="" style="color:transparent">')
})
test('normalise: white space between the children of a flex or grid container does not count', () => {
  // The three cases the review of #10's fixes raised: a flex actions row, an inline-flex tab
  // control and a grid process step, each written by a template one element to a line.
  same('<div class="salt-hero__actions">\n  <a class="salt-button" href="/a">A</a>\n  <a class="salt-button" href="/b">B</a>\n</div>',
    '<div class="salt-hero__actions"><a class="salt-button" href="/a">A</a><a class="salt-button" href="/b">B</a></div>')
  same('<div class="salt-tabs__control">\n  <input class="salt-tabs__input" type="radio">\n  <label class="salt-tabs__tab">One</label>\n</div>',
    '<div class="salt-tabs__control"><input class="salt-tabs__input" type="radio"><label class="salt-tabs__tab">One</label></div>')
  same('<li class="salt-process__step">\n  <span class="salt-process__number">1</span>\n  <img src="/a.jpg">\n</li>',
    '<li class="salt-process__step"><span class="salt-process__number">1</span><img src="/a.jpg"></li>')
  // Outside a container the same line break is a space a browser draws.
  differ('<div class="salt-hero__text">\n  <a href="/a">A</a>\n  <a href="/b">B</a>\n</div>', '<div class="salt-hero__text"><a href="/a">A</a><a href="/b">B</a></div>')
  differ('<p>Read <a class="salt-button" href="/x">Go</a> now</p>', '<p>Read<a class="salt-button" href="/x">Go</a>now</p>')
})
test('normalise: the contact form\'s per-request values are masked exactly, nothing else', () => {
  const form = (action, token, question, type = 'email', ret = '/contact/', other = 'x') => `<form class="salt-contact__form" action="${action}"><label class="salt-contact__label" for="c__challenge">${question}</label><input class="salt-contact__input" name="email" type="${type}"><input type="hidden" name="formToken" value="${token}"><input type="hidden" name="challengeToken" value="${token}"><input type="hidden" name="returnTo" value="${ret}"><input type="hidden" name="other" value="${other}"></form>`
  same(form('/api/contact', 'abc', 'What is 3 + 4?'), form('/wp-admin/admin-post.php', 'zzz', 'What is 2 + 9?'))
  // A changed field type, the return path and any other hidden value still differ.
  differ(form('/a', 't', 'q'), form('/a', 't', 'q', 'text'))
  differ(form('/a', 't', 'q'), form('/a', 't', 'q', 'email', '/elsewhere/'))
  differ(form('/a', 't', 'q'), form('/a', 't', 'q', 'email', '/contact/', 'y'))
  // Outside the contact form nothing is masked.
  differ('<form action="/a"></form>', '<form action="/b"></form>')
  differ('<div><input type="hidden" name="formToken" value="a"></div>', '<div><input type="hidden" name="formToken" value="b"></div>')
})
test('normalise: the challenge mask takes only the question\'s text, and only non-empty values', () => {
  const label = (q, marker) => `<form class="salt-contact__form" action="/a"><label class="salt-contact__label" for="c__challenge">${q}<span class="salt-contact__optional">${marker}</span></label></form>`
  same(label('What is 3 + 4?', '(required)'), label('What is 2 + 9?', '(required)'))
  differ(label('What is 3 + 4?', '(required)'), label('What is 3 + 4?', '(needed)'))
  const token = (v) => `<form class="salt-contact__form" action="/a"><input type="hidden" name="formToken" value="${v}"></form>`
  same(token('abc'), token('xyz'))
  differ(token(''), token('xyz'))
  differ('<form class="salt-contact__form" action=""></form>', '<form class="salt-contact__form" action="/a"></form>')
})
test('normalise: comments do not count', () => {
  same('<p>One<!-- -->Two</p>', '<p>OneTwo</p>')
})
test('normalise: icon artwork does not count, the icon and its name do', () => {
  same('<svg class="salt-icon" data-icon="check"><path d="M1 2"/></svg>', '<svg class="salt-icon" data-icon="check"><path d="M9 9z"></path><path d="M0 0"></path></svg>')
  differ('<svg class="salt-icon" data-icon="check"></svg>', '<svg class="salt-icon" data-icon="star"></svg>')
  differ('<svg class="other"><path d="M1 2"/></svg>', '<svg class="other"><path d="M2 2"/></svg>')
})
test('normalise: an icon\'s fill and stroke are artwork, and nothing else on it is (SC-024)', () => {
  const icon = (attrs) => `<svg ${Object.entries({ class: 'salt-icon', 'data-icon': 'linkedin', 'data-size': 'md', viewBox: '0 0 24 24', width: '24', height: '24',
    focusable: 'false', role: 'img', 'aria-label': 'LinkedIn', fill: 'none', stroke: 'currentColor', ...attrs }).filter(([, v]) => v !== null).map(([n, v]) => `${n}="${v}"`).join(' ')}></svg>`
  // A filled mark against the fixture's stroked one, in either direction, and with either left out.
  same(icon({}), icon({ fill: 'currentColor', stroke: 'none' }))
  same(icon({ fill: 'currentColor', stroke: 'none' }), icon({}))
  same(icon({}), icon({ fill: null, stroke: null }))
  // What the contract fixes on the svg still compares.
  for (const [name, value] of Object.entries({ 'data-icon': 'globe', class: 'salt-icon salt-icon--brand', 'data-size': 'sm', role: 'presentation', 'aria-label': 'Linked In',
    viewBox: '0 0 16 16', width: '16', height: '16', focusable: 'true' })) {
    differ(icon({}), icon({ [name]: value }))
    differ(icon({}), icon({ [name]: null }))
  }
  differ(icon({ role: null, 'aria-label': null, 'aria-hidden': 'true' }), icon({ role: null, 'aria-label': null, 'aria-hidden': 'false' }))
  differ(icon({ role: null, 'aria-label': null, 'aria-hidden': 'true' }), icon({ role: null, 'aria-label': null }))
  // So does any attribute the markup does not name: the rest of a stroke belongs inside the artwork.
  for (const extra of ['stroke-width', 'stroke-linecap', 'stroke-linejoin', 'fill-rule', 'style']) differ(icon({}), icon({ [extra]: 'x' }))
  // On an svg that is no icon, fill and stroke compare.
  differ('<svg class="other" fill="none"></svg>', '<svg class="other" fill="currentColor"></svg>')
  differ('<svg class="other" stroke="currentColor"></svg>', '<svg class="other" stroke="none"></svg>')
  differ('<svg fill="none"></svg>', '<svg></svg>')
  differ('<span class="salt-icon" fill="none"></span>', '<span class="salt-icon" fill="currentColor"></span>')
})
test('normalise: ids are compared as written (SC-012)', () => {
  differ('<h2 id="faq__heading">x</h2>', '<h2 id="faq-heading">x</h2>')
})
test('normalise: compare reports both canonical forms', () => {
  const r = compare('<p class="b a">x</p>', '<p class="a b">y</p>')
  assert.equal(r.equal, false)
  assert.equal(r.expected, '<p class="a b">x</p>')
  assert.equal(r.actual, '<p class="a b">y</p>')
})

// ── The adapter protocol ──────────────────────────────────────────────────────────────────────
test('protocol: the reference adapter turns a case input on stdin into its HTML on stdout', () => {
  const input = readFileSync(path.join(pkg, 'fixtures', `${SPLIT}.json`), 'utf8')
  const out = execFileSync(process.execPath, [adapter], { input, encoding: 'utf8' })
  assert.ok(compare(readFileSync(path.join(pkg, 'fixtures', `${SPLIT}.html`), 'utf8'), out).equal)
})
test('protocol: an input no fixture holds exits non-zero with nothing on stdout', () => {
  const input = JSON.stringify({ section: 'hero', values: {} })
  assert.throws(() => execFileSync(process.execPath, [adapter], { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }),
    (e) => e.status !== 0 && e.stdout === '')
})

test('sc-030: the footer draws the consent control exactly when a consent mechanism is wired', () => {
  const CONTROL = '\n      <div class="salt-footer__consent">\n        <button class="salt-button" type="button" data-style="secondary" data-salt-consent-preferences="" aria-disabled="true">Cookie preferences</button>\n        <p class="salt-sr-only" role="status" aria-live="polite"></p>\n      </div>'
  expectFail(['site-footer'], (io) => io.json('site-footer/consent-wired.json', (d) => { delete d.site.consent }), /consent-wired\.html: the footer draws the consent control, but the site has no consent mechanism wired/)
  // A wired mechanism with no category in use draws no control.
  expectFail(['site-footer'], (io) => io.html('site-footer/consent-no-categories.html', 'Hartley Gardens</p>', `Hartley Gardens</p>${CONTROL}`), /consent-no-categories\.html: the footer draws the consent control, but the site has no consent mechanism wired \(site\.consent\) with a category in use/)
  expectFail(['site-footer'], (io) => io.html('site-footer/consent-wired.html', CONTROL, ''), /consent-wired\.html: the site has a consent mechanism wired \(site\.consent\) with a category in use, but the footer draws no consent control/)
})
test('sc-030: the consent panel draws one box per WP Consent API category in use, in the API order', () => {
  // A box per Salt category, as before: embeds is not an API category.
  expectFail(['site-footer'], (io) => io.json('site-footer/consent-panel-open.json', (d) => { d.site.consent.categories[1].id = 'embeds' }), /site\.consent\.categories is one box per WP Consent API category/)
  // Two boxes setting one API category.
  expectFail(['site-footer'], (io) => io.json('site-footer/consent-panel-open.json', (d) => {
    const [stats, mkt] = d.site.consent.categories
    d.site.consent.categories = [stats, { ...mkt, covers: ['embeds'] }, { ...mkt, covers: ['marketing'] }]
  }), /site\.consent\.categories is one box per WP Consent API category/)
  // An API category no Salt category maps to, and statistics-anonymous, which is never drawn.
  for (const id of ['functional', 'preferences', 'statistics-anonymous']) {
    expectFail(['site-footer'], (io) => io.json('site-footer/consent-panel-open.json', (d) => { d.site.consent.categories[0].id = id }), /each one a Salt category maps to \(statistics, marketing; statistics-anonymous is written with statistics and never drawn\)/)
  }
  // maps is WordPress's own category, and goes in the marketing box only.
  expectFail(['site-footer'], (io) => io.json('site-footer/consent-panel-maps.json', (d) => { d.site.consent.categories[0].covers.push('maps'); d.site.consent.categories[1].covers = ['embeds', 'marketing'] }), /site\.consent\.categories is one box per WP Consent API category/)
  // The open panel is checked even when it draws no box at all.
  expectFail(['site-footer'], (io) => io.html('site-footer/consent-panel-open.html', "            <div class=\"salt-consent-panel__category\">\n              <input class=\"salt-consent-panel__checkbox\" type=\"checkbox\" id=\"site-footer__consent-statistics\" name=\"statistics\" aria-describedby=\"site-footer__consent-statistics-description\">\n              <label for=\"site-footer__consent-statistics\">Analytics</label>\n              <div class=\"salt-consent-panel__description\" id=\"site-footer__consent-statistics-description\">Helps us see which pages are read, with no personal details.</div>\n            </div>\n            <div class=\"salt-consent-panel__category\">\n              <input class=\"salt-consent-panel__checkbox\" type=\"checkbox\" id=\"site-footer__consent-marketing\" name=\"marketing\" aria-describedby=\"site-footer__consent-marketing-description\">\n              <label for=\"site-footer__consent-marketing\">Marketing and embedded content</label>\n              <div class=\"salt-consent-panel__description\" id=\"site-footer__consent-marketing-description\">Lets us measure how our adverts perform, and shows videos and maps from other sites.</div>\n            </div>\n", ''), /the consent panel draws the boxes ; the site's WP Consent API categories are statistics, marketing/)
  // Out of the API's order.
  expectFail(['site-footer'], (io) => io.json('site-footer/consent-panel-open.json', (d) => { d.site.consent.categories.reverse() }), /in the API's order/)
  // The panel names a box by its Salt category.
  expectFail(['site-footer'], (io) => io.html('site-footer/consent-panel-open.html', 'name="statistics"', 'name="analytics"'), /the consent panel draws the boxes analytics, marketing; the site's WP Consent API categories are statistics, marketing/)
})
test('labels: a drawn label and a rating are compared with the case, not accepted as any text (SC-029, SC-031)', () => {
  // The stars' fill and the rating's name, in a carousel slide and in an accordion panel.
  expectFail(['carousel'], (io) => io.html('carousel/testimonials-source.html', 'aria-hidden="true" data-fill="80"', 'aria-hidden="true" data-fill="70"'), /Tom Ashby's stars carry data-fill="70"; the rating 4 gives "80"/)
  expectFail(['carousel'], (io) => io.html('carousel/testimonials-source.html', 'aria-label="Rated 4 of 5"', 'aria-label="Rated 4 out of 5"'), /Tom Ashby's rating is named "Rated 4 out of 5"; labels.rating with the rating 4 gives "Rated 4 of 5"/)
  expectFail(['collection-showcase'], (io) => io.html('collection-showcase/accordion-testimonials.html', 'aria-label="Rated 5 of 5"><span class="salt-showcase__stars" aria-hidden="true" data-fill="100"', 'aria-label="Rated 5 of 5"><span class="salt-showcase__stars" aria-hidden="true" data-fill="90"'), /Maya Okafor's stars carry data-fill="90"/)
  // A label drawn as an attribute and one drawn as text.
  expectFail(['listing'], (io) => io.html('listing/cards-with-pagination.html', 'aria-label="Page 3"', 'aria-label="Go to page 3"'), /aria-label="Go to page 3"/)
  expectFail(['post'], (io) => io.html('post/band-media-text.html', '>By Tom Barlow<', '>Written by Tom Barlow<'), /reads "Written by Tom Barlow", which is not labels\.byline/)
})
test('quotes: each quote is the one item its name element names exactly; none is skipped (review N2)', () => {
  // "Maya" beside "Maya Okafor": a substring match would find both in Maya Okafor's quote and skip it.
  const maya = (io) => {
    io.json('carousel/testimonials-source.json', (d) => { d.collections.testimonials[2].title = 'Maya' })
    io.html('carousel/testimonials-source.html', '<h3>Priya Nair</h3>', '<h3>Maya</h3>')
  }
  expectFail(['carousel'], (io) => { maya(io); io.html('carousel/testimonials-source.html', 'aria-hidden="true" data-fill="100"', 'aria-hidden="true" data-fill="90"') }, /Maya Okafor's stars carry data-fill="90"; the rating 5 gives "100"/)
  // A name no item has, and a name two items share.
  expectFail(['carousel'], (io) => io.html('carousel/testimonials-source.html', '<h3>Tom Ashby</h3>', '<h3>Tom</h3>'), /the quote named "Tom" matches 0 items by title; it must match exactly one/)
  expectFail(['carousel'], (io) => io.json('carousel/testimonials-source.json', (d) => { d.collections.testimonials[2].title = 'Tom Ashby' }), /the quote named "Tom Ashby" matches 2 items by title/)
  // In an accordion the summary names the quote.
  expectFail(['collection-showcase'], (io) => io.html('collection-showcase/accordion-testimonials.html', '<summary class="salt-accordion__summary">Maya Okafor</summary>', '<summary class="salt-accordion__summary">Someone</summary>'), /the quote named "Someone" matches 0 items/)
})
test('labels: a placeholder the case gives a value for must draw that value (review N3)', () => {
  expectFail(['listing'], (io) => io.html('listing/cards-with-pagination.html', 'aria-label="Page 3"', 'aria-label="Page 7"'), /aria-label="Page 7"/)
  expectFail(['locations'], (io) => io.html('locations/one-office-open.html', 'Directions to Bristol studio', 'Directions to Elsewhere'), /aria-label="Directions to Elsewhere"/)
  expectFail(['post'], (io) => io.html('post/full.html', '<span>4 min read</span>', '<span>5 min read</span>'), /reads "5 min read", which is not labels\.readTime/)
  expectFail(['search'], (io) => io.html('search/results.html', '14 results for “hedge”', '14 results for “hedges”'), /which is not labels\.results/)
  expectFail(['search'], (io) => io.html('search/no-results.html', 'Nothing matched “xylophone”', 'Nothing matched “piano”'), /which is not labels\.noResults/)
})
test('labels: a slide label draws its own position and the track\'s count (review L-a)', () => {
  expectFail(['carousel'], (io) => io.html('carousel/testimonials-source.html', 'aria-label="Slide 2 of 3"', 'aria-label="Slide 9 of 9"'), /aria-label="Slide 9 of 9"/)
  expectFail(['carousel'], (io) => io.html('carousel/testimonials-source.html', 'aria-label="Slide 2 of 3"', 'aria-label="Slide 1 of 3"'), /aria-label="Slide 1 of 3"/)
})
test('normalise: the space between a price\'s amount and its period is compared, so it reads as one phrase', () => {
  const html = readFileSync(path.join(pkg, 'fixtures', 'pricing', 'three-plans-featured.html'), 'utf8')
  const joined = html.replace('<span class="salt-pricing__amount">£29</span>\n              <span class="salt-pricing__period">', '<span class="salt-pricing__amount">£29</span><span class="salt-pricing__period">')
  assert.notEqual(joined, html)
  assert.equal(compare(html, joined).equal, false)
  // A flex or grid container's white space is not compared: the plan's own parts are a control.
  const plan = html.replace('<h3>Starter</h3>\n            <p class="salt-pricing__price">', '<h3>Starter</h3><p class="salt-pricing__price">')
  assert.notEqual(plan, html)
  assert.equal(compare(html, plan).equal, true)
})

// A mega menu's links are tied to the case's menu (site-header.json, ID-4466): each part is drawn
// exactly when its input is given, and named by the link exactly as the contract writes it.
test('mega menu: a link draws its picture, label and description exactly as its entry gives them', () => {
  const HEADER = ['site-header']
  const CARDS = 'site-header/mega-cards'
  const picture = /<span class="salt-nav__media"><img src="https:\/\/uploads\.example\/garden-design-1200\.jpg"[^>]*><\/span>/
  const first = (io) => io.read(`${CARDS}.html`)
  // The picture taken away where the input gives one.
  expectFail(HEADER, (io) => io.write(`fixtures/${CARDS}.html`, first(io).replace(picture, '<span class="salt-nav__media"></span>')),
    /Services's link 1 \(Garden design\) draws no picture, but the case gives it the media item "garden-design"/)
  // A picture the input does not give.
  expectFail(HEADER, (io) => io.json(`${CARDS}.json`, (d) => { delete d.site.header.menu[1].children[0].image }),
    /Services's link 1 \(Garden design\) draws a picture, but the case gives it none/)
  // The frame itself taken away.
  expectFail(HEADER, (io) => io.write(`fixtures/${CARDS}.html`, first(io).replace(picture, '')),
    /Services's link 1 \(Garden design\) draws 0 picture frames/)
  // The description and its aria-describedby taken away where the input gives one.
  expectFail(HEADER, (io) => {
    io.html(`${CARDS}.html`, ' aria-describedby="site-header__submenu-2-description-1"', '')
    io.html(`${CARDS}.html`, '\n                <span class="salt-nav__description" id="site-header__submenu-2-description-1">A plan for the whole garden, from survey to planting.</span>', '')
  }, /Services's link 1 \(Garden design\) draws 0 description spans; the case gives it a description/)
  // A description the input does not give.
  expectFail(HEADER, (io) => io.json(`${CARDS}.json`, (d) => { delete d.site.header.menu[1].children[0].description }),
    /Services's link 1 \(Garden design\) draws a description or aria-describedby, but the case gives the link no description/)
  // A description that is not the input's.
  expectFail(HEADER, (io) => io.html(`${CARDS}.html`, 'from survey to planting.</span>', 'from survey.</span>'),
    /Services's link 1 \(Garden design\)'s description reads "A plan for the whole garden, from survey\."/)
  // The label and its aria-labelledby taken away.
  expectFail(HEADER, (io) => {
    io.html(`${CARDS}.html`, ' aria-labelledby="site-header__submenu-2-label-1"', '')
    io.html(`${CARDS}.html`, '<span class="salt-nav__label" id="site-header__submenu-2-label-1">Garden design</span>', 'Garden design')
  }, /Services's link 1 \(Garden design\) draws 0 label spans/)
  // aria-describedby naming another link's description.
  expectFail(HEADER, (io) => io.html(`${CARDS}.html`, 'aria-describedby="site-header__submenu-2-description-1"', 'aria-describedby="site-header__submenu-2-description-2"'),
    /aria-describedby site-header__submenu-2-description-2; both are site-header__submenu-2-description-1/)
  // A plain item's link drawing a mega menu's naming.
  expectFail(HEADER, (io) => io.html('site-header/mega-rows.html', '<a class="salt-nav__sublink" href="/about/team/">Our team</a>', '<a class="salt-nav__sublink" href="/about/team/" aria-describedby="site-header__submenu-4-description-1">Our team</a>'),
    /About's link 1 \(Our team\) draws a mega menu's picture, label or description, but its item is not set to open one/)
  // The item's link renamed so it reads no entry, with its first picture frame emptied: the links
  // must still be checked, so the unmatched item itself fails.
  expectFail(HEADER, (io) => io.write(`fixtures/${CARDS}.html`, first(io)
    .replace('href="/services/">Services</a>', 'href="/services/">Our services</a>')
    .replace(picture, '<span class="salt-nav__media"></span>')),
  /mega-cards\.html: the menu item "Our services" draws a mega menu, but no single entry in the case's menu has that label/)
  // The entry set to open a mega menu renamed so no item in the HTML reads it.
  expectFail(HEADER, (io) => io.json(`${CARDS}.json`, (d) => { d.site.header.menu[1].label = 'Our services' }),
    /mega-cards\.html: the case's menu entry "Our services" is set to open a mega menu, but no menu item in the site-navigation menu reads that label/)
  // The bar's copy renamed and stripped of every mega part while the drawer's copy still reads the
  // entry: each copy the fixture draws must draw the entry's mega menu, not just one of them.
  const DRAWER = 'site-header/mega-drawer-open.html'
  expectFail(HEADER, (io) => {
    const html = io.read(DRAWER)
    const cut = html.indexOf('<div class="salt-drawer__panel">')
    const bar = html.slice(0, cut)
      .replace('<li class="salt-nav__item" data-mega="rows">', '<li class="salt-nav__item">')
      .replace('href="/services/">Services</a>', 'href="/services/">Our services</a>')
      .replace(/ aria-(?:labelledby|describedby)="[^"]*"/g, '')
      .replace(/\s*<span class="salt-nav__(?:media|description)"[^>]*>.*?<\/span>/g, '')
      .replace(/<span class="salt-nav__label"[^>]*>(.*?)<\/span>/g, '$1')
    assert.notEqual(bar, html.slice(0, cut))
    io.write(`fixtures/${DRAWER}`, bar + html.slice(cut))
  }, /mega-drawer-open\.html: the case's menu entry "Services" is set to open a mega menu, but no menu item in the site-navigation menu reads that label/)
})
test("sectors ruling: the aside's sector links to its page exactly when the case gives a sectorHref", () => {
  // Off (no sectorHref): a linked sector is refused, as before.
  expectFail(['case-study'], (io) => io.html('case-study/sector-plain-service.html', '>Education<', '><a class="salt-case-study-view__sector-link" href="/sectors/education/">Education</a><'), /sector-plain-service\.html: the aside's sector links to \/sectors\/education\/; with no safe sectorHref it is plain text/)
  // On: plain text, or a guessed address, is refused.
  expectFail(['case-study'], (io) => io.html('case-study/sector-linked.html', '<a class="salt-case-study-view__sector-link" href="/sectors/education/">Education</a>', 'Education'), /sector-linked\.html: the aside's sector is plain text; it links to its page, \/sectors\/education\//)
  expectFail(['case-study'], (io) => io.html('case-study/sector-linked.html', 'href="/sectors/education/"', 'href="/sectors/education"'), /sector-linked\.html: the aside's sector links to \/sectors\/education; it links to its page, \/sectors\/education\//)
  // An unsafe address is never drawn as a link.
  expectFail(['case-study'], (io) => io.json('case-study/sector-linked.json', (d) => { d.document.sectorHref = 'javascript:alert(1)' }), /sector-linked\.html: the aside's sector links to \/sectors\/education\/; with no safe sectorHref it is plain text/)
})
test('sectors ruling: the sector page draws its summary, picture and case studies only when it has them', () => {
  expectFail(['sector'], (io) => io.json('sector/full.json', (d) => { delete d.document.summary }), /sector\/full\.html: summary is drawn, but the markup draws it only when summary is set/)
  expectFail(['sector'], (io) => io.json('sector/full.json', (d) => { delete d.document.featuredImage }), /sector\/full\.html: media is drawn, but the markup draws it only when the featured image resolves/)
  expectFail(['sector'], (io) => io.json('sector/full.json', (d) => { d.document.caseStudies = [] }), /sector\/full\.html: case-studies is drawn, but the markup draws it only when a published case study's sectorRecord is this sector/)
  expectFail(['sector'], (io) => io.json('sector/minimal.json', (d) => { d.document.summary = 'Shops and showrooms.' }), /sector\/minimal\.html: summary is not drawn, but summary is set/)
})
test('ID-4468: the showcase draws its filter, card style, line, count and borrowed image as the case gives them', () => {
  const FILTER = 'collection-showcase/grid-case-studies-filter-caption'
  // With a filter on every case study is drawn, whatever the count.
  expectFail(['collection-showcase'], (io) => {
    const t = io.read(`${FILTER}.html`)
    const start = t.lastIndexOf('        <li data-terms=""')
    io.write(`fixtures/${FILTER}.html`, t.slice(0, start) + t.slice(t.indexOf('        </li>\n', start) + '        </li>\n'.length))
  }, /grid-case-studies-filter-caption\.html: 3 card\(s\) drawn; with the filter on every case study the query selects is drawn, 4 here/)
  // The line is the filter's term, whatever cardLine holds, and each item carries its terms.
  expectFail(['collection-showcase'], (io) => io.html(`${FILTER}.html`, '<p class="salt-showcase__meta">Hospitality</p>', '<p class="salt-showcase__meta">Harbour Hotels</p>'), /card 2's line reads "Harbour Hotels"; the case gives "Hospitality"/)
  expectFail(['collection-showcase'], (io) => io.html(`${FILTER}.html`, '<li data-terms="hospitality">', '<li data-terms="education">'), /card 2's data-terms is "education"; the case gives "hospitality"/)
  // A term no card carries has no button; with fewer than two terms there is no filter at all.
  expectFail(['collection-showcase'], (io) => io.html(`${FILTER}.html`, 'data-term="hospitality">Hospitality<', 'data-term="healthcare">Healthcare<'), /filter button 3 is "Healthcare" \(data-term "healthcare", aria-pressed false\); the case gives "Hospitality" \("hospitality"\)/)
  expectFail(['collection-showcase'], (io) => io.json(`${FILTER}.json`, (d) => { d.collections['case-studies'][1].sector = 'education' }), /grid-case-studies-filter-caption\.html: .*(data-filter|filter button|data-terms)/)
  // The group is drawn visible (review of #44, F2); the card style is written only for caption and outline.
  expectFail(['collection-showcase'], (io) => io.html(`${FILTER}.html`, 'aria-label="Filter projects by sector">', 'aria-label="Filter projects by sector" hidden>'), /<div\.salt-filter>.*hidden/)
  expectFail(['collection-showcase'], (io) => io.json(`${FILTER}.json`, (d) => { d.values.cardStyle = 'standard' }), /data-card-style/)
  // The project count, and the borrowed image: the first unprotected case study's.
  expectFail(['collection-showcase'], (io) => io.html('collection-showcase/grid-sectors-count-caption.html', '>1 project<', '>1 projects<'), /card 3's line reads "1 projects"; the case gives "1 project"/)
  expectFail(['collection-showcase'], (io) => io.json('collection-showcase/grid-services-outline-fallback.json', (d) => { delete d.collections['case-studies'][0].protected }), /card 2 draws https:\/\/uploads\.example\/meadow-800\.jpg; it borrows private-meadow's image/)
  expectFail(['collection-showcase'], (io) => io.json('collection-showcase/grid-services-outline-fallback.json', (d) => { d.values.imageFallback = false }), /card 2|imageFallback|meadow/)
  // The line chosen by cardLine, in the services' stored order.
  expectFail(['collection-showcase'], (io) => io.json('collection-showcase/list-case-studies-line-services.json', (d) => { d.values.cardLine = 'client' }), /card 1's line reads "Meadow sowing"; the case gives "Hill School"/)
})
test('ID-4468: the filter is on only in grid or list with two or more terms carried; otherwise the count applies and nothing is drawn (review of #44, F4)', () => {
  const ONE = 'collection-showcase/grid-case-studies-filter-one-term'
  const KEPT = 'collection-showcase/featured-case-studies-filter-kept'
  // One term carried: not on, so the count applies.
  expectFail(['collection-showcase'], (io) => io.json(`${ONE}.json`, (d) => { d.values.query.count = 1 }), /grid-case-studies-filter-one-term\.html: 2 card\(s\) drawn; the filter is not on, so the count applies: at most 1/)
  // A second term carried turns it on: every case study drawn, and the group with it.
  expectFail(['collection-showcase'], (io) => io.json(`${ONE}.json`, (d) => { d.collections['case-studies'][2].sector = 'hospitality' }), /grid-case-studies-filter-one-term\.html: .*lacks data-filter, which the markup requires when the filter is on/)
  // A value kept under featured is not on, though two services are carried.
  expectFail(['collection-showcase'], (io) => io.json(`${KEPT}.json`, (d) => { d.values.query.count = 1 }), /featured-case-studies-filter-kept\.html: 2 card\(s\) drawn; the filter is not on, so the count applies: at most 1/)
  expectFail(['collection-showcase'], (io) => io.html(`${KEPT}.html`, '<div class="salt-block" data-block="collection-showcase" data-source="case-studies">', '<div class="salt-block" data-block="collection-showcase" data-source="case-studies" data-filter="services">'), /featured-case-studies-filter-kept\.html: .*data-filter/)
})
test('ID-4468: the project count leaves out a protected case study, and the fallback passes over one with no image (review of #44, F5)', () => {
  const COUNT = 'collection-showcase/grid-sectors-count-caption'
  const FALLBACK = 'collection-showcase/grid-services-outline-fallback'
  expectFail(['collection-showcase'], (io) => io.json(`${COUNT}.json`, (d) => { delete d.collections['case-studies'].find((cs) => cs.id === 'private-school-garden').protected }), /grid-sectors-count-caption\.html: card 1's line reads "2 projects"; the case gives "3 projects"/)
  // The first published, unprotected case study has no image, so the next one lends its own.
  expectFail(['collection-showcase'], (io) => io.json(`${FALLBACK}.json`, (d) => { d.collections['case-studies'].find((cs) => cs.id === 'sown-verge').image = 'gated' }), /grid-services-outline-fallback\.html: card 2 draws https:\/\/uploads\.example\/meadow-800\.jpg; it borrows sown-verge's image/)
})
test("ID-4468: a page drawing the filter hides it without script from its head; any other page may carry the style too (review of #44, F2, N2)", () => {
  const noscript = '    <noscript>\n      <style>.salt-filter{--salt-filter-scriptless:none}</style>\n    </noscript>\n'
  expectFail(['page'], (io) => io.html('page/filter-showcase.html', noscript, ''), /filter-showcase\.html: the page draws a showcase's filter, so its head carries the filter's noscript style/)
  // Salt for WordPress cannot always know before wp_head that a showcase will draw a filter (one
  // inside a synced pattern, template part or widget area), and the style hides nothing elsewhere.
  expectNoComplaint(['page'], (io) => io.html('page/header-section-footer.html', '  </head>\n', `${noscript}  </head>\n`), /header-section-footer\.html/)
})
test("ID-4468: the outline card's edge falls back to the tone's ink inside a band, and to the boundary only outside every band (review of #44, N3)", () => {
  // sections.css routes --salt-section-link-hover to var(--color-link-hover, var(--color-ink)) on
  // every tone, so the boundary in blocks.css's fallback is reached only outside every band.
  const sections = readFileSync(path.join(pkg, 'styles/sections.css'), 'utf8')
  assert.match(sections, /--salt-section-link-hover: var\(--color-link-hover, var\(--color-ink\)\);/)
  const tokens = JSON.parse(readFileSync(path.join(pkg, 'contract/token-layer.json'), 'utf8'))
  const meaning = JSON.stringify(tokens).match(/"name":"--color-link-hover","meaning":"([^"]*)"/)[1]
  assert.match(meaning, /inside every band the edge takes the tone's ink/)
  assert.doesNotMatch(meaning, /falling back to the band's boundary/)
  const blocks = readFileSync(path.join(pkg, 'styles/blocks.css'), 'utf8')
  assert.doesNotMatch(blocks, /falling back to the band's control line where no `link\.hover` is emitted/)
  assert.match(blocks, /only outside every band does it fall back to the page's control/)
  const fields = JSON.parse(readFileSync(path.join(pkg, 'contract/fields/collection-showcase.json'), 'utf8'))
  const outline = fields.fields.find((f) => f.name === 'cardStyle').options.find((o) => o.value === 'outline')
  assert.doesNotMatch(outline.label, /turns brand/)
})
test("ID-4468: the script's All undoes each thing a term's choice does, by name (review of #44, F6)", () => {
  const markup = JSON.parse(readFileSync(path.join(pkg, 'contract/markup/collection-showcase.json'), 'utf8'))
  const all = markup.script.withScript.slice(markup.script.withScript.indexOf('Choosing All'))
  for (const step of [/aria-pressed true on All and false on every other button/, /shows every item/, /removes data-filtered/, /removes \?show= from the address/, /restored count into the status/]) assert.match(all, step)
})
test("ID-4468: imageFallback is owed on the showcase's own cards, never by changing the item's thumbnail (review of #44, F3)", () => {
  const fields = JSON.parse(readFileSync(path.join(pkg, 'contract/fields/collection-showcase.json'), 'utf8'))
  const field = fields.fields.find((f) => f.name === 'imageFallback')
  for (const [platform, { owes }] of Object.entries(field.platforms)) {
    assert.match(owes, /only when the showcase's own cards are built/, `${platform}'s owes`)
    assert.match(owes, /never by changing the item's/, `${platform}'s owes`)
    // A thumbnail filter is site-wide: owing one would change the item's own view and share image.
    assert.doesNotMatch(owes.replace(/no post_thumbnail_id or get_post_metadata filter/, ''), /post_thumbnail_id/, `${platform}'s owes`)
  }
})
test('ID-4468: related case studies follow the article only while the site has them on, naming a shared sector once', () => {
  expectFail(['case-study'], (io) => io.json('case-study/related-mixed.json', (d) => { d.site.caseStudy.related = false }), /related-mixed\.json: document\.related is given, but the site has related case studies off/)
  expectFail(['case-study'], (io) => io.json('case-study/related-mixed.json', (d) => { d.site.caseStudy.related = 'yes' }), /site\.caseStudy is .*related true or false/)
  expectFail(['case-study'], (io) => io.html('case-study/related-shared-sector.html', '>More Education projects<', '>Related projects<'), /related-shared-sector\.html: the related heading reads "Related projects"; the case gives "More Education projects"/)
  expectFail(['case-study'], (io) => io.json('case-study/related-mixed.json', (d) => { d.document.related[1].sector = 'Education' }), /related-mixed\.html: the related heading reads "Related projects"; the case gives "More Education projects"/)
})
test("images: a sector page's picture takes the story slot, since views.css caps the view's column at --container-2xl (review of #42, 1)", async () => {
  const { slotOf, sizesOf } = await import('./salt_image_slots.mjs')
  const table = JSON.parse(readFileSync(path.join(pkg, 'contract/image-sizes.json'), 'utf8'))
  const media = { name: 'div', attrs: [['class', 'salt-sector__media']], children: [] }
  const placed = slotOf({ attrs: [], children: [] }, [media], 'sector', () => undefined)
  assert.deepEqual(placed, { slot: 'story', band: false })
  assert.equal(sizesOf(table, placed), '(min-width: 44rem) 42rem, calc(100vw - 2rem)')
  // The content slot's 60rem over-declares by half again, and the fixture is held to the slot.
  expectFail(['sector'], (io) => io.html('sector/full.html', 'sizes="(min-width: 44rem) 42rem, calc(100vw - 2rem)"', 'sizes="(min-width: 64rem) 60rem, 100vw"'), /sector\/full\.html: .* sizes="\(min-width: 64rem\) 60rem, 100vw"; its slot \(story\) gives/)
})
test("images: a case study's related card takes the related-card slot, since views.css caps the list after the article at --container-5xl (review of #44, F1)", async () => {
  const { slotOf, sizesOf } = await import('./salt_image_slots.mjs')
  const table = JSON.parse(readFileSync(path.join(pkg, 'contract/image-sizes.json'), 'utf8'))
  const list = { name: 'ul', attrs: [['class', 'salt-grid salt-showcase salt-related__list']], children: [] }
  const media = { name: 'div', attrs: [['class', 'salt-showcase__media']], children: [] }
  const related = { name: 'section', attrs: [['class', 'salt-related']], children: [] }
  const main = { name: 'main', attrs: [], children: [] }
  const placed = slotOf({ attrs: [], children: [] }, [media, list, related, main], 'case-study', () => undefined)
  assert.deepEqual(placed, { slot: 'related-card', band: false })
  const placement = table.placements.find((p) => p.markup === 'case-study' && p.image === '.salt-related__list .salt-showcase__media img')
  assert.equal(placement.slot, 'related-card')
  assert.equal(placement.band, false)
  // The full band's third over-declares past 64rem; the fixture is held to the capped slot.
  expectFail(['case-study'], (io) => io.html('case-study/related-shared-sector.html', `sizes="${sizesOf(table, placed)}"`, `sizes="${table.slots.card.bands.full['3']}"`), /related-shared-sector\.html: .* its slot \(related-card\) gives/)
})
test("images: a sector page's case study card takes the related-card slot, sized for the list's --container-5xl cap (review of #42, 2)", async () => {
  const { slotOf, sizesOf } = await import('./salt_image_slots.mjs')
  const table = JSON.parse(readFileSync(path.join(pkg, 'contract/image-sizes.json'), 'utf8'))
  const list = { name: 'ul', attrs: [['class', 'salt-grid salt-showcase salt-related__list']], children: [] }
  const media = { name: 'div', attrs: [['class', 'salt-showcase__media']], children: [] }
  const related = { name: 'section', attrs: [['class', 'salt-related']], children: [] }
  const article = { name: 'article', attrs: [['class', 'salt-sector']], children: [] }
  const placed = slotOf({ attrs: [], children: [] }, [media, list, related, article], 'sector', () => undefined)
  assert.deepEqual(placed, { slot: 'related-card', band: false })
  // At most a third of 64rem less two 1.5rem gaps, never the full band's third of the viewport.
  assert.equal(sizesOf(table, placed), '(min-width: 66rem) 20.3333rem, (min-width: 48.01rem) calc((100vw - 5rem) / 3), (min-width: 40.01rem) calc((100vw - 3.5rem) / 2), calc(100vw - 2rem)')
  expectFail(['sector'], (io) => io.html('sector/full.html', 'sizes="(min-width: 66rem) 20.3333rem, (min-width: 48.01rem) calc((100vw - 5rem) / 3), (min-width: 40.01rem) calc((100vw - 3.5rem) / 2), calc(100vw - 2rem)"', `sizes="${table.slots.card.bands.full['3']}"`), /sector\/full\.html: .* its slot \(related-card\) gives/)
})
