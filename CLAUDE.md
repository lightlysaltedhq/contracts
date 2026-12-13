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

- Only the designated product orchestrator writes shared Notion progress. On start or resume, check the latest request and live record for the owner, outcome, evidence and next decision. Transfer ownership explicitly. If unclear, investigate and report without writing.
- Give every worker, including nested agents, a brief with the role, outcome, source, scope, permissions, acceptance checks, stopping point and return route. Pass on the single-writer and no-merge rules. Builders and reviewers return revisions, checks, gaps and remaining work to the orchestrator.
- The Space coordinates dependencies and raises blockers, decisions, approval requests and unexpected failures. Leave direction, Rank, Priority, ownership and Epic links to Ollie.
- Push checked, in-scope work to the task's own feature branch without asking again. Respect explicit holds and stricter local restrictions. Never force-push or push product work directly to a base, protected or release branch.
- Only Ollie merges, outside Amp. No Amp agent may merge, enable auto-merge, queue a merge or delegate merging. Get specific approval for each PR creation, tag, publication, migration and deployment.
- Focus on one primary outcome. Follow explicit assignments; otherwise finish active work, then select ready work by open Epic Rank (lowest first) and Work Item Priority. Take prerequisites blocking another product first. Independent fixes and release checks can run alongside the main outcome. Use `next-work-units` for batches or plans.

### Delivery lifecycle

- Use Backlog for retained work, To Do for selected ready work, In Progress when implementation starts, Blocked for a named prerequisite or decision, and In Review while review, release or verification remains.
- A merge alone never closes release work. Before Done, verify that the release tag contains the change, all acceptance checks pass and any required publication, deployment and canary sign-off are confirmed.
- After each handoff, merge, tag or deployment, the orchestrator rereads Notion and verifies the evidence, including changes made elsewhere. Record each stage and remaining checks separately, say “CI not confirmed” when unavailable and read back each update.
- Move a Backlog Epic to In progress when work starts. Return dormant scope with only Backlog follow-ups to Backlog. Close only when all required items and the Epic's own acceptance criteria are met. Ask before reopening Done or Parked Epics.
