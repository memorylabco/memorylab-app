import { deckSwatches, type AiMode, type ContentDocument } from '@memorylab/core';
import { and, count, eq, inArray } from 'drizzle-orm';

import { changeSettings, createDocument, settings } from './content';
import type { Database } from './database';
import { content } from './schema';

/** A screen of onboarding the account sees, named as on the design board. */
export type OnboardingStep = 'welcome' | 'whats-new' | 'mode' | 'decks';

/** The steps in the order they show, and the account's notes and decks, archived ones included. */
export type OnboardingSteps = { steps: OnboardingStep[]; notes: number; decks: number };

/** A subject picked on What are you learning?, under the id the app gives its deck. */
export type OnboardingDeck = { id: string; subject: string };

// The owner may yet give Copilot to accounts from before v2 that skip.
const modeWhenSkipped: AiMode = 'autopilot';

export function onboardingCompleted(db: Database, userId: string): boolean {
  return settings(db, userId)?.onboardingCompleted === true;
}

function savedMode(db: Database, userId: string): AiMode | undefined {
  const saved = settings(db, userId)?.aiMode;
  return saved === 'autopilot' || saved === 'copilot' ? saved : undefined;
}

export function onboardingSteps(db: Database, userId: string): OnboardingSteps {
  const rows = db
    .select({ contentType: content.contentType, count: count() })
    .from(content)
    .where(
      and(eq(content.userId, userId), eq(content.deleted, false), inArray(content.contentType, ['note', 'deck', 'page'])),
    )
    .groupBy(content.contentType)
    .all();
  const counted = (type: string) => rows.find((row) => row.contentType === type)?.count ?? 0;
  const [notes, decks, pages] = [counted('note'), counted('deck'), counted('page')];
  const empty = notes + decks + pages === 0;
  const steps: OnboardingStep[] = [notes ? 'whats-new' : 'welcome', 'mode', ...(empty ? (['decks'] as const) : [])];
  return { steps, notes, decks };
}

export function onboardingMode(db: Database, userId: string): AiMode {
  return savedMode(db, userId) ?? 'autopilot';
}

const held = (db: Database, userId: string, id: string) =>
  db
    .select({ id: content.id })
    .from(content)
    .where(and(eq(content.userId, userId), eq(content.id, id)))
    .get() !== undefined;

/** Makes a deck for each subject, in the deck colours in order, under each id this device doesn't hold, deleted or not. */
export function createOnboardingDecks(db: Database, userId: string, picked: OnboardingDeck[]): ContentDocument[] {
  return db.transaction((tx) =>
    picked.flatMap(({ id, subject }, index) =>
      held(tx, userId, id)
        ? []
        : [
            createDocument(tx, {
              id,
              userId,
              contentType: 'deck',
              title: subject.trim(),
              topicId: null,
              customization: { color: deckSwatches[index % deckSwatches.length].hex },
            }),
          ],
    ),
  );
}

export function completeOnboarding(db: Database, userId: string): ContentDocument {
  return changeSettings(db, userId, { onboardingCompleted: true });
}

/** Completes onboarding, and saves a mode where none is saved. */
export function skipOnboarding(db: Database, userId: string): ContentDocument {
  const mode = savedMode(db, userId) ? {} : { aiMode: modeWhenSkipped };
  return changeSettings(db, userId, { onboardingCompleted: true, ...mode });
}
