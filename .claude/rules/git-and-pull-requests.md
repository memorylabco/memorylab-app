---
description: "Creating a branch, committing, opening a pull request, or deploying."
---

- **Name branches `<area>/<issue>-<short-name>`,** such as
  `sync/15-token-checkpoint`, with the issue's number in `memorylabco/mono`.
- **Remove a worktree and its branch once its pull request merges.**
- **Prefix commits with the kind of change** (`feat`, `fix`, `test`, `ci`,
  `docs`, `chore`), adding a scope where it helps: `fix(storage): …`.
- **Leave out `Co-Authored-By` trailers, "generated with" lines and session
  links,** in commits and pull request bodies.
- **Write the pull request body with the `writing-pull-requests` skill,** and
  close its issue with `Closes memorylabco/mono#<n>`.
- **Get every pull request check green.**
- **Work squiz's review until nothing is open.** Fix what applies, answer each
  thread with `squiz reply <id> <text>`, push, and run `squiz review <number>`
  again.
- **Release the website with `deploy-production.yml`,** from the Actions tab.
