import type { AiMode } from '@memorylab/core';
import type { OnboardingStep } from '@memorylab/storage';
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { createPath, Outlet, useLocation, useNavigate, type Location } from 'react-router';

import { useAuth } from '../auth/AuthProvider';
import { AuthLayout, ErrorMessage } from '../auth/SignInParts';
import { Button } from '../components/Button';
import { CheckIcon, ChevronLeftIcon, ConnectionsIcon, ReviseIcon, StudyAIIcon } from '../components/icons';
import { RadioGroup } from '../components/RadioGroup';
import { useScreenTitle } from '../frame/screenTitle';
import { useQuery, useStorage } from '../storage/StorageProvider';
import { useUnsavedText } from '../update/typedText';
import './Onboarding.css';

// Each step after the first has an entry of its own in the browser's history, at the address v2 opened with.
type StepState = { setupStep: number };
const stepAt = (location: Location) => (location.state as Partial<StepState> | null)?.setupStep ?? 0;

type Opened = { steps: OnboardingStep[]; notes: number; decks: number; mode: AiMode };

/** Shows onboarding to an account that hasn't completed it, then opens Home. */
export function Onboarding() {
  const { user } = useAuth();
  return <OnboardingOf key={user?.id ?? ''} userId={user?.id ?? ''} />;
}

function OnboardingOf({ userId }: { userId: string }) {
  const storage = useStorage();
  const navigate = useNavigate();
  const location = useLocation();
  const at = stepAt(location);
  // Read again after every write, so completing it in another tab or on another device closes it here.
  const completed = useQuery('onboardingCompleted', userId);
  const [opened, setOpened] = useState<Opened>();
  const [appOpen, setAppOpen] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [openHome, setOpenHome] = useState(false);
  // A reload keeps the browser's entry, so v2 can open on a later step's.
  const [started, setStarted] = useState(at === 0);
  const leaving = useRef<string>(undefined);
  const unfinished = completed.data === false;
  // Where storage can't be read, v2 opens without onboarding.
  const showApp = appOpen || (completed.data === true && !finishing) || (completed.error !== undefined && completed.data === undefined);

  useEffect(() => {
    if (showApp) setAppOpen(true);
  }, [showApp]);

  // Setup starts and ends on its first step's entry, so the browser's Back then leaves v2.
  useEffect(() => {
    if (at === 0) {
      leaving.current = undefined;
      setStarted(true);
    } else if ((showApp || !started) && leaving.current !== location.key) {
      leaving.current = location.key;
      navigate(-at);
    }
  }, [at, location.key, navigate, showApp, started]);

  useEffect(() => {
    if (!openHome || at > 0) return;
    if (createPath(location) === '/') setOpenHome(false);
    else navigate('/', { replace: true });
  }, [at, location, navigate, openHome]);

  useEffect(() => {
    if (!unfinished) return;
    let stopped = false;
    // Read once, as the steps would change while decks are made.
    Promise.all([storage.read('onboardingSteps', userId), storage.read('onboardingMode', userId)]).then(
      ([{ steps, notes, decks }, mode]) => !stopped && setOpened((before) => before ?? { steps, notes, decks, mode }),
      () => !stopped && setAppOpen(true),
    );
    return () => {
      stopped = true;
    };
  }, [storage, userId, unfinished]);

  if (openHome) return null;
  if (showApp) return <Outlet />;
  if (!opened) return null;
  return (
    <Steps
      userId={userId}
      opened={opened}
      at={started ? at : 0}
      openStep={(step) => {
        setStarted(true);
        navigate(createPath(location), { state: { setupStep: step } satisfies StepState });
      }}
      goBack={() => navigate(-1)}
      finishing={setFinishing}
      finish={() => {
        setOpenHome(true);
        setAppOpen(true);
      }}
    />
  );
}

type Failure = 'save' | 'finish';

function Steps({
  userId,
  opened,
  at,
  openStep,
  goBack,
  finishing,
  finish,
}: {
  userId: string;
  opened: Opened;
  at: number;
  openStep: (step: number) => void;
  goBack: () => void;
  finishing: (finishing: boolean) => void;
  finish: () => void;
}) {
  useScreenTitle('Setup');
  const storage = useStorage();
  const { steps } = opened;
  // A reload can find fewer steps than the entries ahead were made for.
  const index = Math.min(at, steps.length - 1);
  const [mode, setMode] = useState(opened.mode);
  const subjects = useSubjects();
  const [decksMade, setDecksMade] = useState(false);
  useUnsavedText(!decksMade && subjects.hasOwn);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<Failure>();
  const [failedAt, setFailedAt] = useState(index);
  if (failedAt !== index) {
    setFailedAt(index);
    setFailed(undefined);
  }
  // Counts the browser's moves as they happen, since a save can finish before React draws the step moved to.
  const moves = useRef(0);
  useEffect(() => {
    const onMove = () => void moves.current++;
    window.addEventListener('popstate', onMove);
    return () => window.removeEventListener('popstate', onMove);
  }, []);

  // Runs a step's work, saying whether its choice or completing onboarding failed.
  const run = async (work: (complete: (write: 'completeOnboarding' | 'skipOnboarding') => Promise<void>) => Promise<void>) => {
    setBusy(true);
    setFailed(undefined);
    let stage: Failure = 'save';
    const from = moves.current;
    const complete = async (write: 'completeOnboarding' | 'skipOnboarding') => {
      stage = 'finish';
      finishing(true);
      await storage.write(write, userId);
      finish();
    };
    try {
      await work(complete);
    } catch {
      if (moves.current === from) setFailed(stage);
      finishing(false);
    }
    setBusy(false);
  };

  // The browser's Forward leaves the mode's step without its Continue.
  const savedMode = useRef<AiMode>(undefined);
  const pastMode = index > steps.indexOf('mode');
  const saveMode = async () => {
    if (savedMode.current === mode) return;
    await storage.write('changeAiMode', userId, mode);
    savedMode.current = mode;
  };
  useEffect(() => {
    if (pastMode && savedMode.current !== mode) void run(saveMode);
  }, [pastMode]);

  // Saves the step's choice, then moves on, completing onboarding after the last step.
  const moveOn = (save?: () => Promise<unknown>) =>
    run(async (complete) => {
      const from = moves.current;
      if (pastMode) await saveMode();
      await save?.();
      // The browser's Back can leave the step while its choice is saved.
      if (moves.current !== from) return;
      if (index < steps.length - 1) return openStep(index + 1);
      await complete('completeOnboarding');
    });

  const skip = () => run((complete) => complete('skipOnboarding'));

  const page = useRef<HTMLDivElement>(null);
  const shown = useRef(index);
  // Before the step is drawn, so no key pressed on it is lost.
  useLayoutEffect(() => {
    if (shown.current === index) return;
    shown.current = index;
    page.current?.querySelector('h1')?.focus();
  }, [index]);

  const step = steps[index];
  const error = failed && (
    <ErrorMessage>{failed === 'save' ? 'Couldn’t save your choice. Try again.' : 'Couldn’t finish setup. Try again.'}</ErrorMessage>
  );
  return (
    <div ref={page} className="ob-web">
      <AuthLayout footer={false}>
        <div className="ob-web-top">
          {index > 0 && (
            <Button variant="ghost" size="sm" className="ob-web-back" disabled={busy} onClick={goBack}>
              <ChevronLeftIcon /> Back
            </Button>
          )}
          <span className="ob-dots" role="img" aria-label={`Step ${index + 1} of ${steps.length}`}>
            {steps.map((one, at) => (
              <span key={one} data-on={at <= index || undefined} />
            ))}
          </span>
          {step !== 'decks' && (
            <Button variant="ghost" size="sm" className="ob-web-skip" disabled={busy} onClick={skip}>
              Skip setup
            </Button>
          )}
        </div>
        {step === 'welcome' && <Welcome busy={busy} error={error} next={() => moveOn()} />}
        {step === 'whats-new' && <WhatsNew notes={opened.notes} decks={opened.decks} busy={busy} error={error} next={() => moveOn()} />}
        {step === 'mode' && (
          <Mode mode={mode} pick={setMode} busy={busy} error={error} next={() => moveOn(saveMode)} />
        )}
        {step === 'decks' && (
          <Decks
            subjects={subjects}
            busy={busy}
            made={decksMade}
            error={error}
            create={(picked) =>
              moveOn(async () => {
                await storage.write('createOnboardingDecks', userId, picked);
                setDecksMade(true);
              })
            }
            later={() => moveOn()}
          />
        )}
      </AuthLayout>
    </div>
  );
}

type StepProps = { busy: boolean; error: ReactNode };

function Heading({ title, text, onKeyDown }: { title: string; text: string; onKeyDown?: (event: KeyboardEvent) => void }) {
  return (
    <div className="ob-web-heading">
      <h1 tabIndex={-1} onKeyDown={onKeyDown}>
        {title}
      </h1>
      <p>{text}</p>
    </div>
  );
}

type Feature = { icon: ReactNode; title: string; text: string };

function Features({ items }: { items: Feature[] }) {
  return (
    <ul className="ob-web-features">
      {items.map((item) => (
        <li key={item.title}>
          <span className="ob-web-feature-icon">{item.icon}</span>
          <span>
            <strong>{item.title}</strong>
            <span>{item.text}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function Welcome({ busy, error, next }: StepProps & { next: () => void }) {
  return (
    <>
      <Heading
        title="Welcome to Memory Lab"
        text="Write down what you learn. Memory Lab connects it to what you know, and brings it back before you forget it."
      />
      <Features
        items={[
          {
            icon: <StudyAIIcon />,
            title: 'Capture in seconds',
            text: 'Write a note, or tell Study AI what you want to remember and it drafts the notes.',
          },
          {
            icon: <ConnectionsIcon />,
            title: 'Notes that connect themselves',
            text: 'AI links each note to related ones, so what you know grows into a graph. [[Links]] you add are your own.',
          },
          {
            icon: <ReviseIcon />,
            title: 'Revision that sticks',
            text: 'Each note comes back just before you’d forget it. You recall it, explain it, or say how it connects to another.',
          },
        ]}
      />
      {error}
      <Button variant="primary" size="lg" className="ob-web-wide" disabled={busy} onClick={next}>
        Get started
      </Button>
    </>
  );
}

const counted = (count: number, one: string, many: string) => `${count.toLocaleString('en')} ${count === 1 ? one : many}`;

function WhatsNew({ notes, decks, busy, error, next }: StepProps & { notes: number; decks: number; next: () => void }) {
  const had = counted(notes, 'note', 'notes') + (decks ? ` in ${counted(decks, 'deck', 'decks')}` : '');
  return (
    <>
      <Heading title="Welcome to the new Memory Lab" text={`Everything you had is here: ${had}, with their tags and pages.`} />
      <Features
        items={[
          {
            icon: <ConnectionsIcon />,
            title: 'Your notes connect themselves',
            text: 'AI connects each of your notes to related ones, so what you know grows into a graph. See it in Connections. [[Links]] you made stay as they are.',
          },
          {
            icon: <ReviseIcon />,
            title: 'Revision asks more',
            text: 'As well as your flashcards, it asks you to recall a note, explain it, or say how it connects to another. Your due dates stay as they were.',
          },
          {
            icon: <StudyAIIcon />,
            title: 'Study AI drafts notes for you',
            text: 'Tell it what you want to remember. Nothing is added to your notes until you save it.',
          },
        ]}
      />
      {error}
      <Button variant="primary" size="lg" className="ob-web-wide" disabled={busy} onClick={next}>
        Continue
      </Button>
    </>
  );
}

const title = 'How should AI file your new notes?';

const modes: { value: AiMode; label: string; text: string }[] = [
  { value: 'autopilot', label: 'Autopilot', text: 'AI files your new notes in a deck and tags them for you.' },
  { value: 'copilot', label: 'Copilot', text: 'AI suggests a deck and tags for your new notes, and asks before adding them.' },
];

function ModeExample({ mode }: { mode: AiMode }) {
  return (
    <span className="ob-preview" data-mode={mode}>
      <span className="ob-preview-row">
        <span className="ob-preview-note">Present subjunctive</span>
        {mode === 'autopilot' ? (
          <span className="ob-preview-done">
            <CheckIcon size={12} /> Filed
          </span>
        ) : (
          <>
            <span className="ob-preview-button" data-primary>
              Add
            </span>
            <span className="ob-preview-button">Change</span>
          </>
        )}
      </span>
      <span className="ob-preview-row">
        <span className="ob-preview-chip">Spanish verbs</span>
        <span className="ob-preview-chip">#grammar</span>
      </span>
    </span>
  );
}

function Mode({ mode, pick, busy, error, next }: StepProps & { mode: AiMode; pick: (mode: AiMode) => void; next: () => void }) {
  return (
    <>
      <Heading title={title} text="When you add a note, AI can choose its deck and add tags." />
      <div className="ob-web-modes">
        <RadioGroup
          label={<span className="ml-visually-hidden">{title}</span>}
          value={mode}
          disabled={busy}
          onValueChange={pick}
          options={modes.map(({ value, label, text }) => ({
            value,
            label,
            description: (
              <>
                <span>{text}</span>
                <ModeExample mode={value} />
              </>
            ),
          }))}
        />
      </div>
      <div className="ob-web-either">
        <ConnectionsIcon />
        <span>
          Either way, AI connects each new note to related ones, which is how your graph grows, and asks before merging two
          notes.
        </span>
      </div>
      {error}
      <div className="ob-web-actions">
        <Button variant="primary" size="lg" className="ob-web-wide" disabled={busy} onClick={next}>
          Continue
        </Button>
        <p className="ml-signin-hint">Your choice applies to notes you add from now on. You can change it in Settings at any time.</p>
      </div>
    </>
  );
}

const offeredSubjects = ['Languages', 'Biology', 'Medicine', 'History', 'Law', 'Programming', 'Maths', 'Psychology', 'Economics', 'Music'];

/** The subjects to pick from, the ones picked, and the one being typed, kept while other steps show. */
function useSubjects() {
  const [offered, setOffered] = useState(offeredSubjects);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [typed, setTyped] = useState('');
  // Kept across tries, so a deck made by a try that then failed isn't made again.
  const ids = useRef(new Map<string, string>());

  const toggle = (subject: string) =>
    setPicked((before) => {
      const after = new Set(before);
      if (!after.delete(subject)) after.add(subject);
      return after;
    });

  const own = typed.trim();
  const there = offered.find((one) => one.toLowerCase() === own.toLowerCase());
  const offeredWithTyped = own && !there ? [own, ...offered] : offered;
  const pickedWithTyped = own ? new Set(picked).add(there ?? own) : picked;

  const add = () => {
    setOffered(offeredWithTyped);
    setPicked(pickedWithTyped);
    setTyped('');
  };

  const idOf = (subject: string) => {
    if (!ids.current.has(subject)) ids.current.set(subject, crypto.randomUUID());
    return ids.current.get(subject)!;
  };

  /** Adds the subject still typed, and gives every one picked with its deck's id. */
  const choose = () => {
    add();
    return offeredWithTyped.filter((subject) => pickedWithTyped.has(subject)).map((subject) => ({ id: idOf(subject), subject }));
  };

  const hasOwn = offeredWithTyped.length > offeredSubjects.length;

  return { offered, hasOwn, picked, toggle, typed, setTyped, add, count: pickedWithTyped.size, choose };
}

function Decks({
  subjects,
  busy,
  made,
  error,
  create,
  later,
}: StepProps & {
  subjects: ReturnType<typeof useSubjects>;
  made: boolean;
  create: (picked: { id: string; subject: string }[]) => void;
  later: () => void;
}) {
  const { offered, picked, toggle, typed, setTyped, add, count, choose } = subjects;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (typed.trim()) add();
  };
  const own = useRef<HTMLInputElement>(null);
  // The heading has the focus as the step opens, and a subject typed at once still goes in its box.
  const typeInBox = (event: KeyboardEvent) => {
    if (event.key.length === 1 && event.key !== ' ' && !event.ctrlKey && !event.metaKey && !event.altKey) own.current?.focus();
  };
  // Once its decks are made, only finishing is left to try again.
  const locked = busy || made;
  return (
    <>
      <Heading
        title="What are you learning?"
        text="Each one becomes a deck for its notes. Pick a few, or add your own."
        onKeyDown={typeInBox}
      />
      <div className="ob-chips" role="group" aria-label="Subjects">
        {offered.map((subject) => (
          <button
            key={subject}
            type="button"
            className="ob-chip"
            aria-pressed={picked.has(subject)}
            data-on={picked.has(subject) || undefined}
            disabled={locked}
            onClick={() => toggle(subject)}
          >
            {picked.has(subject) && <CheckIcon size={12} />}
            {subject}
          </button>
        ))}
      </div>
      <form className="ob-web-add" onSubmit={submit}>
        <input
          ref={own}
          className="ml-signin-input"
          aria-label="Add a subject"
          placeholder="Add your own, such as Organic chemistry"
          value={typed}
          disabled={locked}
          onChange={(event) => setTyped(event.target.value)}
        />
        <Button type="submit" size="lg" disabled={locked}>
          Add
        </Button>
      </form>
      {error}
      <div className="ob-web-actions">
        <Button
          variant="primary"
          size="lg"
          className="ob-web-wide"
          disabled={busy || count === 0}
          onClick={() => create(choose())}
        >
          {count === 0 ? 'Create decks' : `Create ${counted(count, 'deck', 'decks')}`}
        </Button>
        <Button variant="ghost" size="lg" className="ob-web-wide" disabled={locked} onClick={later}>
          I’ll add decks later
        </Button>
      </div>
    </>
  );
}
