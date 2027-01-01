# Teacher's Helper

A Mac app for one high-school biology teacher: rubric grading, quick student notes, conference sheets, a lab kit, and drafts from Claude that she approves. Electron, React and TypeScript. All data stays in one encrypted file on her Mac.

## Read first

- Design, which is binding: `docs/superpowers/specs/2027-01-01-teachers-helper-design.md`
- The four milestones: `docs/superpowers/plans/2027-01-01-build-plan.md`
- Status, and how the work is run: `docs/handoff.md`

## Rules that do not bend

1. **This repository is public.** No personal details about the teacher, her school, her students or the project owner go anywhere in it: code, docs, test data, commit messages, issues or release notes. Call her "the teacher".
2. **No real student data, ever.** Tests and samples use made-up students.
3. **The app makes no network connections.** No telemetry, update checks, or fonts and scripts from the internet.
4. **No student data goes to Claude in this build.** AI requests are files the teacher hands over herself, and the request builder cannot read student tables.
5. **No compiled add-ons,** so one build serves both Mac chip types.
6. **The spec decides.** Where a plan and the spec disagree, the spec wins. Where the spec is silent, choose and record the choice in the ledger.

## How work is done

- One plan per milestone, run with `superpowers:subagent-driven-development`: a fresh implementer per task, a fresh reviewer per task, and a whole-branch review at the end. Every task starts with a failing test.
- Work on the milestone branch the plan names. Do not commit to `main`.
- Push the branch after every task. Cloud containers are temporary, and work that is not pushed is lost.

## What needs the project owner

Already approved, no need to ask:

- Pushing the milestone branch and `mac-test/*` branches.
- Pre-release tags `v0.0.x`, which publish an install trial.

Ask first, every time:

- Merging to `main`, and release tags `v0.1.0` and later.
- Opening a pull request.
- Anything that costs money (such as an Apple developer account), changes the repository's settings or visibility, or deletes a branch, tag or release.
- Any change to the decisions in section 2 of the spec.

## Working in a cloud session

- Node 22.12 or later. The first `npm ci` downloads Electron, about 100 MB.
- End-to-end tests drive the real app: `xvfb-run -a npm run e2e -- --trace off`. Electron gets `--no-sandbox` only when the session runs as root; the test fixture handles this.
- Playwright is pinned to the preinstalled version, 1.63.0. Never run `playwright install`.
- The Mac build cannot run here. Push any commit to a branch named `mac-test/<name>` to get one from GitHub's Mac machines.

## Commands

The first two exist once Task 1 of Milestone 0 lands, the third once Task 2 does:

```bash
npm run lint && npm run typecheck && npm test
```

```bash
xvfb-run -a npm run e2e -- --trace off
```

```bash
npm run dist:dir && TH_APP_PATH=dist/linux-unpacked/teachers-helper xvfb-run -a npm run e2e:packaged -- --trace off
```
