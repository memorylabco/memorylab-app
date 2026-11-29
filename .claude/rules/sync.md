---
description: "Touching sync: the sync client, the stored copy of each document, or v2's sync worker."
paths:
  - "ux/storage/src/sync*.ts"
  - "ux/storage/src/content.ts"
  - "ux/webapp-v2/src/sync/**"
  - "ux/core/src/sync*.ts"
---

`memorylabco/mono#10` is the full spec. The server's side of it lives with
the content API in `memorylabco/memorylab-api`.

- **Treat the checkpoint as opaque.** Send back exactly what the server sent.
  The server reads only `token`, where missing or null means "from the
  beginning".
- **Push the ETag of the copy last seen as `assumedMasterState`,** and no
  previous copy for a document the server has never sent. The server decides
  each conflict by that ETag and returns its own copy.
- **Resolve conflicts on the client: last write wins by `updatedAt`.** Keep
  the server copy's `serverEtag` on a local copy that wins, or the next push
  assumes a stale one.
- **Delete by setting `_deleted: true`.** Never remove a document.
- **Test the silent cases:** an edit uploaded late, two pushes racing, an old
  checkpoint.
