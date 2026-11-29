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
- **Run one file** with `npx vitest run --root ux/<webapp-v2|storage|core> <path>`,
  or `npm test --workspace=ux/mobileapp -- <path>` for the phone's Jest.
- **Keep tests that need the content API in `*.api.test.ts` or
  `emulator.browser.ts`,** reading its URL from `CONTENT_API_URL`. This
  repository's CI runs neither against an API.
- **Render the phone's app with `renderRouter` and `act` from
  `ux/mobileapp/src/test/router.ts`, not `expo-router/testing-library`.** It
  loads every screen on import, which the first test would otherwise do within
  its timeout.
- **Destroy every ProseMirror or TipTap editor a test creates.** ProseMirror
  flushes DOM changes on a timer, which can fire after jsdom is gone.
