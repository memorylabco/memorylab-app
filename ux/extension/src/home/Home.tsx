import { useState } from 'react';
import { Button } from 'webapp-v2/src/components/Button';
import { LogoIcon } from 'webapp-v2/src/components/icons';
import { IdeaIcon } from '../ideas/IdeaIcon';
import { KeyIdeas } from '../ideas/KeyIdeas';
import { forgetSaves } from '../saving/pending';
import { Saves, StoppedSaves } from '../saving/Saves';
import { useSaves } from '../saving/useSaves';
import { signOut } from '../session/session';
import { askToSignIn } from '../session/signIn';
import { useAccount } from '../session/useAccount';
import { WriteNote } from '../writing/WriteNote';
import { forgetRecent, remember } from './recent';
import { RecentNotes } from './RecentNotes';
import './Home.css';

export function Home() {
  const account = useAccount();
  const saves = useSaves(account?.id);
  const showsSave = saves.saving.length > 0 || saves.saved !== undefined;
  // The account they are found for.
  const [ideasFor, setIdeasFor] = useState<string | null>(null);
  // Left open, they would read another page as the same person signs in again.
  if (ideasFor !== null && ideasFor !== account?.id) setIdeasFor(null);
  const findingIdeas = ideasFor !== null;
  return (
    <>
      <header className="home-header">
        <LogoIcon className="home-logo" size={28} viewBox="-28 -11 156 156" strokeWidth="11" />
        <span className="home-name">Memory Lab</span>
        {account && (
          <a className="home-revise" href={`${import.meta.env.VITE_WEB_APP_URL}/revision`} target="_blank" rel="noreferrer">
            Revise
          </a>
        )}
      </header>
      <main className="home-main">
        {account === null && (
          <section className="home-signed-out">
            <h1>Sign up to remember what you save</h1>
            <p>Your notes go into your free account. Memory Lab asks you each one again, just before you’d forget it.</p>
            <Button variant="primary" size="lg" onClick={() => void askToSignIn()}>
              Sign up
            </Button>
            <button className="home-link" onClick={() => void askToSignIn()}>
              I already have an account: sign in
            </button>
          </section>
        )}
        {account && (
          <>
            {showsSave && <Saves account={account.id} saves={saves} />}
            <StoppedSaves stopped={saves.stopped} />
            {/* What is being written or picked stays while a save is shown. */}
            <div className="home-write" hidden={showsSave || findingIdeas}>
              <WriteNote key={account.id} account={account.id} onSaved={saves.show} />
              <button className="home-ideas" onClick={() => setIdeasFor(account.id)}>
                <IdeaIcon />
                <span>
                  <strong>Key ideas from this page</strong>
                  Up to 5, for you to pick from
                </span>
              </button>
              <RecentNotes account={account.id} />
              <p className="home-hint">Or select text on any page and right-click Save to Memory Lab.</p>
            </div>
            {findingIdeas && (
              <div className="home-write" hidden={showsSave}>
                <KeyIdeas account={account.id} onSaved={(notes) => void remember(account.id, ...notes)} onClose={() => setIdeasFor(null)} />
              </div>
            )}
          </>
        )}
        {account && (
          <footer className="home-account">
            <span className="home-email">{account.email || 'Signed in'}</span>
            <button
              className="home-link"
              onClick={() => {
                saves.close();
                void Promise.all([signOut(), forgetSaves(), forgetRecent()]);
              }}
            >
              Sign out
            </button>
          </footer>
        )}
      </main>
    </>
  );
}
