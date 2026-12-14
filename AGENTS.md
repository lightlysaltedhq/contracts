# contracts

Lightly Salted's public contracts. Rules only: no brand values, no implementation code.

## Packages

| Directory | Package | Notion Product | Release tag |
| --- | --- | --- | --- |
| `foundations/` | `@lightlysaltedhq/design-foundations` | Design System | `foundations-v*` |
| `salt-contract/` | `@lightlysaltedhq/salt-contract` (3.1.0) | Salt | `salt-contract-v*` |

Each package is versioned and released on its own. Its own CHANGELOG says what each part of a
version means.

## Plan and records

- **Plan of record:** Lightly Salted's Notion, by the package's Product (Design System or Salt).
  Epic Rank and Priority are the owner's.
- **Decisions:** the private `lightlysaltedhq/docs` repository: `salt/DECISIONS.md` (SC-nnn) for the
  Salt contract. design-foundations' history cites design-system decisions (D-nnn), recorded in
  that private repository.

## Rules

- Use branch names without `/` until you verify that `vercel.json` blocks previews for branches containing `/` with `"**": false`. `"*": false` is insufficient.
- If 1Password times out, retry once. If it remains unavailable, stop and report the blocker. Never substitute another credential.
- Nothing here may carry a brand's values. For design-foundations, `npm run foundations` (its
  `check_no_colours.py`, scoped to `foundations/`) and `npm run verify:foundations-pack` prove it
  of the tree and of the tarball. Each package carries its own colour gate; root files are prose
  and tooling and must not hold values either.
- Every GitHub Action is pinned to a full commit SHA (`npm run verify:actions-pinned`).
- Publishing is staged from CI by npm trusted publishing and approved by the owner with a passkey.
  No npm token is ever stored here.
- `npm run verify` runs every gate. Run it before review.
- British English, DD/MM/YYYY.

## Salt contract only

The following sections apply to `salt-contract/` only. Check the `salt-contract-v*` release tag and the published `@lightlysaltedhq/salt-contract` version independently. A foundations tag does not release Salt.

### Product orchestration

- Follow the global operating model and `coordinate-delivery` for ownership and handoffs. Only the designated product orchestrator writes shared Notion progress. Pass Studio-only execution, single-writer and no-merge limits to every worker, including nested agents.
- The Space coordinates dependencies and raises blockers, decisions, approval requests and unexpected failures. Leave direction, Rank, Priority, ownership and Epic links to Ollie.
- Before pushing or opening or updating a PR, verify the target and check automatic effects. Respect explicit holds and stricter project gates. Stop before any unapproved deployment, release, migration or other consequential action.
- After checks and required reviews, push to the task's own feature branch and open or update its matching PR without asking again. Link related PRs. Ask Ollie before opening a second PR for the same task in this repo. Never force-push or push product work directly to base, protected or release branches.
- Only Ollie merges, outside Amp. Never merge, enable auto-merge, queue or delegate merges. Tags, release publication, migrations and deployments each require specific approval.
- Focus on one primary outcome. Follow explicit assignments; otherwise finish active work, then select ready work by open Epic Rank (lowest first) and Work Item Priority. Take prerequisites blocking another product first. Independent fixes and release checks can run alongside the main outcome. Use `next-work-units` for batches or plans.

### Delivery lifecycle

- Use Backlog for retained work, To Do for selected ready work, In Progress when implementation starts, Blocked for a named prerequisite or decision, and In Review while review, release or verification remains.
- A merge alone never closes release work. Before Done, verify that the release tag contains the change, all acceptance checks pass and any required publication, deployment and canary sign-off are confirmed.
- After each handoff, merge, tag or deployment, the orchestrator rereads Notion and verifies the evidence, including changes made elsewhere. Record each stage and remaining checks separately, say “CI not confirmed” when unavailable and read back each update.
- Move a Backlog Epic to In progress when work starts. Return dormant scope with only Backlog follow-ups to Backlog. Close only when all required items and the Epic's own acceptance criteria are met. Ask before reopening Done or Parked Epics.
