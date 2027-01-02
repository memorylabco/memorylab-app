import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from 'webapp-v2/src/components/Button';
import { CheckIcon, LogoIcon } from 'webapp-v2/src/components/icons';
import { useAgreed } from '../consent/agreement';
import { Consent } from '../consent/Consent';
import { useAccount } from '../session/useAccount';
import { PageLines, PanelPicture, PinPicture, MenuPicture } from './pictures';
import { watchPractice } from './practice';
import './Welcome.css';

/** The keys for saving a selection, as they are set in Chrome now, or none. */
function useShortcut() {
  const [shortcut, setShortcut] = useState('');
  useEffect(() => {
    void chrome.commands.getAll().then((commands) => setShortcut(commands.find(({ name }) => name === 'save-selection')?.shortcut ?? ''));
  }, []);
  return shortcut;
}

const Keys = ({ shortcut }: { shortcut: string }) =>
  shortcut.split('+').map((key, index) => (
    <Fragment key={key}>
      {index > 0 && ' '}
      <kbd>{key}</kbd>
    </Fragment>
  ));

const steps = ['Pin Memory Lab', 'Save what you select', 'Key ideas from a page', 'Write your own note'];
const end = steps.length;

/** The tour of the extension, which opens once it is installed and ends with signing up. */
export function Welcome() {
  const [step, setStep] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const go = (to: number) => {
    setStep(to);
    // Someone using a screen reader then hears the new step.
    setTimeout(() => heading.current?.focus());
  };
  return (
    <div className="tour">
      <header className="tour-header">
        <LogoIcon className="tour-logo" size={32} viewBox="-28 -11 156 156" strokeWidth="11" />
        <span className="tour-name">Memory Lab</span>
        {step < end && (
          <button className="tour-skip" onClick={() => go(end)}>
            Skip the tour
          </button>
        )}
      </header>
      <div className="tour-body">
        <nav className="tour-steps" aria-label="Tour steps">
          <ol>
            {steps.map((name, index) => (
              <li key={name} aria-current={index === step ? 'step' : undefined} data-done={index < step || undefined}>
                <span className="tour-dot">{index < step ? <CheckIcon size={14} /> : index + 1}</span>
                {name}
              </li>
            ))}
          </ol>
        </nav>
        <main className="tour-step">
          <h1 ref={heading} tabIndex={-1}>
            {steps[step] ?? 'You’re ready'}
          </h1>
          {[<Pin />, <Save />, <Ideas />, <Write />, <End />][step]}
        </main>
      </div>
      <footer className="tour-footer">
        <span>{step < end ? `Step ${step + 1} of ${end}` : 'You can open this tour again from “How it works” in the panel.'}</span>
        {step > 0 && (
          <Button size="lg" onClick={() => go(step - 1)}>
            Back
          </Button>
        )}
        {step < end && (
          <Button variant="accent" size="lg" onClick={() => go(step + 1)}>
            Next
          </Button>
        )}
      </footer>
    </div>
  );
}

const Lead = ({ children }: { children: ReactNode }) => <p className="tour-lead">{children}</p>;

function Pin() {
  return (
    <>
      <Lead>Keep it one click away.</Lead>
      <section className="tour-card tour-wide">
        <PinPicture />
        <p>Click the puzzle piece in Chrome’s toolbar, then the pin next to Memory Lab. Clicking its icon opens the side panel.</p>
      </section>
    </>
  );
}

function Save() {
  const shortcut = useShortcut();
  const [tried, setTried] = useState(false);
  useEffect(() => watchPractice(setTried), []);
  return (
    <>
      <Lead>Right-click anything you want to remember.</Lead>
      <div className="tour-row">
        <section className="tour-card">
          <h2>Try it: select this sentence, then right-click it</h2>
          <p className="tour-sentence">
            <mark>Octopuses have three hearts: two pump blood through the gills and one through the rest of the body.</mark>
          </p>
          {!tried && <MenuPicture />}
          <p className="tour-tried" role="status">
            {tried && 'That’s it. Your note is in the panel beside this page.'}
          </p>
          {shortcut && (
            <p>
              Or press <Keys shortcut={shortcut} />
            </p>
          )}
        </section>
        {!tried && (
          <PanelPicture label="The panel with the note Memory Lab writes, and a flashcard drafted for revision">
            <small>Practice: nothing is saved</small>
            <div className="tour-note">
              <strong>Octopuses have three hearts</strong>
              <span>Two pump blood through the gills; the third pumps it round the body.</span>
              <span className="tour-drafted">
                <b>Flashcard</b> drafted for revision
              </span>
            </div>
            <small>Memory Lab writes the note and an exercise, so it comes back when you’re about to forget it.</small>
          </PanelPicture>
        )}
      </div>
    </>
  );
}

function Ideas() {
  return (
    <>
      <Lead>For a whole article, let Memory Lab pick the ideas.</Lead>
      <div className="tour-row">
        <section className="tour-card">
          <PageLines title="How sleep helps you remember" />
          <p>A long article? Open the panel and click Key ideas from this page. Tick the ones worth remembering.</p>
        </section>
        <PanelPicture label="The panel with three key ideas from the page, two of them ticked to save">
          <b>Key ideas from this page</b>
          <div className="tour-ideas">
            <span data-ticked>Sleep replays the day</span>
            <span data-ticked>All-nighters cost learning</span>
            <span>Short naps help</span>
          </div>
          <span className="tour-button">Save 2 notes</span>
        </PanelPicture>
      </div>
    </>
  );
}

function Write() {
  return (
    <>
      <Lead>Start from what you select, in your own words.</Lead>
      <div className="tour-row">
        <section className="tour-card">
          <p className="tour-sentence" lang="zh">
            他的发言本来很好，最后那句是<mark>画蛇添足</mark>。
          </p>
          <p>With the panel open, what you select appears in the note. Add your own words, or write the card yourself; it’s kept exactly as you write it.</p>
        </section>
        <PanelPicture label="The panel with a note being written from the selected words">
          <b>Write a note</b>
          <small>Following what you select</small>
          <span className="tour-quote" lang="zh">
            <mark>画蛇添足</mark>
          </span>
          <span className="tour-field">Your own words (optional)</span>
          <span className="tour-button">Save</span>
        </PanelPicture>
      </div>
    </>
  );
}

function End() {
  const account = useAccount();
  const agreed = useAgreed();
  const shortcut = useShortcut();
  const ready = account && agreed;
  return (
    <>
      <Lead>{ready ? 'You’re signed in. Save your first note from any page.' : account ? 'One thing before you save.' : 'Sign up to save your own notes.'}</Lead>
      <section className="tour-card tour-wide">
        <ul className="tour-recap">
          <li>
            <CheckIcon size={14} />
            <span>
              Right-click{' '}
              {shortcut && (
                <>
                  or <Keys shortcut={shortcut} />{' '}
                </>
              )}
              saves what you select
            </span>
          </li>
          <li>
            <CheckIcon size={14} /> Key ideas from this page, for a whole article
          </li>
          <li>
            <CheckIcon size={14} /> Write your own note in the panel
          </li>
        </ul>
        {account !== undefined && agreed !== undefined && !ready && <Consent signedIn={!!account} />}
        {account === null && (
          <p className="tour-small">
            Opens Memory Lab in a new tab and connects the extension. Your notes come back for revision on the web and your phone.
          </p>
        )}
      </section>
    </>
  );
}
