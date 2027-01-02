import { useEffect, useState } from 'react';
import { LogoIcon } from 'webapp-v2/src/components/icons';
import { forgetAgreement, useAgreed } from '../consent/agreement';
import { Consent } from '../consent/Consent';
import { IdeaIcon } from '../ideas/IdeaIcon';
import { KeyIdeas } from '../ideas/KeyIdeas';
import { forgetSaves } from '../saving/pending';
import { Saves, StoppedSaves } from '../saving/Saves';
import { useSaves } from '../saving/useSaves';
import { signOut } from '../session/session';
import { askToSignIn } from '../session/signIn';
import { useAccount } from '../session/useAccount';
import { askAgain, usePutOffBy } from '../v1Leftovers/putOff';
import { V1Notes } from '../v1Leftovers/V1Notes';
import { openWelcome, watchPractice } from '../welcome/practice';
import { PracticeNote } from '../welcome/PracticeNote';
import { WriteNote } from '../writing/WriteNote';
import { forgetRecent, remember } from './recent';
import { RecentNotes } from './RecentNotes';
import { SignedOut } from './SignedOut';
import './Home.css';

export function Home() {
  const account = useAccount();
  const agreed = useAgreed();
  // Nothing is sent before the person agrees.
  const saves = useSaves(agreed ? account?.id : undefined);
  const [practice, setPractice] = useState(false);
  useEffect(() => watchPractice(setPractice), []);
  const showsSave = saves.saving.length > 0 || saves.saved !== undefined;
  // The account they are found for.
  const [ideasFor, setIdeasFor] = useState<string | null>(null);
  // Left open, they would read another page as the same person signs in again.
  if (ideasFor !== null && ideasFor !== account?.id) setIdeasFor(null);
  const findingIdeas = ideasFor !== null;
  const putOffBy = usePutOffBy();
  const leave = () => {
    saves.close();
    return Promise.all([signOut(), forgetSaves(), forgetRecent(), forgetAgreement(), askAgain()]);
  };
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
        {practice && <PracticeNote />}
        {account === null && <SignedOut saves={saves} />}
        {account && agreed === false && (
          <section className="home-card">
            <h1>Before you save</h1>
            <Consent signedIn />
          </section>
        )}
        {account && agreed && (
          <>
            <V1Notes key={account.id} account={account} putOffBy={putOffBy} onSignInElsewhere={() => void leave().then(() => askToSignIn({ another: true }))} />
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
        {account && agreed && putOffBy === account.id && (
          <button className="home-link" onClick={() => void askAgain()}>
            Notes from the old Memory Lab
          </button>
        )}
        <footer className="home-account">
          {account && <span className="home-email">{account.email || 'Signed in'}</span>}
          <button className="home-link" onClick={openWelcome}>
            How it works
          </button>
          {account && (
            <button className="home-link" onClick={() => void leave()}>
              Sign out
            </button>
          )}
        </footer>
      </main>
    </>
  );
}
