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

## Running it

From `ux/webapp-v2`:

```bash
npx vite --config design/vite.config.ts --port 5191
```

The board is at `/`, and one screen alone at `/frame.html?screen=<id>&theme=<light|dark>`. Changes show at once.

Saving the screenshots again, all of them or those whose id contains a part given:

```bash
node design/screenshots.ts
node design/screenshots.ts phone-mode web-decks
```
