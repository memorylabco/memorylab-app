import { Button } from 'webapp-v2/src/components/Button';
import { LogoIcon } from 'webapp-v2/src/components/icons';
import { forgetSaves } from '../saving/pending';
import { Saves } from '../saving/Saves';
import { useSaves } from '../saving/useSaves';
import { signOut } from '../session/session';
import { askToSignIn } from '../session/signIn';
import { useAccount } from '../session/useAccount';
import './Home.css';

export function Home() {
  const account = useAccount();
  const saves = useSaves(account?.key);
  const showsSaves = saves.saving.length > 0 || saves.saved || saves.stopped.length > 0;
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
        {account && (showsSaves ? <Saves account={account.key} saves={saves} /> : <p className="home-hint">Select text on any page, then right-click it and choose Save to Memory Lab.</p>)}
        {account && (
          <footer className="home-account">
            <span className="home-email">{account.email || 'Signed in'}</span>
            <button className="home-link" onClick={() => void Promise.all([signOut(), forgetSaves()])}>
              Sign out
            </button>
          </footer>
        )}
      </main>
    </>
  );
}
