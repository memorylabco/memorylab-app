import { Button } from 'webapp-v2/src/components/Button';
import { Consent } from '../consent/Consent';
import { endSave } from '../saving/pending';
import { Quote } from '../saving/Quote';
import { StoppedSaves } from '../saving/Saves';
import type { useSaves } from '../saving/useSaves';
import { KeepV1Notes } from '../v1Leftovers/V1Notes';

/** Asks someone to sign in, and shows what they saved meanwhile, which waits until they have. */
export function SignedOut({ saves: { saving, stopped } }: { saves: ReturnType<typeof useSaves> }) {
  return (
    <>
      {saving.toReversed().map(({ id, page }) => (
        <section key={id} className="saved-note" aria-label="Not saved yet">
          <Quote text={page.selection} />
          <p className="saved-hint">Keep this panel open while you sign in, and it’s saved right after. Closing Chrome loses it.</p>
          <Button size="sm" onClick={() => void endSave(id)}>
            Dismiss
          </Button>
        </section>
      ))}
      <StoppedSaves stopped={stopped} />
      <KeepV1Notes />
      <section className="home-card">
        <h1>{saving.length > 0 ? 'Sign up or sign in to save this' : 'Sign up to remember what you save'}</h1>
        <p>Your notes go into your free account. Memory Lab asks you each one again, just before you’d forget it.</p>
        <Consent signedIn={false} />
      </section>
    </>
  );
}
