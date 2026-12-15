# contracts

Lightly Salted's public contracts. Rules only: no brand values, no implementation code.

## Packages

| Directory | Package | Notion Product | Release tag |
| --- | --- | --- | --- |
| `foundations/` | `@lightlysaltedhq/design-foundations` | Design System | `foundations-v*` |
| `salt-contract/` | `@lightlysaltedhq/salt-contract` (3.2.0-rc.1, unpublished; latest release 3.1.0) | Salt | `salt-contract-v*` |

Each package is versioned and released on its own. Its own CHANGELOG says what each part of a
version means.

## Plan and records

- **Plan of record:** Lightly Salted's Notion, by the package's Product (Design System or Salt).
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

## Delivery for both packages

Route `foundations/` to the Design System owner and `salt-contract/` to the Salt owner. The Salt Space coordinates Salt only. If the Design System owner is unclear, ask Ollie before starting a build. For each package, verify its own tag and published npm version separately using the table above. Neither tag releases the other package.

### Product orchestration

- Follow the global operating model and `coordinate-delivery` for ownership and handoffs. Only the designated product orchestrator writes shared Notion progress. Pass Studio-only execution, single-writer and no-merge limits to every worker, including nested agents.
- Raise dependencies, blockers, decisions and approval requests through the Salt Space for Salt and Puck for Design System.
- Before pushing or opening or updating a PR, verify the target and check automatic effects. Respect explicit holds and stricter project gates. Stop before any unapproved deployment, release, migration or other consequential action.
- After checks and required reviews, push to the task's own feature branch and open or update its matching PR without asking again. Link related PRs. Ask Ollie before opening a second PR for the same task in this repo. Never force-push or push product work directly to base, protected or release branches.
- Only Ollie merges, outside Amp. Never merge, enable auto-merge, queue or delegate merges. Tags, release publication, migrations and deployments each require specific approval.
- Recheck the plan on start, resume, handoff and changes to work, dependencies, reviews, delivery or direction. Keep active work and its build and delivery prerequisites eligible even without Rank or Priority. Put prerequisites before dependent work, preserve unrelated order and remove finished work from the active sequence without rewriting history. Refer cross-product dependencies to their owners. Keep a blocked primary Epic visible and continue only safe independent work within that outcome. Ask Ollie before switching away from it.
- Within authorised delivery, only the designated product orchestrator may make evidence-backed changes to unpinned Epic Rank within the product, Work Item Rank within its Epic or operational Work Item Priority. Where Work Item Rank is absent, use the existing plan. Priority reflects importance, never position.
- Preserve Ollie's explicit or uncertain choices, including values he may have cleared, and protect Epic Priority, assignments, ownership, scope, commitments, acceptance and links. Escalate conflicts and cycles. Assessments, planning and reviews only propose changes.
- Before writing order, reload `coordinate-delivery` and `notion-progress` and check the merged guidance on `main`. If any safeguards are missing or disagree, propose only. Reread values immediately before writing, record the smallest reversible change with evidence and before/after values, verify by readback and stop on drift or partial results. Report material moves to Ollie.
- For build requests, use `drive-build`. On handoff, confirm the receiving thread knows the owner, mode, boundary, holds and next permitted action before it acts. Only Drive may advance to another in-scope Epic after verification and replanning.

### Delivery lifecycle

- Use Backlog for retained work, To Do for selected ready work, In Progress when implementation starts, Blocked for a named prerequisite or decision, and In Review while review, release or verification remains.
- Verify the agreed acceptance criteria before Done. For release work, also verify that the tag contains the change and confirm any required publication, deployment, adoption and canary sign-off. A merge alone is insufficient.
- After each handoff, merge, tag or deployment, the orchestrator rereads Notion and verifies the evidence, including changes made elsewhere. Record each stage and remaining checks separately, say “CI not confirmed” when unavailable and read back each update.
- Follow `notion-progress`: move a Backlog, Discovery or Planned Epic to In progress when execution starts. Close it only when every required item is Done and the Epic's own criteria pass. Propose other transitions to Ollie, including returning dormant Epics to Backlog or reopening Done or Parked Epics. Do not apply them.
