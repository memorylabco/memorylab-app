---
description: "Writing or running tests in ux/."
paths:
  - "**/*.test.{js,jsx,ts,tsx}"
  - "**/*.browser.ts"
  - "**/vitest.*"
  - "ux/mobileapp/jest.*"
  - ".github/workflows/ci.yml"
---

- **Load the `writing-tests` skill before writing or changing a test.**
- **Put the command and each new test's first failure in the pull request.**
- **Put tests next to the code,** as `<name>.test.{ts,tsx}`.
- **Run one file** with `npm test --workspace=ux/<name> -- <path>`, giving the
  path from the workspace's folder, such as `src/auth/SignIn.test.tsx`. Don't
  use `npx vitest` from the repository's root: it runs the root's version, not
  the workspace's.
- **Keep tests that need the content API in `*.api.test.ts` or
  `emulator.browser.ts`,** reading its URL from `CONTENT_API_URL`. This
  repository's CI runs neither against an API.
- **Render the phone's app with `renderRouter` and `act` from
  `ux/mobileapp/src/test/router.ts`, not `expo-router/testing-library`.** It
  loads every screen on import, which the first test would otherwise do within
  its timeout.
- **Treat a test that CI's WebKit passed only when tried again as our fault,**
  unless its first error or trace says `Page crashed`. A closed page or a
  timeout isn't enough: our own races give the same errors. Clear it with 100
  repeats on CI with `--retries=0`, beside the same steps without the change.
- **Destroy every ProseMirror or TipTap editor a test creates.** ProseMirror
  flushes DOM changes on a timer, which can fire after jsdom is gone.
