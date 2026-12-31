# Design boards

Pages that lay out screens side by side, for the owner to look at and refine before they are built. They use v2's
theme and components, and the phone's colours and type, so what is agreed is close to what ships. Nothing here is in
the app's build.

## Onboarding

What a person sees the first time they open v2, on the web and the phone: one flow for every account, new or from before
v2 (memorylabco/mono#439).

- `onboarding/copy.ts`: every new or changed line. Lines drawn as built today keep theirs inline in `web.tsx` and
  `phone.tsx`: W1 to W3, P1's heading and buttons, and Study AI under P10's prompt.
- `onboarding/screens.ts`: the screens, their order and the lanes of the flow.
- `onboarding/notes.ts`: the rules beside the screens, and the questions for the owner.
- `onboarding/web.tsx` and `onboarding/phone.tsx`: the drawings.
- `onboarding/screenshots/`: each screen as a PNG, `<id>-light.png` and `<id>-dark.png`, at twice the device's size.

## Website

Every page of the new www.memorylab.co for v2, at a computer's width and a phone's (memorylabco/mono#363). It is here and
not in `ux/website` because it draws with v2's own components. The live website is unchanged.

- `website/copy.ts`: every line on the pages.
- `website/screens.ts`: the pages, with their addresses.
- `website/notes.ts`: the rules above the pages, what the copy waits for, and the questions for the owner.
- `website/pages.tsx`, `parts.tsx` and `site.css`: the drawings.
- `website/demos.tsx`: v2's graph and revision session, running without its storage worker.
- `website/noteYear.ts`: the days and questions in "One note's first year", from the apps' own scheduler and rules.
- `website/library.ts`: the example notes behind the demos and the captures.
- `website/captures/`: the apps' real screens on those notes.
  - `web-*` are the web app's. `node design/website/capture.ts` saves them again, from its test harness.
  - `phone-*` are the phone app's screens drawn with react-native-web, which this repository doesn't install, so no script
    here saves them again. The built site should use captures from real phones.
- `website/screenshots/`: each page whole, as `<page>-<desktop|phone>-<light|dark>.jpg`.

## Running them

From `ux/webapp-v2`:

```bash
npx vite --config design/vite.config.ts --port 5191
```

- Onboarding is at `/`, and one screen alone at `/frame.html?screen=<id>&theme=<light|dark>`.
- The website is at `/website/`, and one page alone at `/website/frame.html?screen=<page>-<desktop|phone>&theme=<light|dark>`.

Changes show at once.

Saving the screenshots again, all of them or those whose board and id contain a part given:

```bash
node design/screenshots.ts
node design/screenshots.ts phone-mode web-decks
node design/screenshots.ts website/
```
