# Release policy: @lightlysaltedhq/salt-contract

This policy governs `salt-contract/` in the public repository `lightlysaltedhq/contracts`. The package defines what Salt for Next.js (`salt-nextjs`) and Salt for WordPress (`salt-wordpress`) must hold identical: visitor output and editor fields. Admin, logins, form delivery and routing stay native to each platform and are outside the contract (SC-003). Neither implementation is the reference (SC-001), and the stylesheets are the contract's own (SC-002). Rules are adopted from the salt-wordpress release policy ("WP policy") and the design-foundations CHANGELOG ("Foundations"); each is cited where used.

## 1. One version

The package has one version. Every JSON file in `contract/` carries a top-level `version` equal to `package.json`, moved in the same commit as the bump (Foundations, "One version for the whole package"). The package's gate (`npm run salt-contract`) reads every file under `contract/` and `schema/` and fails when a file is not JSON, lacks a top-level `version`, disagrees with `package.json`, or carries a version key anywhere else. Schemas carry no version of their own; they move with the package. Which file changed in which release is recorded in `CHANGELOG.md`, not in per-file versions.

The test for every change below is the same: could an implementation that conformed before stop conforming, or could a consumer of an export break? If yes, MAJOR. If the change only adds something optional, MINOR. If no conforming implementation's verdict changes, PATCH. The release owner makes the call in the PR that tags and records it in `CHANGELOG.md` (WP policy, semver contract).

## 2. What each part of a version means

| Artefact | MAJOR | MINOR | PATCH |
|---|---|---|---|
| Section ids (`contract/sections.json`) | Rename or removal (after deprecation, section 3) | New section | Label or description text |
| Field ids and types | Rename, removal, retype; a new required field; an optional field becoming required | New optional field with a default | Help text, editor labels |
| Field choices | Removing or renaming a choice value; changing the default | New choice appended | Choice label text |
| Field limits (length, count, ranges) | Tightening a limit; adding a limit that did not exist | Loosening a limit | None |
| Field targets (`target`) | None | Adding or removing a target; turning a limit into one | Changing a target's numbers |
| Element order in markup | Any change but an opt-in addition or an allowance (below) | A new element drawn only by an opt-in addition; an element an implementation may emit where its old output still conforms (an allowance) | None |
| Classes (`salt-*` vocabulary) | Rename or removal of a class; moving a class to another element | New class | None |
| Data attributes | Rename, removal, or a changed value vocabulary (a value renamed or removed, or a new value an input valid against the previous release can produce) | New optional attribute; a new value drawn only by an opt-in addition | None |
| Script (`script` in `contract/markup/`) | Any change to `kind` but the MINOR case; any change to what `withScript` or `withoutScript` requires on an input valid against the previous release | `kind` moving from `none` to `progressive` where the script runs only where an opt-in addition is drawn, so it never runs on an input valid against the previous release (it may then act on the existing elements of that block) | Wording of `withoutScript` or `withScript` that changes no requirement |
| Heading rules | Any change to an existing heading's level or element, or to the rule for choosing it | A new heading drawn only by an opt-in addition, its level set by the existing rules | Wording of the rule only |
| Stylesheets (`styles/*.css`) | Any change that alters rendered output for unchanged markup, or removes a selector or custom property that markup or an implementation uses | New selector or property that unchanged markup does not match | Changes with byte-identical rendered output (comments, formatting, rebuild) |
| Fixtures | Any change that could turn a conforming implementation red, even with the same shape and counts (Foundations) | New fixture for a new optional feature | A change no previously passing implementation can fail |
| Extension points, view props, replaced-logic declarations | Rename, removal, retype, or a removed declaration | New optional dial, prop or declaration | Description text |
| Schema (`schema/field-definition.schema.json`) | Tightening it so a valid field file becomes invalid, or removing a keyword | Loosening it, or a new optional keyword | Description text |

Two rules come straight from the WP policy. Markup structure change is MAJOR, but for an opt-in addition (below), and the fixture diff in the PR is the semver evidence, as the snapshot diff is there (WP policy, FLEET01). Adding an optional argument with a default is MINOR, which is why a new optional view prop is MINOR and a retyped one is MAJOR. Where a change fits two rows, the stricter applies.

An opt-in addition is markup drawn only when an editor chooses something new (the release owner's ruling of 15/12/2026). It is MINOR by section 1's test, because no implementation that conformed before can stop conforming, and it is one only when all three of these hold:

1. Every input valid against the previous release still produces byte-identical expected HTML and markup. This covers everything an implementation must emit for that input, including regions the conformance normaliser ignores (the page head, for one) and paths no fixture exercises. No existing fixture's input or expected output changes, and the addition brings its own fixtures and edits none; that is necessary but not sufficient.
2. The addition is drawn only under a new optional field, a new choice appended to a field, or a value of a new optional setting other than its default: something no input valid against the previous release can hold. A new field's default draws nothing new.
3. No existing element moves, is renamed or is removed, and no existing class, data attribute or attribute value is renamed or removed. The new markup sits beside what was there (between two existing elements, or after the last), and an existing element keeps its place, its classes and its attributes in the markup as drawn. Attributes a script sets at run time are the Script row's to judge, not this condition's.

A change that fails any of the three is not an opt-in addition, and the rows above govern it as written, except as the next paragraph allows. The fixture diff is part of the evidence here as everywhere: existing fixtures unchanged, a new fixture for each addition. Because a fixture cannot show condition 1 for a region the normaliser ignores or a path no fixture covers, the release owner also checks the contract text the change touches (the markup files' notes, each platform's `owes`, and `page.json`'s head note) against condition 1. The release's `CHANGELOG.md` entry names each opt-in addition and the field, choice or setting that draws it.

A permission is not a requirement. A change that only allows an implementation to emit something extra on inputs valid against the previous release (as 3.2.0 allows the filter's `noscript` style on a page that draws no filter) leaves condition 1 standing only if emitting the old output still conforms. If it does, the change is MINOR, and the allowance is an opt-in for the implementation, not for the editor: the `CHANGELOG.md` entry names it alongside the release's opt-in additions. If the old output stops conforming, the extra output is a requirement, and the rows above make it MAJOR.

Every field's numbers are held by one rule, the limits rule (ID-3968; the founder's rulings of 18/11/2026, and of 19/11/2026 on which numbers stay limits and on the cases below):

> A limit never stops a draft from saving and never cuts what an editor wrote: the editor sees it as they edit, and it is checked when content is published. A write from outside the editor (the API, an import, code) that breaks a limit is refused with a message to whoever sent it. A length or a number the design only prefers is a target, shown to the editor with a count and never refused, by the editor or by any other write. A value over its target or its limit is always drawn in full, never cut off or clamped.

Most numbers are targets (`target`, ID-3969). The limits are those a page breaks without (the tabs' and the buttons' maximums, a rating's, a latitude's, a longitude's and a map zoom's range) and those kept as they were (a textarea's `maxLines`, a list's minimum, a collection-query's count). A list at its maximum may refuse to add another row, with a message. Checks that are not limits (a url or email format, a time's form, a number's step, one featured plan) follow the same rule: a draft always saves, and publishing is checked. Every length, of a limit or a target, counts Unicode code points, with a CRLF line break counting as one. The numbers are each field's own and the table above governs them; the rule is how a platform holds them, so an implementation that refuses a draft, cuts what an editor wrote, or refuses text over its target from any write does not conform. That behaviour is the editor's: it counts towards conformance, and each platform's own tests check it, not the shared conformance runner.

A target is never refused, so no implementation's verdict turns on its numbers: changing them is PATCH. Adding or removing a target is MINOR (the founder's ruling of 19/11/2026), and so is turning a limit into a target (renaming the field's `maxLength` or `max` to `target`), which loosens the limit by the *Field limits* row.

## 3. Deprecation

Nothing in sections, fields, classes, data attributes or extension points is removed in the release that first deprecates it. A deprecated item is marked `"deprecated": {"since": "<version>", "replacedBy": "<id or null>"}` in its contract file and stays valid and generated. Its replacement ships in the same release, so the contract carries both for at least one full minor. Removal is a MAJOR and may happen no earlier than the first major after the deprecating minor.

The deprecating release's `CHANGELOG.md` entry has a *Deprecated* heading listing each item, its replacement, and the earliest version that may remove it. A removal's entry has a *Breaking* heading naming each removed item at section, field, class or attribute granularity, so a maintainer can diff it against a site's overrides (WP policy, BREAKING section). A class or attribute removed without a prior deprecation is a policy breach, not merely a major.

## 4. Migration notes for a major

Every major ships `contract/migrations/<version>.json`, covering everything renamed, removed or retyped since the previous major (the machine-readable form of the WP `slug-migrations.json` idea, which is still an empty list, and of the *Breaking* and *What a site does* split in the salt-nextjs "Upgrading" section). Shape:

```json
{
  "version": "2.0.0",
  "from": "1.4.0",
  "renames": [
    { "kind": "section" | "field" | "class" | "attribute" | "choice" | "extensionPoint",
      "scope": "<section id, or null>",
      "from": "<old id>",
      "to": "<new id, or null if removed>",
      "note": "<how existing content or markup is migrated>" }
  ],
  "retypes": [
    { "scope": "<section id>", "field": "<id>", "fromType": "text", "toType": "richtext", "note": "..." }
  ]
}
```

The file carries the package `version` like any other (section 1). Each implementation generates its own migration from it: a Payload database migration and a `salt-nextjs-migrations` run for Next.js, and a slug-stability entry per removal for WordPress (FLEET07 requires a migration entry for any removed ACF field name or layout slug). The prose lives in the CHANGELOG entry under *What a site does*. Moving to a major is never described as additive.

1.0.0, the first major, has no earlier major, so it ships no migrations file. What Salt for WordPress 5.0.0 and Salt for Next.js 0.11.0 sites move from is recorded per item instead: each section, field and value's `formerly`, and what each platform `owes`. Each implementation generates its first migration from those.

## 5. Conformance and lag

An implementation states conformance as an exact pin of `@lightlysaltedhq/salt-contract` (no range), as salt-nextjs already pins core exactly. Its conformance report, produced by running the fixtures, records the contract version it ran against. A claim without that version is not a claim.

A major must be adopted by both implementations before the next major is released. Minors may lag by one: an implementation may sit on the previous minor of its current major while the other moves ahead, but not two. The release owner checks both pins and both reports before tagging, and CI checks them too (`npm run salt-lag`, ID-3632): it fails when an implementation is two minors behind, two majors behind (so a new major is refused while the previous one is unadopted), or pinned by anything but an exact version, naming the implementation and both versions. With `--live` it reads each implementation's pin from its main branch (`parity/pins.json`) instead of the committed report. If one implementation cannot adopt a major, the owner decides whether the contract change is withdrawn or the lag is recorded as an exception in the CHANGELOG, with a reason and a date.

Two releases are exceptions to this section, each recorded in its CHANGELOG entry. 1.0.0 was tagged on one implementation's conforming report (section 6). 3.0.0 was released while Salt for Next.js had not adopted 2.0.0: it was still pinned to candidate 8 of 1.0.0. The release owner ruled on 26/11/2026 that the shared link fix need not wait, because site adoption was still limited. That exception is 3.0.0's alone, and this section governs every later major.

A release may first be cut as a candidate, `x.y.z-rc.N` (SC-020). A candidate keeps `"private": true`, so the release workflow refuses to stage it, and the package gate fails a candidate that is not private. Implementations run conformance against the candidate, and their reports name it. The release pull request then changes only the version strings, `private` and the dated CHANGELOG heading, plus any wording that names the candidate (the gate fails a release that still ships a candidate's version anywhere in the tarball). A report against the candidate therefore stands for the release. Any other change makes a new candidate, `rc.N+1`, and needs a new run.

Platform-native behaviour is not a conformance matter (SC-003), so a native change that leaves visitor output and editor fields intact needs no contract release.

## 6. Releases

A release is staged, not published directly (Foundations, "Publishing"). The tag is `salt-contract-v<version>`, pushed from the public repository; the tag prefix keeps it apart from the `design-foundations` tags in the same repository. CI runs the package's gate (one version, every contract file valid against its schema, no colour values, the tarball), then calls `npm stage publish`. The implementations' conformance runs happen in their own repositories; the release owner checks both reports before tagging (section 5). 1.0.0 was the exception, set by SC-018: its tag waited for at least one implementation's run against the candidate, which SC-022 required to conform in full. Salt for WordPress's run against candidate 10 did. Salt for Next.js stayed on candidate 8, a lag the release owner accepted on 24/11/2026 (CHANGELOG, 1.0.0). Every later release needs both reports unless the owner rules otherwise and the CHANGELOG records it. The stage uses npm trusted publishing with no token. The package becomes public only when the owner approves it on npmjs.com with a passkey. Afterwards the release is read back from the registry (version, tarball file list, `dist.integrity`, and that every `contract/` file's `version` matches). Because the source repository is public, npm attests provenance for every release without a flag; a release without an attestation is investigated before it is announced.

Hand-published or unattested releases are exceptions that the CHANGELOG states plainly, as Foundations does for 2.1.0 and 3.0.0.

## 7. Changelog

`CHANGELOG.md` is newest first, dates DD/MM/YYYY, and each entry names the semver call and the reason. It does not carry per-file versions. Headings used: *Breaking*, *Deprecated*, *Added*, *Changed*, *What a site does* (majors only). Rulings in the Salt decision log (`SC-nnn`) are cited by number where a release depends on one, for example a new section citing SC-001, or a rejected request to put routing in the contract citing SC-003.

## Not adopted

The WP trivial-patch auto-update allow-list does not apply: this package is a pinned dependency, not an auto-updating theme. The WP rule that widening `salt_allowed_html()` is MAJOR stays in salt-wordpress; the contract only records an HTML allowance if a markup file adds one, which would then be MAJOR under section 2.
