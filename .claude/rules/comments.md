---
description: "Writing or changing a code comment."
---

- **Default to no comment.** Keep one only if removing it makes something
  ambiguous or dangerous. Never restate a name, a type or the line below, and
  never comment boilerplate.
- **Write one short sentence, with a subject and a verb, stating the one fact
  the code can't show.** Leave out what the code does and anything a reader can
  work out from that fact.
- **When you change code, update or delete the comments on it,** including any
  the code now says for itself.
- **File an issue instead of writing `// TODO`.**
- **Keep comments inside the file:** no issue numbers, spec names or URLs. They
  move while the comment stays.
- **Let a test's name say what it checks.** Comment only a fixture whose shape
  isn't obvious.

Bad:

```ts
// serverEtag too, or a pulled copy with a new ETag is ignored and the
// next push assumes a stale one.
```

Good:

```ts
// A pull can change only the ETag.
```
