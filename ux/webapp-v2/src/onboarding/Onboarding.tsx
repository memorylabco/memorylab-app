import type { AiMode } from '@memorylab/core';
import type { OnboardingStep } from '@memorylab/storage';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Outlet, useNavigate } from 'react-router';

import { useAuth } from '../auth/AuthProvider';
import { AuthLayout, ErrorMessage } from '../auth/SignInParts';
import { Button } from '../components/Button';
import { CheckIcon, ConnectionsIcon, ReviseIcon, StudyAIIcon } from '../components/icons';
import { RadioGroup } from '../components/RadioGroup';
import { useStorage } from '../storage/StorageProvider';
import './Onboarding.css';

type Opened = { steps: OnboardingStep[]; notes: number; decks: number; mode: AiMode };
type State = { name: 'checking' } | { name: 'done' } | ({ name: 'showing' } & Opened);

/** Shows onboarding to an account that hasn't completed it, then opens Home. */
export function Onboarding() {
  const { user } = useAuth();
  return <OnboardingOf key={user?.id ?? ''} userId={user?.id ?? ''} />;
}

function OnboardingOf({ userId }: { userId: string }) {
  const storage = useStorage();
  const navigate = useNavigate();
  const [state, setState] = useState<State>({ name: 'checking' });

  useEffect(() => {
    let stopped = false;
    // Read once, as the steps would change while decks are made.
    const open = async (): Promise<State> => {
      if (await storage.read('onboardingCompleted', userId)) return { name: 'done' };
      const [{ steps, notes, decks }, mode] = await Promise.all([
        storage.read('onboardingSteps', userId),
        storage.read('onboardingMode', userId),
      ]);
      return { name: 'showing', steps, notes, decks, mode };
    };
    // Where storage can't be read, v2 opens without onboarding.
    open().then(
      (next) => !stopped && setState(next),
      () => !stopped && setState({ name: 'done' }),
    );
    return () => {
      stopped = true;
    };
  }, [storage, userId]);

  if (state.name === 'checking') return null;
  if (state.name === 'done') return <Outlet />;
  return (
    <Steps
      userId={userId}
      opened={state}
      finish={() => {
        navigate('/', { replace: true });
        setState({ name: 'done' });
      }}
    />
  );
}

function Steps({ userId, opened, finish }: { userId: string; opened: Opened; finish: () => void }) {
  const storage = useStorage();
  const { steps } = opened;
  const [index, setIndex] = useState(0);
  const [mode, setMode] = useState(opened.mode);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setFailed(false);
    try {
      await work();
    } catch {
      setFailed(true);
    }
    setBusy(false);
  };

  // Saves the step's choice, then moves on, completing onboarding after the last step.
  const moveOn = (save?: () => Promise<unknown>) =>
    run(async () => {
      await save?.();
      if (index < steps.length - 1) return setIndex(index + 1);
      await storage.write('completeOnboarding', userId);
      finish();
    });

  const skip = () =>
    run(async () => {
      await storage.write('skipOnboarding', userId);
      finish();
    });

  const step = steps[index];
  const error = failed && <ErrorMessage>Couldn’t save your choice. Try again.</ErrorMessage>;
  return (
    <div className="ob-web">
      <AuthLayout footer={false}>
        <div className="ob-web-top">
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
          <Mode mode={mode} pick={setMode} busy={busy} error={error} next={() => moveOn(() => storage.write('changeAiMode', userId, mode))} />
        )}
        {step === 'decks' && (
          <Decks
            busy={busy}
            error={error}
            create={(picked) => moveOn(() => storage.write('createOnboardingDecks', userId, picked))}
            later={() => moveOn()}
          />
        )}
      </AuthLayout>
    </div>
  );
}

type StepProps = { busy: boolean; error: ReactNode };

function Heading({ title, text }: { title: string; text: string }) {
  return (
    <div className="ob-web-heading">
      <h1>{title}</h1>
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
            text: 'Each note comes back just before you’d forget it, timed by FSRS. You recall it, explain it, or say how it connects to another.',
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

const subjects = ['Languages', 'Biology', 'Medicine', 'History', 'Law', 'Programming', 'Maths', 'Psychology', 'Economics', 'Music'];

function Decks({
  busy,
  error,
  create,
  later,
}: StepProps & { create: (picked: { id: string; subject: string }[]) => void; later: () => void }) {
  const [offered, setOffered] = useState(subjects);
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

  const add = (event: FormEvent) => {
    event.preventDefault();
    const subject = typed.trim();
    if (!subject) return;
    const there = offered.find((one) => one.toLowerCase() === subject.toLowerCase());
    if (!there) setOffered([subject, ...offered]);
    setPicked((before) => new Set(before).add(there ?? subject));
    setTyped('');
  };

  const idOf = (subject: string) => {
    if (!ids.current.has(subject)) ids.current.set(subject, crypto.randomUUID());
    return ids.current.get(subject)!;
  };

  const chosen = offered.filter((subject) => picked.has(subject));
  const count = chosen.length;
  return (
    <>
      <Heading title="What are you learning?" text="Each one becomes a deck for its notes. Pick a few, or add your own." />
      <div className="ob-chips" role="group" aria-label="Subjects">
        {offered.map((subject) => (
          <button
            key={subject}
            type="button"
            className="ob-chip"
            aria-pressed={picked.has(subject)}
            data-on={picked.has(subject) || undefined}
            disabled={busy}
            onClick={() => toggle(subject)}
          >
            {picked.has(subject) && <CheckIcon size={12} />}
            {subject}
          </button>
        ))}
      </div>
      <form className="ob-web-add" onSubmit={add}>
        <input
          className="ml-signin-input"
          aria-label="Add a subject"
          placeholder="Add your own, such as Organic chemistry"
          value={typed}
          disabled={busy}
          onChange={(event) => setTyped(event.target.value)}
        />
        <Button type="submit" size="lg" disabled={busy}>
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
          onClick={() => create(chosen.map((subject) => ({ id: idOf(subject), subject })))}
        >
          {count === 0 ? 'Create decks' : `Create ${counted(count, 'deck', 'decks')}`}
        </Button>
        <Button variant="ghost" size="lg" className="ob-web-wide" disabled={busy} onClick={later}>
          I’ll add decks later
        </Button>
      </div>
    </>
  );
}
