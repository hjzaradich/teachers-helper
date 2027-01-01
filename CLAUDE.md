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
- Work on the milestone branch the plan names. `main` only receives finished milestones, by merge.
- Push the branch after every task. Cloud containers are temporary, and work that is not pushed is lost.

## What needs the project owner

Already approved, no need to ask:

- Pushing the milestone branch and `mac-test/*` branches.
- Merging finished work to `main`: every task complete, the whole-branch review clean, and the Mac run green. Opening a pull request for it is fine too.
- Technical decisions. Make them, and record them in the ledger.

Only the project owner can do these, in GitHub. Say when one is needed and carry on with other work:

- Publishing a build, which means creating a release and its tag. The steps are in `docs/handoff.md` under "Publishing a build".
- Changing the repository's settings, and deleting a branch, tag or release.

Ask first, every time:

- A fork in the design that depends on what the teacher needs, a matter of taste, or a question you cannot answer yourself.
- A technical decision that costs some functionality. Say what the tradeoff is in plain language.
- Anything that costs money, such as an Apple developer account.
- Any change to the decisions in section 2 of the spec.

## GitHub from a cloud session

Checked on 2027-01-01 against this repository:

- Pushing a branch works, including `main` and `mac-test/*`.
- Pushing a tag, deleting a branch and writing through the GitHub API are refused. That is deliberate. Never work around a refusal, for example by having a workflow do the refused thing. Report it under "Waiting on the project owner" in `docs/handoff.md`.
- `gh` commands that use GraphQL fail: `gh repo view`, `gh release view`, `gh pr`. Read with REST instead, for example `gh api 'repos/{owner}/{repo}/releases/tags/v0.0.1'`. Runs, jobs, artifacts, releases and branches can all be read that way.
- Other repositories and their pages on github.com cannot be read.

## Working in a cloud session

- Node 22.22 or later. The first `npm ci` downloads Electron, about 100 MB.
- End-to-end tests drive the real app: `xvfb-run -a npm run e2e -- --trace off`. Electron gets `--no-sandbox` only when the session runs as root; the test fixture handles this.
- Playwright is pinned to the preinstalled version, 1.63.0. Never run `playwright install`.
- The Mac build cannot run here. Push a commit that changes code to a branch named `mac-test/<name>` to get one from GitHub's Mac machines (a push that brings only notes, or nothing new, starts no run), then run `scripts/wait-for-ci.sh mac-test/<name>`.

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
