# salt-contract — the Salt contract

**What Salt for Next.js and Salt for WordPress both conform to. Neither is the reference.**

Salt is Lightly Salted's platform for client websites, built twice: on Next.js with Payload, and
as a WordPress parent theme. This package is the one thing both implementations pin. It holds:

- the section and component **vocabulary** (`contract/sections.json`): every section's id, its
  variants, and the names each implementation used before;
- platform-neutral **field definitions** (`schema/field-definition.schema.json`,
  `contract/fields/<section>.json`), from which each implementation generates its editor fields
  (Payload blocks, ACF field groups);
- the **collection fields** (`contract/collections/<source>.json`, with the shared shapes
  `_person`, `_address` and `_topic`): what an editor stores for a service, a case study, a
  testimonial, a post, a team member, an FAQ and a location, in the same form, with which stored
  field fills each part of the record's card (its `display`, for the owner's approval), and the
  socials host table (`contract/socials.json`);
- the **markup contract** (`contract/markup/<section>.json`): element order, the `salt-*` class
  vocabulary, data attributes and heading rules;
- the one shared set of **stylesheets** (`styles/`), reaching colour only through custom
  properties;
- **fixtures** (`fixtures/<section>/<case>`): sample content for every section, variant and state,
  with the default HTML both platforms must render for it, and the **normaliser**
  (`normalise.mjs`) both run their output through before comparing;
- the **extension points** a client site may use (the customisation ladder, below): the design
  dials (`contract/dials.json`), the props each section's view receives
  (`contract/view-props/<section>.json`), and the declaration a site writes when it takes a section
  over (`schema/replaced-logic.schema.json`);
- the **Organisation type** choices (`contract/organisation-types.json`, export
  `./organisation-types`): the type a site's brand tells search engines it is, each with its value,
  label and the parent to group it under. A choice is either a schema.org type (Organization,
  LocalBusiness or any of its subtypes, generated from a cited schema.org release) or a named Salt
  addition for a business schema.org has no type for, such as an architectural practice, which gives
  its nearest schema.org type and, optionally, an `additionalType` URL for the precise concept.

It sits on top of `@lightlysaltedhq/design-foundations` (the colour, type and scale rules every
Lightly Salted product follows) and holds no brand values of its own.

## What must match

Decided by the owner on 08/10/2026 (`SC-003` in the decision log): **visitor output** (HTML,
classes, data attributes, stylesheets, accessibility behaviour) and **editor fields** (names,
types, choices, limits, descriptions). Admin screens, logins, form delivery and routing stay
native to each CMS. Public team profiles are a routing exception on both platforms:
`/team/{slug}/` is the one public URL. The slug is a stable public identifier independent
of the login and does not change when the display name changes. Team cards, bylines and
author boxes link directly there. The page has a self-referencing canonical; only its
canonical URL goes in the sitemap. Existing public author URLs for the same profile return
a permanent (301) redirect directly to it. Do not create aliases where none existed.
Only a user marked as a team member has a public profile; an unticked author retains
their credit as plain text. Each platform tests its HTTP redirects, canonical and sitemap.

## The customisation ladder

A client site customises Salt by climbing this ladder, and stops at the lowest tier that does the
job. The lower the tier, the more of each Salt release still reaches the site. Both platforms
offer every tier under the same names, with the same data and the same choices; only the mechanism
underneath is native (a React component on one, a PHP template on the other). There is no separate
system of slots and hooks: swapping a view does that job, and every hook not built is one less
thing to hold identical. This section is normative, from the owner's decisions of 06/10/2026 on
the Salt page.

1. **Brand settings.** The site's colours, fonts, type scale and logos, set in the admin. *On
   update, everything still reaches the site.*
2. **Design dials and tokens.** Site-wide choices from a scale (corners, shadows, button style
   and density), set in the admin by the admin role only (`contract/dials.json`): Salt for
   WordPress's Site Settings, or Salt for Next.js's brand global in Payload. A child theme or a
   client site does not set a dial in a config file, and `salt-overrides.json` never holds one.
   Any token in `contract/token-layer.json` may also be overridden in the site's code, for what
   the dials do not cover. A site's own CSS reaches values through tokens, never hard-coded ones, so
   dark mode, the contrast checks and the dials keep working on it. *On update, everything still
   reaches the site.*
3. **Variants.** A section's layout or style option, chosen by an editor (the `variants` in
   `contract/sections.json`). *On update, everything still reaches the site.*
4. **Swap a section's view.** The normal case. The site replaces how one section looks and keeps
   its logic, which hands the new view exactly the props in `contract/view-props/<section>.json`.
   The swap is declared (`tier: "view"`) in the site's `salt-overrides.json`
   (`schema/replaced-logic.schema.json`); on WordPress, the child theme's `OVERRIDES.md` points at it
   rather than repeating it. A view that draws an image at another width declares that slot's
   sizes there too, under `imageSizes` (SC-016); otherwise its images keep the slot's default from
   `contract/image-sizes.json`. *On update, all of the section's logic, the section wrapper and the
   shared components still reach the site; core's default view of that section does not. A
   release that changes the section's view props, or the plan and shared types in
   `contract/view-props/_shared.json`, is flagged.*
5. **Replace a section's logic.** Rare. The site takes the section over entirely and declares it
   (`tier: "logic"`). *On update, nothing reaches that section; it is flagged on every update.*
6. **A client-only section.** A section only this site has, listed under `clientSections` so a
   later contract section of the same id is caught. *Not affected by updates.*

Which sections and collections a site offers is not one of these tiers. The site's code sets it,
through the `sections` and `sources` options it passes to the emitters (`emit/payload.mjs`,
`emit/acf.mjs`; "Fitting the site's sources", below). A section that needs a source the site does
not install is left out, of the pages and of a post's body, whose sections
`contract/collections/posts.json` fixes. Clients and sectors are off by default. On both platforms
each site's administrator can turn them on independently (SC-035). Sector pages and project links
have their own switches. *On update, a site that omits `sections` gets every new section its
sources support. An explicit list allows only its entries. An empty list allows none.*

A custom view is written for one platform and will not run on the other; it is that client's own
code. What the contract holds identical is the name of each extension point, the data a view
receives and the choices on offer.

## Status

Both implementations passed conformance against candidate 1 of 4.1.0 on 27/12/2026 in isolated
builds. Salt for Next.js passed all 148 fixtures and Salt for WordPress passed all 153 on PHP 8.2
and 8.5. These runs verify compatibility, not adoption. See `CHANGELOG.md` for the changes to the
header's menus.

Both implementations passed conformance against candidate 1 of 4.0.0 on 26/12/2026 in isolated
builds with the candidate stylesheet. Salt for Next.js 0.20.0 passed all 148 fixtures and Salt
for WordPress 6.5.0 passed all 153 on PHP 8.2 and 8.5. These runs verify compatibility, not
adoption. See `CHANGELOG.md` for the layout changes and Organisation type choices.

Version 3.3.0 adds reciprocal project fields. Set `sources.sectors.projects` or
`sources.services.projects` to true alongside the case studies source. Enable
`sources.sectors.pages` independently for the index and section editor. ACF emits
bidirectional targets. Payload adapters use `custom.salt.inverse` to reconcile
both sides. Filter buttons and card lines follow the sector collection order.
One project can match several buttons and counts once in each sector.

For 3.2.0 the implementation reports are committed under `parity/reports`. Both implementations ran `salt-conformance` against its final
candidate, rc.2, and conform in full: Salt for WordPress in every shipped section (pricing is not
shipped) and every chrome, view and page file, and Salt for Next.js in all 145 cases (SC-020;
`RELEASE-POLICY.md` sections 5 and 6). See `CHANGELOG.md` for what 3.2.0 adds and what each Salt
owes.

Salt for WordPress passed the full `salt-conformance` run against candidate 10 for `1.0.0`
(SC-017, SC-018, SC-020, SC-022; `RELEASE-POLICY.md` section 5). See `CHANGELOG.md` for
the Salt for Next.js lag. The final candidate follows
candidate 1, whose first run raised eight questions about the contract itself, candidate 2,
whose run raised three more, candidate 3, against which bringing Salt for Next.js's core
markup to the contract raised seven, candidate 4, after which the owner ruled on the
priority image and on team's categories, candidate 5, after which the owner ruled on the
drawer's close button and on a team card's links, candidate 6, after which the owner ruled
on the collections' field names, a post's sections and rich text's heading levels (18/11/2026),
candidate 7, after which the founder ruled on how a limit is held, on targets and on the
service example (18/11/2026, ID-3968, ID-3969, ID-3970), and candidate 8, after which the
founder ruled out inline styles and ruled on the footer's consent control and panel and on label
placeholders, and the attribute design and the case study's sidebar parts were proposed for his
approval at contract review (23/11/2026, SC-029 to SC-032), and the founder replaced the case
study's image aside with a hero image and an image in the flow (23/11/2026, SC-034), added
clients and sectors (SC-035) and laid the case study out as a story and an aside of the project's
facts (SC-036), and candidate 9, against which Salt for WordPress conformed in full and after
which the contract defined a line break inside a paragraph, as the founder ruled it must before
1.0.0 (18/11/2026, ID-3966);
those rulings (SC-023 to SC-036, and the rulings of 18/11/2026)
changed contract files, which each time makes a new candidate and needs a new run. `1.0.0` is the first release, staged
from CI by npm trusted publishing when the owner pushes the `salt-contract-v1.0.0` tag, and
approved by the owner. See `RELEASE-POLICY.md` for what each part
of a version means.

## Checks

From the repository root, `npm run salt-contract` runs this package's gate: one version across
every contract file, every contract file valid against its schema, no colour values anywhere, and
a tarball that ships only what it declares. `npm run salt-stylesheets` runs the shared stylesheets'
gate. `node scripts/check_salt_extensions.mjs` runs the extension points' gate: every token a
dial moves is in the token layer, every section has its view props and each prop drawn from a field
names a real one, and the replaced-logic examples hold. `npm run salt-organisation-types` checks the
Organisation type choices against the schema.org release they cite, downloading it (pass a local
copy's path to skip the download, and `--write` to regenerate). `npm run verify` runs every gate in
the repository.

## Generating Payload blocks

`emit/payload.mjs` (`@lightlysaltedhq/salt-contract/emit/payload`) turns each section's field
definitions into the Payload `Block` config Salt for Next.js composes into its pages collection. It
is a pure data transform: it imports nothing from Payload and reads only this package's files.

```js
import { toPayloadBlocks, checkPayloadSnapshot, payloadSnapshot } from '@lightlysaltedhq/salt-contract/emit/payload'

const blocks = toPayloadBlocks({
  mediaSlug: 'media',                 // the upload collection behind every image ('media')
  linkTo: ['pages'],                  // what an internal link may point at (['pages'])
  headings: ['h3', 'h4'],             // narrows rich text's headings; cannot add one the contract refuses
  icons: iconOptions(icons.content),  // [{ value, label }]; required by features, stats and process
  sources: { services: {}, posts: {} }, // the sources the site has, with any renamed slugs
  richTextEditor: (allowed) => lexicalEditor({ features: featuresFor(allowed) }),
  sections: ['hero', 'rich-text'],    // which sections, in order (every one the sources can carry)
})
```

**Collections.** `toPayloadCollections(options)` gives each installed source's collection fields
(`contract/collections`), `[{ slug, custom: { salt: { collection } }, fields }]`, for the consumer
to spread into its own collection config beside what stays native (the slug field, access,
versions, admin). It takes the same options, plus `collections`, the source ids to emit. A post's
`layout` holds the blocks of the sections a post may use. `payloadCollectionsSnapshot` and
`checkPayloadCollectionsSnapshot` are its snapshot and drift check, compared as the blocks are.

Conditions are functions, so the blocks are not JSON. Each field also records what it was
generated from under `custom.salt` (its condition clauses, rich text's allowed list, a text
format, a list's row label), and `payloadSnapshot(options)` serialises the blocks with the
functions and the editor left out. The same options always give the same bytes.

**The drift check.** A consumer commits that snapshot and checks it on every run:

```js
const { ok, problems } = checkPayloadSnapshot(readFileSync('blocks.snapshot.json', 'utf8'), options)
// problems: ['blocks[hero].fields[heading] is in the snapshot and no longer generated', …]
```

`ok` is true only when the regenerated snapshot is byte-identical; `problems` names each
difference by path. So a contract release that renames, retypes or re-limits a field fails the
consumer's check before anything type-checks, and the fix is to regenerate the snapshot, read its
diff and migrate. Options that JSON can carry also work from the command line:
`node emit/payload.mjs --check <snapshot> [--options <options.json>]` exits 1 on drift, and
`--write <snapshot>` regenerates it. CRLF line endings are read as LF.

**What a consumer may add.** A consumer decorates the generated fields for its own admin, and its
snapshot is of the blocks it hands Payload, so those additions are in it. The check leaves out
exactly the keys `PLATFORM_ADDITIONS` in `emit/payload.mjs` lists, and nothing else (SC-023):

| Key of a field | What it is |
| --- | --- |
| `admin.components` | Payload's admin components for the field: a list's row label, a notice beside an input. |
| `admin.initCollapsed` | Whether a list or group starts collapsed in the admin. |
| `admin.layout` | A radio's layout. |
| `hooks` | The field's hooks. |

Each is left out whole, at any depth of a block's fields, and only on a field: a block's own keys,
an option and `custom.salt` compare in full. Any other added key fails, and so does a change to a
key the contract generates, whatever sits beside it: `admin.description` still compares on a field
that also carries `admin.components`. An `admin` that holds nothing, before or after these keys
are taken out, compares as an absent one on both sides. What is left is compared byte for byte. A
validator is a function, so it never reaches a snapshot.

**Conditions are not compared in 1.0.0** (SC-023). `admin.condition` is a function and drops out
of both the committed and the regenerated snapshot.

- *Seen:* the record. Each conditioned field carries its clauses under `custom.salt.condition`,
  and that is a generated value like any other: a snapshot that drops, adds or changes it fails.
- *Not seen:* the function. Whether a field has an `admin.condition` at all, and what it does,
  are invisible. A consumer that drops a generated condition, adds one to a field the contract
  always shows, or shows a field at other times than the clauses say, passes in each case, and
  the result is the same with or without one of the keys above on that field. (A field whose only
  admin content is a condition serialises as `"admin": {}`, which is why an empty `admin` and an
  absent one are read alike.)

A comparison of conditions may arrive in a later minor version.

**Fitting the site's sources.** `planSections` in `emit/_contract.mjs` decides, for every emitter,
which sections a site gets. A section that needs a source the site does not install is left out,
or refused with the missing source and field named when `sections` lists it (`null` counts as not
listing). It needs one through a fixed collection-query source or a relationship's source, in its
own fields or its shared settings, or through a source select with no option the site can satisfy;
a source select and its query sit only at the section's top level. Where a source select still has
an option to offer, as the carousel's inline cards do, the section stays.
The select offers only what the site can satisfy, with no default when its default is no longer
offered. The query, any field reached only by a missing source, and any field whose condition
cannot hold once such a field is gone are left out; a kept field loses any clause on a field left
out.

**Categories.** A collection-query offers its by-category mode and categories picker only for
sources that `sections.json` says have a category taxonomy (SC-010; `categorySources` in
`emit/_contract.mjs`). With a source select, the picker shows, and by-category is offered and
accepted on save (`modeAllowed`), only while the select holds such a source. On Payload each
source's `taxonomy` in `options.sources` names the collection holding its categories, and on ACF
the WordPress taxonomy; either way a source the contract gives categories with no taxonomy named
is refused. On ACF the picker's `conditional_logic` names the layout's source select, one OR group
per source with categories; ACF cannot hide one mode choice per source, so the mode field records
the rule in `salt.modeRequires` for the site's save check.

**Radios.** The contract says which selects are radios (SC-023): a select marked
`"control": "radio"` in its field definition is a Payload `radio` and an ACF `radio`, offering and
storing what a select would, and the snapshot checks compare the type. One field is marked today,
the `type` of every link (internal or external), which is part of the link's fixed shape in
`emit/_contract.mjs`. It is the only one: every other select, a collection-query's `mode` among
them, is a drop-down, and a radio needs a default or to be required, since it cannot be cleared.
A radio's layout stays the platform's: on Payload it is `admin.layout`, one of the keys a consumer
may add. Where an implementation draws another widget today (Salt for Next.js a radio for a
query's mode; Salt for WordPress a button group for a query's mode and for the gallery's and the
showcase's columns), the field's `owes` says so and the round trips list the difference.

**Enum names.** Every select carries the name of its Postgres enum type (`enumName`), and the
snapshot check compares it. There is one type per vocabulary (SC-023, after Salt for Next.js's
BD-035): selects that offer the same values in the same order share a type, named in
`VOCABULARIES` in `emit/payload.mjs` (`enum_grid_columns`, `enum_button_style`, `enum_alignment`,
`enum_media_side`), so the name does not change with the sections a site emits. The shared
settings, a link's parts and a collection-query's parts are one type each, named by their scope
(`enum_section_tone`, `enum_link_type`, `enum_query_mode`), and any other select is named by its
section and path. The site's icons are the exception: the options are the site's, so each icon
select keeps its own type. Where Salt for Next.js 0.11.0 gave a select's type another name, the
field records it as `platforms.nextjs.formerlyEnum` (keyed by part for a collection-query; 12
records carrying 17 former names), so a
migration generated from the contract renames or folds every such type. A select that 0.11.0 left
to Payload's derived name has no fixed former name to record; the site's own schema gives it.

**Limits and targets.** The emitter gives each limit as Payload's own setting (`min`, `max`,
`minRows`, `maxRows`; `maxLength` were one given), and a `target` (ID-3969) under
`custom.salt.target`, which is no Payload setting, so nothing refuses it. Under the limits rule
(ID-3968, `RELEASE-POLICY.md` section 2) Salt for Next.js owes: a draft always saves, by whatever
means (Payload skips validation on a draft only with `versions.drafts` on); every count it shows
counts Unicode code points with a CRLF as one (Payload's own `maxLength` counts UTF-16 units); a
count beside every target, which for a title (`[60, 120]`) notes a title past about 60 and more
strongly one past 120, neither blocking; a write from outside the editor that breaks a limit is
refused with a message, as Payload's own settings do, and one over a target saves.

Faults in the contract's own shape are refused whatever the site installs: a malformed condition;
a `sourceField` naming no sibling select, or one offering no source; and a collection-query that
reads its source from a select anywhere but the section's top level (in a list, a group or the
settings), where its pickers could not find the select. Conditions read a stored `null` as no
value; only a sibling never set takes its default.

`reports/round-trip-payload.md`, which is not shipped, compares the output with the blocks
salt-nextjs ships today. A difference is expected only when `reports/round-trip-payload.expected.json`
lists it, with the note that accounts for it.

## Generating ACF field groups

`emit/acf.mjs` (`@lightlysaltedhq/salt-contract/emit/acf`) turns each section's field definitions
into the Flexible Content layout Salt for WordPress registers in its page sections field group
(`group_salt_sections`), and each collection source's fields (`contract/collections`) into a group
of its own, `group_salt_collection_<source>`, located on the source's post type (`SOURCE_DEFAULTS`,
or `sources`), except for team: its fields belong on existing users. A collection field WordPress stores in its own place (the title, body, excerpt,
featured image, categories or date: `platforms.wordpress.native`) is not generated; the group names
it under `salt.native`, and a target it carries under `salt.targets`.

**Limits on WordPress.** Every text length and list size is a target (the founder's ruling of
19/11/2026), recorded under the field's `salt.target`, or the group's `salt.targets` for the title
and summary WordPress stores in its own place. A target is no ACF setting, so its input draws no
length attribute and nothing checks it. The remaining limits are numbers and caps held by ACF's
own settings (`min`, `max`): ACF checks them with a message when a post is published or a
published post is updated, not on a draft save, and its editor will not add a row past a list's
`max`, with a message, which the rule allows. Under the limits rule (ID-3968, `RELEASE-POLICY.md`
section 2) Salt for WordPress owes: a count beside every target, as Salt for Next.js does; a draft
always saving, an options page and a term screen included; a write from outside the editor (the
REST API, an import) that breaks a limit refused with a message, and one over a target saved,
however WordPress gets there (lifting its REST schema's own refusal is WordPress's detail); and the
checks that are not limits (formats, times, one featured plan, half steps) made on publish. A
known gap, accepted by the founder on 19/11/2026: with JavaScript off, a failed update drops
every ACF field silently while WordPress says the post was updated. A post's `layout` is a Flexible Content field of the sections a post may
use. Each layout carries a Settings tab before its `settings` group, which stores nothing and
puts the shared settings on a tab of their own. Like the Payload emitter it is a pure data
transform, reading only this package's files.

```js
import { toAcfFieldGroups, checkAcfSnapshot, acfSnapshot } from '@lightlysaltedhq/salt-contract/emit/acf'

const groups = toAcfFieldGroups({
  linkTo: ['page'],                   // post types an internal link may point at (['page'])
  headings: ['h3', 'h4'],             // narrows rich text's headings; cannot add one the contract refuses
  icons: iconOptions(),               // [{ value, label }]; required by features, stats and process
  sources: { services: {}, posts: {} }, // the sources the site has, with any renamed post types or taxonomies
  postTypes: ['page'],                // where the sections group shows (['page'])
  sections: ['hero', 'rich-text'],    // which sections, in order (every section in sections.json)
  collections: ['services', 'posts'], // which collection groups (every installed source); [] for none
})
```

ACF's conditions are data, so the output is plain JSON in the shape ACF JSON uses, which is also
the array `acf_add_local_field_group()` takes: the site commits `acfSnapshot(options)` and
registers each group from it with `json_decode( $json, true )`. Names are the contract's (a
layout is named by its section id, a field by its canonical name); keys follow salt-wordpress's
DATA02 convention, derived from the contract path, so `rows.mediaSide` on media-text is
`field_salt_media_text_rows_media_side` whatever order the fields are in. Conditions become
`conditional_logic`, with `filled: true` as ACF's "has any value" and `filled: false` as "has no
value". Each field records what it was generated from under `salt` (rich text's allowed list, a
text format, a list's row label, a link's or query's shape), for the site's renderer and
sanitiser.

**The drift check.** As with Payload, the site commits the snapshot and checks it on every run:

```js
const { ok, problems } = checkAcfSnapshot(readFileSync('acf/sections.json', 'utf8'), options)
// problems: ['groups[group_salt_sections].fields[sections].layouts[hero].sub_fields[heading] is in the snapshot and no longer generated', …]
```

Every option is JSON, so the command line takes them all:
`node emit/acf.mjs --check <snapshot> [--options <options.json>]` exits 1 on drift, and `--write
<snapshot>` regenerates it. salt-wordpress's `bin/check-fields-from-contract.php`, which will run
this in its CI, does not exist yet: it is owed by Salt for WordPress's conformance work (EP-72).
As with Payload, a section needing a source the site does not install is left out, or refused when
`sections` names it; a carousel with no collection sources stays, offering its inline cards alone.

**The slug gate still holds.** salt-wordpress's FLEET07 gate (`bin/extract-slugs.php`,
`bin/check-slug-stability.php`) reads the groups the theme registers, not the code that built
them. The emitted groups have the shape it walks (`fields`, `sub_fields`, `layouts[].name`), so
registering them leaves `docs/contracts/slug-registry.json` regenerable as before, and a field or
layout the contract drops disappears from the registry. Without a `slug-migrations.json` entry
that removal still fails the gate on a non-major release. `acfSlugRegistry(groups)` gives the same
layouts and names, for a test that wants to see the effect before the theme does.
`reports/round-trip-acf.md`, which is not shipped either, compares the output with the layouts
salt-wordpress ships today. A difference is expected only when
`reports/round-trip-acf.expected.json` lists it, with the contract record that accounts for it.

## Stylesheets

`styles/` is the one shared stylesheet set (SC-002): six sources, `base.css`, `sections.css`,
`primitives.css`, `blocks.css`, `chrome.css` and `views.css`, in that load order. They carry long
comments and are never served as they are. What both platforms serve is the bundle built from them.

**The bundle.** `styles/salt.css` (`@lightlysaltedhq/salt-contract/styles/salt.css`) is the six
sources in load order, minified with every comment stripped, built by
`scripts/build_salt_bundle.mjs` with the lockfile's esbuild, so the same sources always give the
same bytes. `npm run salt-stylesheets` fails when the committed bundle is not what the sources
build, or when `styles/` holds a source the build's load order does not name (or the order names
one it does not hold); rebuild it with `npm run build:salt-bundle` after any change to `styles/`.

**Serving it (normative).** Both platforms serve `styles/salt.css` verbatim, as a stylesheet of its
own: a separate `<link rel="stylesheet">` (or `wp_enqueue_style`) to a copy of the package's file,
never imported into Tailwind, PostCSS or a bundler's CSS pipeline, which would rewrite its bytes.
The conformance runner's stylesheet pin compares the file served with the package's, byte for
byte, so re-processed CSS can never pass. Its place in the page:

- With Tailwind v4: after Tailwind's stylesheet. Tailwind v4's output opens with
  `@layer theme, base, components, utilities;`, and cascade layers are ordered across the whole
  document by their first declaration, so the bundle's `@layer base { … }` joins Tailwind's `base`
  layer rather than starting a new one. Coming later in that layer, its element rules beat
  preflight's on source order, and they yield to every unlayered rule. The rest of the bundle is
  unlayered, so it outranks every Tailwind layer, utilities included.
- With no Tailwind: first, before the site's own CSS. The layer yields to every unlayered rule.

Not supported: Tailwind v3 beside the bundle. v3 emits its preflight unlayered, so it outranks
the bundle's `@layer base` and puts every heading back at body size, and importing the bundle into
v3's pipeline instead re-processes it. Nor is the bundle served before Tailwind v4's stylesheet:
its `base` layer would then come first in the document, ahead of `theme`, and preflight would
follow it in the same layer.

The bundle reads only the custom properties `contract/token-layer.json` names, which each
implementation's runtime emits (its generated `theme.css`).

**Brand-coloured text (normative).** The brand seed, `--color-brand`, is never a text colour: it
holds no contrast obligation as a foreground. Brand-coloured text reads one of two design-foundations
roles, both optional: `--color-link-hover` (`link.hover`, link text under the pointer) and
`--color-on-brand-tint` (`on-brand-tint`, text on `brand.tint`). `sections.css` routes them through
each tone as it routes ink, into `--salt-section-link-hover` and `--salt-section-on-brand-tint`:

| Tone | `--salt-section-link-hover` | `--salt-section-on-brand-tint` |
| --- | --- | --- |
| `surface`, `surface-alt` | `link.hover` | the tone's ink |
| `brand-tint` | `on-brand-tint` | `on-brand-tint` |
| `surface-inverse` | the tone's ink | the tone's ink |
| any band over a photograph | the tone's ink | the tone's ink |

Each role falls back to the tone's ink, so an implementation that emits neither draws what it drew
before. A component that repaints its own ground inside a band, as the consent banner and panel
repaint `surface`, pins both properties to that ground's route, as it pins the section ink; one
that repaints its ground without pinning them may not read them, or it draws the surrounding band's
route on its own ground. An implementation that emits a role takes on its contrast obligation, which its own conformance checks
in light and in dark mode: `link.hover` at least 4.5:1 against `surface` and against `surface.alt`,
and `on-brand-tint` at least 4.5:1 against `brand.tint` (design-foundations' own rule).
`npm run salt-stylesheets` holds the routing and refuses `--color-brand` as a text colour.

## Fixtures

Modelled on GOV.UK Frontend's component fixtures: one directory per section, per chrome component
(`site-header`, `site-footer`), per page view (`post`, `service`, `archive`, `search`,
`not-found`; SC-018, and `case-study`; SC-021) and for the page skeleton (`page`; SC-019), and in it a pair of files per
case. `<case>.json` is the input; `<case>.html` is the default HTML for it, or an empty
file when the case renders nothing (section#zero-state). A case's name describes its state
(`split-image-left`, `one-item`, `empty`). An implementation reads them from the package as
`@lightlysaltedhq/salt-contract/fixtures/<section>/<case>.json` and `.html` (the `./fixtures/*`
export). From the repository root, `node scripts/check_salt_fixtures.mjs` proves every input valid
against `contract/fields`, every expected HTML valid against `contract/markup`, every variant
option covered, and the normaliser sound.

### The input

| Key | What it holds |
| --- | --- |
| `section`, `chrome`, `view` or `page` | Which kind the case is, holding its id, the same as the directory: a section, a chrome component (`site-header`, `site-footer`), a view (`post`, `service`, `case-study`, `archive`, `search`, `not-found`) or the page (`page`). A chrome, view or page case has no `values` (no fields file describes them): it reads `site`, `document`, `route` and `state`. A page's one section is `document.sections`, shaped as `document.listing` below with its `section` id; its heading level is derived (1: a page's one section is its first and claims the h1, so no fallback heading is drawn beside its heading), and a `headingLevel`, if given, must agree; the page's priority image is that section's, by its own markup's rule. |
| `summary` | What the case shows, in a sentence or two. |
| `values` | The section's stored field values, named and shaped as `contract/fields/<section>.json` says, with the shared settings under `settings`. A field left out takes its default. |
| `context` | For a chrome or view case: `priorityMedia` (a view: whether the plan grants it the priority image; the chrome never takes it), `locale`, `now` and `path` (the page's path, which sets `aria-current`). For a section, what the page plan decides for this band, describing a page that can exist: `index` (the plan's index, the section's position among the page's sections from 0, view-props/_shared.json, which also names an accordion group, `faq-<index>`), `track` (its `data-track`, `<section>-<n>` with n no more than `index` + 1, section#data-track), `headingLevel` (1 when no heading has rendered before the section, otherwise 2, section#single-h1), `headingRendered` (true when a heading rendered earlier on the page), `priorityMedia` (true for the section the plan grants the priority image, the first on the page that has a principal image; a case at index 0 is always granted it, and a later one may be, section#priority-media, SC-026), and where they apply `collapseTop` (section#adjacent-collapse, never on the first section) `now` (an ISO 8601 time, for the locations' open-now status) and `locale` (a BCP 47 locale, `en-GB` in every case that draws a date, a time or a phone, which display as section#display-forms says). |
| `media` | The images the values name, by id: `url` (the upload's address with `{width}` where each listed width goes), `width` and `height` (the upload's intrinsic size), `alt`, and where set `caption` and `focalPoint` (`{ x, y }` in per cent). Never `sizes` or `srcset`: those are the image slot's. |
| `documents` | The pages internal links name, by id: `{ href, title }`. |
| `collections` | The items of each source the section reads (`faqs`, `services`, `team` …), each with a string `id`, already in the collection's stored order: an adapter passes them through as given and never sorts them, and a query in its default order draws them in that order (SC-023). How an implementation orders a collection on a real site is its own. A case study item may name its `sector` (a sector's id) and its `services` (service ids), resolved in the case's own `sectors` and `services` collections, for a showcase's filter, card line and project count and a service's or sector's borrowed image; `protected: true` marks one that is password-protected, which never lends its image and is left out of a sector's project count (ID-4468). |
| `route` | What the route hands a listing: its cards and pagination. |
| `site` | Site-wide data the markup reads, under declared keys only (the gate refuses any other): `labels` (the strings `labels.<name>` in the markup refers to), `arrow` (the site's arrow glyph), `name`, `home`, `organisation`, `acceptsEnquiries`, `contactForm`, `timezone`, `maps`, `collectionIndexes`, `logo` (`{ light, dark }`, media ids), `logoHeight` (the logo's drawn height in px, the logo slot's input for its `sizes`; no other key names it. The height itself is drawn by the site's own stylesheet, `.salt-logo { --logo-height: <n>px }`, never by the markup), `header` (menu, phone, call to action, sticky; a menu entry is `{ label, href?, mega?, children? }` and a child `{ label, href, description?, image? }`, where `mega` opts a top-level entry into a mega menu and `image` is the media id the picture rule in `markup/site-header.json` resolves to), `footer` (tone, columns, text, socials, copyright, whether it shows the logo), `consent`, `themeToggle`, `displayPreferences`, `search` and `caseStudy` (the case study view's layout, which a site sets once for all its case studies: `{ header, headerTone, headerToneDark, related }`, where `header` is `plain` by default or `band`, which draws the header as a toned section band and alone takes `headerTone` and the optional `headerToneDark`, and `related`, off by default, draws up to three related case studies after the article, which the case gives resolved as `document.related`; Salt for Next.js sets these in code, and Salt for WordPress on an ACF options page, so editors can change them). A view's variant a site sets this way names its key in its markup (`variants[].site`), and every option its entry in `sections.json` offers needs a case. |
| `document` | A view's document: the post, service, sector, archive term or author, search query and results, as the view reads them. A section the view nests (the archive's listing) is `document.listing`: its `values` (the section's field values, shaped and checked as a section case's, with its settled anchor in `values.settings.anchorId`), `track` (its `data-track`), `index` (from 0, required, for `<section index>`; its track counts no more sections than come up to it) and, if given, `headingLevel`, which must agree with the derived level (2 in a view, under its h1). Its block is read against that section's own markup, its variant and conditions answered by its values, so its id, heading, spacing, data attributes and content are fixed by the case. |
| `state` | What the case knows beyond its content. Each key says how the one element it concerns is drawn and nothing of any other: a case is not before or after script as a whole. `consentPanelOpen` (`true` or `false`): the visitor has opened the footer's consent panel, which only script does, so its dialog is drawn, as it is in no other case, and the consent control beside it has hydrated and carries no `aria-disabled`; in every other case it carries `aria-disabled="true"` (SC-024). `drawerOpen` (`true` or `false`): the visitor has opened the header's drawer, so its dialog is drawn, as it is in no other case. `themeScheme` (`light` or `dark`): the stored scheme, which the platform knows only sometimes when it renders, with which the theme toggle is its button form, pressed for dark and showing the sun or the moon; without it, its empty span server form. The gate refuses a state this row does not document, and fails when the row documents one it does not know, or when this row or this file is missing. |

Conventions, so that every case is deterministic:

- **The anchor is explicit.** Every case sets `values.settings.anchorId` to a slug that is not a
  landmark id, and renders as the only section with that anchor, so its settled id is the anchor
  and every id inside it is `<anchor>__<part>` (SC-012).
- **Stored forms.** An image field stores a media id, a link stores `{ label, type, document | url,
  newTab }` with `document` a key of `documents`, and a collection query stores `{ mode, categories,
  items, order, count }`. Rich text is an HTML string using only the field's allowed elements: the
  fixtures' interchange form, which each platform's adapter turns into its own (Lexical, the
  WordPress editor's HTML). Its white space is HTML's: a newline in the source is formatting, which
  collapses like a space, and only a `br` inside a `p` is a line break, which the adapter keeps as
  its platform's own break and the platform draws as that `br` (ID-3966). A view's rich text (a post's `body`, a service's `intro`) is given the
  same way (SC-023): its headings are the stored `h3` and `h4`, never the level the view draws
  them at, so a stored `h3` under a view's `h1` is expected as `h2`.
- **Images.** Each image declares its slot's default `sizes` for its section's band and the
  `srcset` the candidate rule gives for them, both from `contract/image-sizes.json` (SC-016),
  capped at the upload's intrinsic width (the record's `width`, listed itself when it is no
  candidate), so `src` is always the URL at the intrinsic width. The case's media record gives each candidate's URL through its
  `{width}` template; the adapter makes its pipeline serve those URLs. Uploads live on
  `https://uploads.example`, and the normaliser drops the host.
- **Dark tone.** `toneDark: auto` is written as `data-tone-dark` equal to the tone: the shared
  stylesheet, not the markup, draws its dark form (SC-016).

### Labels

Every string the markup draws that is not content comes from the site's labels: `from:labels.<name>`
in `contract/markup` names one, and a case gives it under `site.labels` or `document.labels`. A
label that carries a value carries it as a named placeholder, and the renderer replaces it (SC-031,
replacing the earlier mix of placeholders and appended numbers). So a translation puts the number or
the query wherever its language needs it, and the markup notation lists the placeholders the label
may hold: `from:labels.page ({n})`.

- **The names.** `{n}` is the number the label is about: a page's number (`page`), a slide's
  position (`slide`), the rating (`rating`), the reading time in minutes (`readTime`) or the
  results' count (`results`). `{N}` is the total it is out of: the slides in the track (`slide`), 5
  for a rating (`rating`). `{q}` is the visitor's search query, as typed (`results`, `noResults`).
  `{kind}` is a search result's kind word (`kind`), the platform's own translated name for the result's type in the site's language: on Salt for WordPress the post type's singular label, on Salt for Next.js the collection's singular label. `{name}` is a name the label is about: the
  office's (`directions`) or the post's author's (`byline`). The labels that carry values are
  exactly these: `page ({n})`, `slide ({n}, {N})`, `rating ({n}, {N})`, `readTime ({n})`,
  `results ({n}, {q})`, `noResults ({q})`, `kind ({kind})`, `directions ({name})` and
  `byline ({name})`.
- **Replacing.** Each placeholder the notation names is replaced wherever it stands, every time it
  appears, by its value as text: a number in the form the label's own rules give (a whole page,
  slide or count as digits; a rating as written, `4.5`), a query or a name escaped as text. The
  byline's `{name}` is the author's name as text, or the link to the author's archive when they
  have one (`post.json`). Nothing else in the label changes.
- **An unknown placeholder.** A `{name}` the notation does not list is not a placeholder: it is
  drawn as written, braces and all, never removed or guessed at.
- **A label without a placeholder.** It is drawn exactly as written, and nothing is appended to it:
  a site whose `page` label is `Page` draws every page link `Page`, and so loses the number, so a
  label that should carry one holds its placeholder. No label has anything appended.

### The normaliser

`normalise.mjs`, imported as `@lightlysaltedhq/salt-contract/normalise` (the `./normalise`
export), exports `normalise(html)`, which returns a canonical string, and
`compare(expected, actual)`. Both platforms run their output and the expected HTML through it and
compare the results. It removes only what a visitor cannot see or the contract leaves to each
platform: attribute order, class order, white space a browser does not draw (at block boundaries,
and between the children of a flex or grid container, a list `scripts/salt_normalise_containers.mjs`
derives from `styles/`; between two inline elements in normal flow a run is one space and counts),
boolean-attribute forms, character-reference forms, comments, the upload host in `src` and
`srcset`, and the artwork of `svg.salt-icon`: what is inside it, and its `fill` and `stroke`, so a
filled mark and an outlined one agree (the glyph names are the contract, the artwork is each
platform's; SC-007, SC-024). The svg's every other attribute compares, `stroke-width` and
`stroke-linecap` included, which belong inside the artwork; `fill` and `stroke` compare on any
other svg; and the fixtures gate still holds each to the two values `contract/markup/icon.json`
allows. A framework's own attributes are not removed: `next/image`'s `data-nimg` and inline
`color:transparent` differ (SC-024). In the contact form, exactly four per-request values, which the
expected HTML writes as declared placeholders: the form's `action` as `{{salt:form-action}}`, the
hidden `formToken` and `challengeToken` values as `{{salt:form-token}}` and
`{{salt:challenge-token}}`, and the challenge question (its label's text) as
`{{salt:challenge-question}}` (SC-016). Each is matched by element, class and name, so a field's
type and every other attribute still compares. It never touches ids, which SC-012 makes deterministic. The gate proves
that removing or changing any one attribute of any expected HTML changes its output.

`normalise.mjs` also exports `routedOf(html)`, which the conformance runner applies to both sides
of the archive and search views' cases before `normalise`, and to no other case (SC-023). It
replaces the `href` of every `a.salt-pagination__link` that has one with `{{salt:page-href}}`, and
those views' expected HTML writes that placeholder. Their page addresses are the platform's routing
(SC-003), so their shape is not compared: `/journal/topic/soil/page/2/` and `/blog/topics/soil?page=2`
both pass, as do `/search/?q=hedge&page=2` and `/?s=hedge&paged=2`. Everything else about the pagination is: which links are drawn and in what order, the
gaps, each link's label, `rel`, `data-step` and `aria-current`, and that each link has an address
at all (one with no `href`, or one empty or all white space, differs). The pagination a listing section draws is
compared whole, addresses included: its `route` supplies them and the section draws what it is given.

### The adapter protocol

Each implementation provides an adapter that takes a case's input and returns that platform's
HTML for it, so the conformance runner can call either platform the same way. The adapter is
written in the implementation's own repository; the contract fixes only its interface.

- **Command.** A command the implementation names. It reads one case input, the whole
  `<case>.json`, as UTF-8 JSON on stdin, and writes what the case's kind names to stdout, as the
  platform renders it on the server, before any script runs:
  - a `section`: the section wrapper and everything in it, for a page whose plan gives that band
    the case's `context`, or nothing for a case that renders nothing;
  - a `chrome` component: the `header.salt-header` or `footer.salt-footer` element and
    everything in it, as the page draws it, from the case's `site` (and `state`);
  - a `view`: the `main#main` element and everything in it, as `page.json` places it, for the
    case's `document`;
  - the `page`: the whole document, from `<!doctype html>`, as the platform serves it, with its
    header, its sections (`document.sections`) and its footer. The runner compares it through
    `pageOf` (normalise.mjs): only the head elements the contract owns (the link to the served
    `salt.css`, found by `rel` exactly `stylesheet` and the file name, and read as those plus whatever changes whether it applies: a `media` other than `all` (`all` is the default, so it is dropped) and `disabled`, compared as written; a platform's `id`, `data-precedence` or `?ver=` query does not count, and the scriptless phone layout's `noscript`
    style) and the body, without its own attributes and the `script`, `style` and `link`
    elements the platform delivers there (the contract's body markup draws none); the rest of
    head, and the `html` element's attributes, are the platform's (SC-019).

  It exits 0. A non-zero exit
  fails the case; diagnostics go to stderr, never stdout. One process per case. A client state
  the run has a post-hydration result for is not sent (Conformance, "Client states").
- **Or an endpoint.** A local HTTP endpoint the implementation names, taking the same input as a
  `POST` with `Content-Type: application/json` and answering `200` with the same HTML as
  `text/html; charset=utf-8`. Any other status fails the case.
- The adapter does not normalise; the runner normalises both sides. It loads the case's media,
  documents, collections and site data into the platform however suits it (fixtures in a test
  database, mocks). It renders as the platform renders: it never writes an image's `sizes`,
  `srcset`, `src`, width or height itself, so the platform's own image code must produce the
  values `contract/image-sizes.json` gives, and the comparison fails when it does not. The one
  thing it may set is where the pipeline's URLs point: each candidate's URL comes from the media
  record's `{width}` template (a custom loader on Next.js, an upload URL filter on WordPress), so
  the URLs compare and the widths are the platform's own.
- Form delivery, routing and admin stay native (SC-003): where a case needs a route's data, the
  case supplies it in `route`. An archive or search view's adapter may draw the pagination addresses
  the case gives or the ones its own routing builds, since the runner does not compare their shape
  (SC-023; `routedOf`, above).

## Conformance

`conformance.mjs` (`@lightlysaltedhq/salt-contract/conformance`, and the `salt-conformance` bin) is
the runner each implementation points at itself, in its own CI, against the contract version it
pins. For every section it ships it checks five things:

- **Fixtures.** Every case goes to the implementation's adapter (above), one process or request
  per case, and the adapter's HTML and the case's expected HTML both go through `normalise`. A
  mismatch names the section, the case and the first node that differs, by a CSS-like path
  (`… > div.salt-hero__actions > a.salt-button:nth-of-type(2)`), with what was expected and what
  was found: a missing or unexpected element, one out of order, another in its place, an attribute
  or text. Each element's children are aligned first: identical nodes anchor the alignment, an
  identical node at another position is `order`, and between anchors the rest pair by tag (the
  most alike first), the nth left out with the nth found as one replaced by another. So a dropped,
  added or moved sibling is reported as itself, not as every later one changed. A case that
  renders nothing expects empty output. An adapter that exits non-zero, times out or answers other
  than 200 fails that case, with its stderr (or the response body) in the report.
- **Field parity.** The implementation's committed field snapshot is checked with the emitter's own
  `checkPayloadSnapshot` or `checkAcfSnapshot` (the drift checks above), using the implementation's
  real options, and each problem is filed under its section. On Payload the keys a consumer may
  add to a field are left out and admin conditions are not compared (SC-023; "What a consumer may
  add" and "Conditions are not compared in 1.0.0", above). Every shipped section must be in the
  snapshot ("not in the field snapshot" otherwise). A problem under a block or layout that is no
  contract section, or under a section declared not shipped, is about the whole snapshot and fails
  every shipped section; so does a section declared not shipped whose fields are in the snapshot,
  since shipped fields make it shipped.
- **Classes.** Every `salt-*` class in the adapter's output is one an element in `contract/markup`
  carries.
- **Inline styles.** No element in the adapter's output carries a `style` attribute, in any case
  (`section#no-inline-style`, SC-029). A site's Content-Security-Policy need not allow inline
  styles, and a browser that refuses them draws the page without them, so a value the design varies
  is a data attribute the shared stylesheets style. Each case that writes one is named, with the
  elements that carry it. The check reads the adapter's whole raw output, the head and the page's
  `html` and `body` included, before anything is normalised: a Content-Security-Policy refuses a
  style attribute anywhere on the page, so conformance does too. The one inline style element the
  contract draws, the scriptless style in the head (`page.json`), is an element, not an attribute,
  and is not refused.
- **Stylesheet pin.** The file the implementation serves as its Salt stylesheet (above,
  "Serving it"), or that file fetched from a running site, is byte-identical to
  `styles/salt.css`. A path inside the package itself is refused, since comparing the package's
  file with itself proves nothing; a link elsewhere to it (a site's `public/salt.css`) serves the
  right bytes and passes. There is no version form: a version the caller states says nothing of
  the bytes served.

An implementation conforms only when all five checks ran for every section it ships and all pass
(SC-017). A section passes only when all five hold for it; one whose checks that ran all passed,
but with a check left out, is `incomplete`. So a run without a field snapshot or a stylesheet pin
fails. A run of some sections (`--sections`) or some checks is allowed only with `--partial`, and
its report says "partial, not conforming": `ok` is false, `partial` is true and it exits 1. A run
must ship at least one section, and a section declared not shipped (`--not-shipped`) must stay
out of the output: a class only its markup draws, written by another section, fails the run.

The site chrome (`site-header`, `site-footer`), the page views with fixtures (`post`,
`service`, `archive`, `search`, `not-found`; SC-018, and `case-study`; SC-021) and the page (`page`, compared through
`pageOf`; SC-019) are run too, each reported as a file of its
own under `files` in the JSON report and in its own table in the Markdown one. They have no fields,
so each is held to the fixtures, class and inline-style checks; the stylesheet pin is the run's. The archive's
and the search's cases are compared through `routedOf`, so the shape of their pagination addresses
is not checked and the rest of their pagination is (SC-023). A run conforms
only when every file it runs passes as well. `--sections` and `--not-shipped` take their ids like
a section's, but the chrome, these six views and the page are required of every implementation
(SC-018, SC-019, SC-021):
only a `--partial` run may declare one not shipped, and the summary counts it.

Salt for Next.js copies or links the package's file to a static path (`public/salt.css`), links
it after Tailwind's stylesheet, and passes that file (or `--styles-url` with its URL on a preview):

```sh
npx salt-conformance --platform nextjs --implementation-version "$VERSION" \
  --adapter "node scripts/salt-adapter.mjs" \
  --payload-snapshot src/blocks.snapshot.json --fields-options src/blocks.options.json \
  --styles public/salt.css \
  --out conformance
```

or `node node_modules/@lightlysaltedhq/salt-contract/conformance.mjs` with the same flags. Salt for
WordPress copies the package's file into its theme, enqueues that copy, and passes it with its
snapshot:

```sh
npx salt-conformance --platform wordpress --implementation-version "$VERSION" \
  --adapter "php bin/salt-adapter.php" \
  --acf-snapshot acf/sections.json --fields-options acf/sections.options.json \
  --styles assets/salt.css \
  --out conformance
```

| Flag | What it takes |
| --- | --- |
| `--platform <name>` | Required. The implementation's name in the report (`nextjs`, `wordpress`). |
| `--adapter <command>` | The adapter command, run through the shell once per case. |
| `--endpoint <url>` | Or the adapter endpoint, POSTed each case. One of the two is required. |
| `--payload-snapshot <file>` | The committed `payloadSnapshot(options)`. |
| `--acf-snapshot <file>` | Or the committed `acfSnapshot(options)`. |
| `--fields-options <file>` | The JSON options the snapshot was generated with (`{}` when left out). |
| `--styles <file>` | The Salt stylesheet the implementation serves, compared byte for byte with `styles/salt.css`. |
| `--styles-url <url>` | Or that file's URL on a running site, fetched and compared the same way. |
| `--sections <id,…>` | Run only these sections. Needs `--partial`. |
| `--not-shipped <id,…>` | Sections the implementation does not ship: reported "not shipped", not failed. |
| `--client-states <file>` | Post-hydration results for the five client states ("Client states", below). |
| `--implementation-version <v>` | The implementation's own version, for the report. |
| `--out <dir>` | Write `conformance.json` and `conformance.md` there. The Markdown also goes to stdout. |
| `--jobs <n>` | Cases run at once (the machine's parallelism by default; 1 for an adapter that cannot share). |
| `--timeout <ms>` | How long one case may take (60000). |
| `--partial` | Allow a run that leaves sections or checks out; it never conforms. Takes no value. |

Every flag but `--partial` takes one value; an unknown, empty or repeated flag is refused. Exit 0
is a conforming run, 1 any mismatch, missing check or partial run, 2 a usage error (and no
report).

**The report.** `conformance.json` is the parity matrix's input. `PARITY.md` is generated from each implementation's committed report, copied to `parity/reports/<platform>.json` with its repository, commit and path in `parity/sources.json`, by `node scripts/salt_parity_matrix.mjs --write`; `npm run salt-parity` fails when the committed matrix is not what the reports generate, and warns, naming the implementation and both versions, when a report ran against an older contract than this one (section 5 of `RELEASE-POLICY.md`):

```json
{
  "format": "salt-conformance/1",
  "contract": { "package": "@lightlysaltedhq/salt-contract", "version": "4.0.0" },
  "platform": "nextjs",
  "implementation": { "version": "0.4.0" },
  "adapter": { "kind": "command", "target": "node scripts/salt-adapter.mjs" },
  "ok": false,
  "partial": false,
  "summary": { "pass": 15, "fail": 1, "incomplete": 0, "notShipped": 1 },
  "fields": { "platform": "payload", "snapshot": "…", "options": "…", "problems": [] },
  "problems": [],
  "stylesheets": { "served": "…", "bundle": "styles/salt.css", "contract": "4.0.0", "ok": true, "status": "identical" },
  "sections": [
    {
      "id": "hero",
      "status": "fail",
      "fixtures": { "total": 9, "passed": 8, "failed": 1, "failures": [
        { "case": "split-image-left", "kind": "mismatch", "difference": "attribute",
          "path": "section.salt-section > … > a.salt-button:nth-of-type(2)",
          "name": "href", "expected": "/contact/", "found": "/contacts/" }
      ] },
      "fields": { "status": "pass", "problems": [] },
      "classes": { "status": "pass", "unknown": [] },
      "stylesheets": { "status": "pass" }
    },
    { "id": "pricing", "status": "not shipped" }
  ]
}
```

A section's `status` is `pass`, `fail`, `incomplete` or `not shipped`, and each check's `status`
is `pass`, `fail` or `not run`. A failure's `kind` is `mismatch` (with
`difference`: `missing`, `unexpected`, `order` (an identical node moved) with `expectedAt` and
`foundAt` (its position among its siblings on each side, from 1), `element`, `attribute` with its `name`, or `text`; an
absent side is `null`) or `adapter` (with `error` and `stderr`). `fields.problems` at the top holds what is
about the whole snapshot (not JSON, sections out of order, formatting); a section's own are under
it. `problems` holds what fails the run as a whole (a section declared not shipped whose classes
the output uses). `stylesheets.status` is `identical`, `differs` (with `firstDifferingByte`),
`missing` (no such file) or `unreachable` (the URL failed, with `error`). `conformance.md` is the same report for a person: a table of
sections, then each failure on a line.

The runner is also importable: `runConformance(options)` returns the report, `renderMarkdown(report)`
its Markdown, and `firstDifference(expected, actual)` the first differing node of two fragments, for
an implementation's own tests. `npm run salt-conformance` (`scripts/salt_conformance_self.mjs`)
runs it here against `scripts/salt_fixture_reference_adapter.mjs` with all five checks, once with
the Payload snapshot and once with the ACF snapshot the emitters give for one set of options, and
both runs must conform.

### Client states

Five chrome cases draw a state that only a page's script reaches: `site-header/drawer-open` and
`site-header/mega-drawer-open` (the drawer over a mega menu, ID-4466), `site-footer/consent-panel-open`,
and the theme toggle's button form in `site-header/theme-toggle-button` and
`site-footer/theme-toggle-button` (`CLIENT_STATES` in `conformance.mjs`; ID-4144, the owner's ruling
of 01/12/2026). An implementation whose server render cannot draw one (a client island that
starts closed and takes no prop to open) may meet it by a check after hydration instead. Its own
test server-renders the chrome for the case, hydrates it, brings it to the state as a visitor does
(a press of the burger or the consent control, a stored scheme read by the head's theme script), and
writes what the DOM then holds to a file it passes as `--client-states`:

```json
{
  "format": "salt-client-states/1",
  "results": [
    { "case": "site-header/drawer-open",
      "check": "apps/example/tests/conformance-client-states.test.tsx › site-header/drawer-open",
      "html": "<header class=\"salt-header\" …>…</header><dialog class=\"salt-drawer\" …>…</dialog>" }
  ]
}
```

`check` names the check that produced the result, and the report repeats it. `html` is the chrome's
root element as the check left it, followed by any dialog its script moved to `<body>`. A case with
a result is judged on it and is not sent to the adapter; a case without one is sent, and a refusal
fails it as any adapter failure does. A result for any other case, a case given twice, an unknown
key or another format is a usage error.

A result is held to the fixtures, class and inline-style checks like the adapter's output, after
`hydratedOf` (normalise.mjs) puts back three things script does by the contract's own markup, and
nothing else:

- **A portalled dialog** goes back where the fixture draws it. `markup/site-header.json` draws the
  drawer "when the burger is open (portalled)": `showModal()` cannot open a dialog inside a hidden
  ancestor. The drawer goes straight after the burger, and the consent panel last in the footer's
  consent control. Each dialog's own markup is compared as it is.
- **A mounted submenu toggle** goes back to its span server form. Script mounts each disclosure as
  `button.salt-nav__toggle` in an `li[data-enhanced]` (the toggle's button form "after script");
  the fixture with the drawer open draws the server's span, since its state concerns the drawer
  alone. The item loses `data-enhanced`, and the toggle becomes a `span` with `aria-hidden="true"`
  and no `type`. Every other attribute is kept, so one the server form lacks still differs.
- **The burger's measured box** on the open drawer: a `style` attribute every declaration of which
  sets a custom property `token-layer.json` lists as measured and written by script
  (`set-by-script`: `--salt-drawer-toggle-block-start`, `-block-size`, `-inline-start`, `-inline-end`
  and `-inline-size`), which script writes through the CSSOM that a Content-Security-Policy without
  `'unsafe-inline'` allows. A style that sets anything else stays, and the inline-style check fails it.

`site-footer/consent-panel-maps` is Salt for WordPress's alone (`PLATFORM_CASES`): maps is
WordPress's own consent category, mapped to the WP Consent API's marketing (SC-030). A run whose
`--platform` is `wordpress` runs it as any case; any other platform's leaves it out of the count and
names it. Each file's report lists the cases met after hydration under `fixtures.afterHydration`
(`{ case, check }`) and the cases left out under `fixtures.otherPlatforms` (`{ case, platforms }`),
and the Markdown report has a "Client states" section naming both.
