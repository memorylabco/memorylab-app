# Working in this repository

This repository holds Memory Lab's web app v2 (`ux/webapp-v2`), the Chrome
extension (`ux/extension`), the phone app (`ux/mobileapp`), the storage and the
Study AI agent the web and phone apps use (`ux/storage`, `ux/agent`), `ux/core`
and the website (`ux/website`). The content API is in `memorylabco/memorylab-api`.

## Rules

- **Before changing code, read the rules in `.claude/rules/` that apply to your
  task.** Claude Code loads them itself. Other agents list them with
  `grep -H '^description' .claude/rules/*.md`.
- **Change behaviour red, green, refactor** (the `writing-tests` skill). Commit
  the failing tests before the fix, so the pull request shows them failing. A
  change that alters no behaviour, such as docs, a rename or a test's name,
  needs no new test.
- **Write or edit a rule with the `writing-rules` skill.** Give a new rule file
  a quoted `description` and, if it covers one area of code, `paths`. An
  unquoted colon breaks the YAML, and the rule then loads everywhere.

## Issues

- **File and read issues in `memorylabco/mono`.** This repository has none:
  pass `-R memorylabco/mono` to every `gh issue` command, as in
  `gh issue view 346 -R memorylabco/mono`.
- **Close an issue from a pull request with `Closes memorylabco/mono#<n>`.**

## Skills

Load the skill that matches the job from https://github.com/jacygao/skills:

- `writing-issues`: before `gh issue create -R memorylabco/mono`
- `writing-pull-requests`: before `gh pr create`
- `writing-rules`: before writing or editing `.claude/rules/`, `AGENTS.md` or
  `CLAUDE.md`
- `writing-tests`: before writing or changing a test
- `writing-notes`: before writing or editing a note in `docs/notes/`
- `working-issues`: before dispatching implementation to subagents
- `triaging-issues`: before triaging issues or planning a release
- `cutting-releases`: before cutting a release

Without the `skills` plugin, read one with
`gh api repos/jacygao/skills/contents/skills/<name>/SKILL.md -q .content | base64 -d`.

## Checks

Run the CI jobs your change needs before opening a pull request.
`.github/scripts/ci-areas.sh` decides which those are.

```bash
npm ci

# Web app v2
npm run typecheck --workspace=ux/webapp-v2
npm test --workspace=ux/webapp-v2
npx playwright install --with-deps chromium firefox webkit
npm run test:browser --workspace=ux/webapp-v2
npm run build --workspace=ux/webapp-v2

# Chrome extension: test:browser builds it, and dist/ loads unpacked in Chrome
npm run typecheck --workspace=ux/extension
npm test --workspace=ux/extension
npm run test:browser --workspace=ux/extension

# Mobile app
npm run typecheck --workspace=ux/storage
npm run db:check --workspace=ux/storage
npm test --workspace=ux/storage
npm run typecheck --workspace=ux/agent
npm test --workspace=ux/agent
npm run test:hermes --workspace=ux/agent   # macOS only
npm run typecheck --workspace=ux/mobileapp
npm test --workspace=ux/mobileapp
npm run export --workspace=ux/mobileapp

# Core and website
npm run typecheck --workspace=ux/core
npm test --workspace=ux/core
npm test --workspace=ux/website   # builds it first
```

- **Run the sync tests against the content API's sync test host,** started
  from `memorylabco/memorylab-api` on the Cosmos DB emulator. This
  repository's CI doesn't run them:

  ```bash
  CONTENT_API_URL=http://localhost:5080/api npm run test:api --workspace=ux/storage
  CONTENT_API_URL=http://localhost:5080/api npm run test:browser --workspace=ux/webapp-v2 -- --project=chromium emulator.browser.ts
  ```

- **Open the phone app and ask Study AI for a note** with the `Phone app opens`
  workflow, which runs nightly: `gh workflow run phone-app.yml --ref <branch>`.
  Run it for a change to the phone's native packages, sign-in or keyboard.

- **Run only the test files your change touches while other agents run
  theirs.** Suites running in parallel fail the timing-sensitive tests.

## Traps

- **Verify changes locally against the emulator,** never on the old test sites
  (test-app.memorylab.co, test.memorylab.co). They run on production's
  database.
- **Treat `ux/website/src/v1/`, `ux/mobileapp/editor-web/extensions/` and
  `ux/webapp-v2/src/auth/__fixtures__/auth-bridge.js` as this repository's
  own code.** They are copies of v1's and the extension's, whose originals in
  `memorylabco/mono` are not kept in step with them.

## Running agents here

- **Give each issue its own worktree, branch and pull request.** Dispatch
  subagents with `isolation: "worktree"`, and keep the primary checkout on
  `main`.
- **As a factory coder, merge your own pull request with the factory's merge
  script,** once a fresh reviewer has cleared its latest commit. The PM session
  merges only those with an apply step or that it wrote. No other session or
  subagent merges.
- **Never deploy, publish or delete cloud resources** without the owner's
  approval for that specific action.
- **Say what you couldn't verify,** in your report or the pull request.
