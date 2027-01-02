import { settledStages, type SettledCounts } from '@memorylab/core';
import type { CSSProperties, ReactNode, SVGProps } from 'react';
import { Link } from 'react-router';

import { useAi } from '../ai/useAi';
import { useAuth } from '../auth/AuthProvider';
import { CheckIcon } from '../components/icons';
import { NewNoteLink } from '../notes/NewNoteLink';
import { useQuery } from '../storage/StorageProvider';
import { plural, readHome, soonDays, hardSessions, type Home as HomeData } from './homeData';
import { useToday } from '../revision/useToday';
import './Home.css';

function Icon({ size = 18, children, ...props }: SVGProps<SVGSVGElement> & { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

const ArrowIcon = (props: { size?: number }) => (
  <Icon {...props}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </Icon>
);

const swatch = (color: string | undefined): CSSProperties | undefined => (color ? { background: color } : undefined);

// Revise's session rates and reschedules exactly these notes, in this order, even those not due.
const practiseLink = (noteIds: string[]) => `/revision/session?notes=${noteIds.map(encodeURIComponent).join(',')}`;

const ungroupedLink = '/notes?filter=ungrouped';

export function Home() {
  const { user } = useAuth();
  const userId = user?.id ?? '';
  const { today: now } = useToday();
  const dueToday = useQuery('notesDueToday', userId, now);
  const dueSoon = useQuery('notesDueWithin', userId, soonDays, now);
  const notes = useQuery('allNotes', userId);
  const decks = useQuery('decks', userId);
  const archivedDecks = useQuery('archivedDecks', userId);
  const topics = useQuery('topics', userId);
  const reviews = useQuery('reviews', userId);
  const reviewDates = useQuery('reviewDates', userId);

  const queries = [dueToday, dueSoon, notes, decks, archivedDecks, topics, reviews, reviewDates];
  const failed = queries.find((query) => query.error)?.error;
  const loaded = queries.every((query) => query.data !== undefined);
  if (!loaded) {
    return <div className="home">{failed ? <ReadFailed error={failed} stale={false} /> : null}</div>;
  }

  const home = readHome({
    now,
    dueToday: dueToday.data!,
    dueSoon: dueSoon.data!,
    notes: notes.data!,
    decks: decks.data!,
    archivedDecks: archivedDecks.data!,
    topics: topics.data!,
    reviews: reviews.data!,
    reviewDates: reviewDates.data!,
  });

  return (
    <div className="home">
      {failed && <ReadFailed error={failed} stale />}
      <div className="home-welcome">
        <span className="home-date">{home.date}</span>
        <h1>{home.greeting}</h1>
      </div>
      <div className="home-row">
        <TodaysRevision home={home} />
        <ThisWeek week={home.week} />
      </div>
      <UpNext home={home} />
      <YourNotes settled={home.settled} count={home.noteCount} />
      <div className="home-row">
        <RecentlyCaptured recent={home.recent} />
        <FoundHard hard={home.hard} />
      </div>
    </div>
  );
}

function ReadFailed({ error, stale }: { error: Error; stale: boolean }) {
  return (
    <p role="alert" className="home-error">
      {stale
        ? 'Home couldn’t read your notes again, so what it shows may be out of date.'
        : 'Home couldn’t read your notes.'}{' '}
      {error.message}
    </p>
  );
}

function Section({
  id,
  title,
  className,
  children,
}: {
  id: string;
  title: string;
  className: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className={className}>
      <h2 id={id}>{title}</h2>
      {children}
    </section>
  );
}

function TodaysRevision({ home }: { home: HomeData }) {
  const noNotes = home.noteCount === 0;
  const caughtUp = home.due === 0;
  return (
    <section aria-labelledby="home-revision" className="home-revision">
      <div className="home-revision-top">
        <div className="home-revision-text">
          <h2 id="home-revision">Today’s revision</h2>
          {noNotes ? (
            <div className="home-caught-up-text">
              <span className="home-caught-up-title">Write your first note</span>
              <span>Memory Lab brings each note back for you to revise, just before you’d forget it.</span>
            </div>
          ) : caughtUp ? (
            <div className="home-caught-up">
              <span className="home-caught-up-mark">
                <CheckIcon size={34} />
              </span>
              <span className="home-caught-up-text">
                <span className="home-caught-up-title">All caught up</span>
                <span>{plural(home.revisedToday, 'note')} revised today</span>
              </span>
            </div>
          ) : (
            <p className="home-due">
              <strong>{home.due}</strong> <span>{home.due === 1 ? 'note due' : 'notes due'}</span>
              <span className="home-due-decks">
                {home.dueDecks > 0 ? plural(home.dueDecks, 'deck') : 'Not in a deck'}
              </span>
            </p>
          )}
        </div>
        {noNotes ? (
          <NewNoteLink className="home-start">
            <span>Write a note</span>
            <ArrowIcon />
          </NewNoteLink>
        ) : caughtUp ? (
          home.nextDue && (
            <p className="home-next">
              Next: {plural(home.nextDue.count, 'note')} due {home.nextDue.when}
            </p>
          )
        ) : (
          <Link to="/revision" className="home-start">
            <span>Start revision</span>
            <ArrowIcon />
          </Link>
        )}
      </div>
      {!caughtUp && (
        <div className="home-due-decks-chart">
          <div
            role="img"
            aria-label={`Due by deck: ${home.dueSlices.map((slice) => `${slice.title} ${slice.due}`).join(', ')}`}
            className="home-due-bar"
          >
            {home.dueSlices.map((slice) => (
              <span key={slice.key} style={{ flexGrow: slice.due, ...swatch(slice.color) }} />
            ))}
          </div>
          <div className="home-due-legend" aria-hidden="true">
            {home.dueSlices.map((slice) => (
              <span key={slice.key}>
                <span className="home-due-dot" style={swatch(slice.color)} />
                <span className="home-ellipsis">{slice.title}</span>
                <strong>{slice.due}</strong>
              </span>
            ))}
          </div>
        </div>
      )}
      <Streak home={home} />
    </section>
  );
}

function streakHint({ streak, due, noteCount, nextDue }: HomeData) {
  const next = streak.days + 1;
  if (streak.reviewedToday) return `Come back tomorrow to make it ${next}`;
  if (streak.days > 0) return `Revise today to make it ${next}`;
  if (due > 0) return 'Revise today to start a streak';
  if (noteCount === 0) return 'It starts the first day you revise';
  if (!nextDue) return 'No notes are coming up';
  const notes = `${streak.everReviewed ? 'next' : 'first'} ${nextDue.count === 1 ? 'note is' : 'notes are'}`;
  return `Your ${notes} due ${nextDue.when}`;
}

function Streak({ home }: { home: HomeData }) {
  const { streak } = home;
  return (
    <div className="home-streak">
      <div className="home-streak-top">
        <span className="home-streak-label">
          <Icon size={16}>
            <path d="M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-3 2-4 2-6 1 1 2 2 2 3 1-2 1-5 1-7z" />
          </Icon>
          <span>{streak.days > 0 ? `${streak.days}-day streak` : 'No streak yet'}</span>
        </span>
        <span>{streakHint(home)}</span>
      </div>
      <ol className="home-streak-days" aria-label="Last week and this week">
        {streak.twoWeeks.map((day) => (
          <li
            key={day.date}
            aria-label={[day.label, day.today && 'today', day.reviewed && 'revised'].filter(Boolean).join(', ')}
            data-today={day.today || undefined}
          >
            <span
              className="home-streak-dot"
              data-reviewed={day.reviewed || undefined}
              data-future={day.future || undefined}
            >
              {day.reviewed && <CheckIcon size={14} />}
            </span>
            <span aria-hidden="true">{day.label[0]}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function ThisWeek({ week }: { week: HomeData['week'] }) {
  const highest = Math.max(1, ...week.days.map((day) => day.count));
  const sofar = week.days.filter((day) => !day.future);
  return (
    <section aria-labelledby="home-week" className="home-card home-week">
      <div className="home-week-top">
        <h2 id="home-week">This week</h2>
        <span>{week.range}</span>
      </div>
      <div className="home-stats">
        <p className="home-stat">
          <strong>{week.captured}</strong> <span>Notes captured</span>
        </p>
        <p className="home-stat">
          <strong>{week.revised}</strong> <span>Notes revised</span>
        </p>
      </div>
      <div className="home-bars-block">
        <span className="home-overline">Notes revised per day</span>
        <div
          role="img"
          aria-label={`Notes revised per day this week: ${sofar.map((day) => `${day.name} ${day.count}`).join(', ')} so far`}
          className="home-bars"
        >
          {week.days.map((day) => (
            <div
              key={day.name}
              className="home-bar"
              data-today={day.today || undefined}
              data-future={day.future || undefined}
            >
              <span className="home-bar-value">{day.future ? '' : day.count}</span>
              <div
                className="home-bar-fill"
                style={{ height: day.future ? undefined : `${Math.round((day.count / highest) * 64)}px` }}
              />
              <span className="home-bar-label">{day.name[0]}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function UpNext({ home }: { home: HomeData }) {
  const ai = useAi();
  return (
    <Section id="home-up-next" title="Up next" className="home-up-next">
      {home.upNext.length > 0 ? (
        <div className="home-decks">
          {home.upNext.map((deck) => (
            <Link key={deck.id} to={`/decks/${encodeURIComponent(deck.id)}`} className="home-deck">
              <span className="home-deck-swatch" style={swatch(deck.color)} />
              <span className="home-deck-text">
                <span className="home-deck-title home-two-lines">{deck.title}</span>
                <span className="home-muted home-ellipsis">{deck.meta}</span>
              </span>
              <span className={deck.due > 0 ? 'home-deck-due' : 'home-muted'}>{deck.when}</span>
            </Link>
          ))}
        </div>
      ) : (
        <p className="home-muted">No deck is due this week.</p>
      )}
      {home.ungrouped > 0 && (
        <Link to={ungroupedLink} className="home-ungrouped">
          <span className="home-ungrouped-icon">
            <Icon size={20} strokeWidth="2">
              <path d="M4 13h4l2 3h4l2-3h4" />
              <path d="M5.5 5h13L20 13v6H4v-6z" />
            </Icon>
          </span>
          <span className="home-ungrouped-text">
            <span className="home-deck-title">
              {home.ungrouped === 1 ? '1 note isn’t in a deck yet' : `${home.ungrouped} notes aren’t in a deck yet`}
            </span>
            <span className="home-muted">{ai === 'off' ? 'Pick a deck for each one.' : 'Study AI suggests a deck for each one.'}</span>
          </span>
          <span className="home-ungrouped-action">
            Sort them
            <ArrowIcon size={14} />
          </span>
        </Link>
      )}
    </Section>
  );
}

function donutStyle(settled: SettledCounts, count: number): CSSProperties {
  let start = 0;
  const stops = settledStages.map(({ key }) => {
    const end = count ? start + (settled[key] / count) * 100 : start;
    const stop = `var(--color-chart-${key}) ${start}% ${end}%`;
    start = end;
    return stop;
  });
  return { background: count ? `conic-gradient(${stops.join(', ')})` : undefined };
}

function YourNotes({ settled, count }: { settled: SettledCounts; count: number }) {
  const label = `${plural(count, 'note')}: ${settled.new} new, ${settled.learning} learning, ${settled.young} young and ${settled.mature} mature`;
  return (
    <section aria-labelledby="home-notes" className="home-card home-notes">
      <div role="img" aria-label={label} className="home-donut" style={donutStyle(settled, count)}>
        <span className="home-donut-hole">
          <strong>{count}</strong>
          <span>{count === 1 ? 'note' : 'notes'}</span>
        </span>
      </div>
      <div className="home-notes-text">
        <div>
          <h2 id="home-notes">Your notes</h2>
          <span className="home-muted">How firmly each note has settled, from new to mature.</span>
        </div>
        <div className="home-buckets" aria-hidden="true">
          {settledStages.map(({ key, name, detail }) => (
            <div key={key} className="home-bucket">
              <span className="home-bucket-name">
                <span className="home-bucket-swatch" data-bucket={key} />
                {name}
                <strong>{settled[key]}</strong>
              </span>
              <span className="home-muted">{detail}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function RecentlyCaptured({ recent }: { recent: HomeData['recent'] }) {
  return (
    <section aria-labelledby="home-recent" className="home-recent">
      <h2 id="home-recent">Recently captured</h2>
      <div className="home-list">
        {recent.length > 0 ? (
          recent.map((note) => (
            <Link key={note.id} to={`/notes/${encodeURIComponent(note.id)}`} className="home-list-row home-recent-note">
              <span className="home-recent-swatch" style={swatch(note.color)} />
              <span className="home-deck-text">
                <span className="home-list-title home-ellipsis">{note.title}</span>
                <span className="home-muted home-ellipsis">
                  {note.deck} · {note.kinds}
                </span>
              </span>
              <span className="home-when">{note.when}</span>
            </Link>
          ))
        ) : (
          <p className="home-list-empty home-muted">The notes you capture will show here.</p>
        )}
        <div className="home-list-end">
          <Link to="/notes" className="home-list-action">
            <span>All notes</span>
            <ArrowIcon size={16} />
          </Link>
        </div>
      </div>
    </section>
  );
}

function FoundHard({ hard }: { hard: HomeData['hard'] }) {
  return (
    <section aria-labelledby="home-hard" className="home-hard">
      <div className="home-hard-top">
        <h2 id="home-hard">Notes you found hard</h2>
        <span className="home-muted home-ellipsis">Last {hardSessions} sessions</span>
      </div>
      <div className="home-list">
        {hard.length > 0 ? (
          <>
            <ul className="home-hard-rows">
              {hard.map((note) => (
                <li key={note.id} className="home-list-row">
                  <span className="home-deck-text">
                    <span className="home-list-title home-ellipsis">{note.title}</span>
                    <span className="home-muted home-ellipsis">{note.deck}</span>
                  </span>
                  <span className="home-rating">{note.rating}</span>
                </li>
              ))}
            </ul>
            <div className="home-list-end">
              <Link to={practiseLink(hard.map((note) => note.id))} className="home-list-action home-practise">
                <span>{hard.length === 1 ? 'Practise this note' : `Practise these ${hard.length}`}</span>
                <ArrowIcon size={16} />
              </Link>
            </div>
          </>
        ) : (
          <p className="home-list-empty home-muted">Nothing lately. Notes you mark Hard or Forgot will show here.</p>
        )}
      </div>
    </section>
  );
}
