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
- **Release the website and web app v2 with `deploy-production.yml`,** from the
  Actions tab, choosing the `website` or `webapp` target. `webapp-staging`
  deploys v2 to staging, built from `ux/webapp-v2/.env.staging`.
- **Fix a web app v2 release that added a migration with a newer release,**
  never by deploying one from before it: v2 refuses a database a later release
  has changed. Check with
  `git diff --stat <ref to deploy>..<live commit> -- ux/storage/drizzle`.
- **Stop a faulty service worker in v2 with `VITE_SERVICE_WORKER=off` in the
  environment's `.env` file, then a deploy.** A fixed one waits until every v2
  tab has closed, and removing `/sw.js` leaves browsers with the one they have.
