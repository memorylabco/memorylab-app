import type { AiMode, ContentDocument } from '@memorylab/core';

import type { Database } from './database';

/** A screen of onboarding the account sees, named as on the design board. */
export type OnboardingStep = 'welcome' | 'whats-new' | 'mode' | 'decks';

export type OnboardingSteps = { steps: OnboardingStep[]; notes: number; decks: number };

export type OnboardingDeck = { id: string; subject: string };

export function onboardingCompleted(_db: Database, _userId: string): boolean {
  return false;
}

export function onboardingSteps(_db: Database, _userId: string): OnboardingSteps {
  return { steps: [], notes: 0, decks: 0 };
}

export function onboardingMode(_db: Database, _userId: string): AiMode {
  return 'copilot';
}

export function createOnboardingDecks(_db: Database, _userId: string, _decks: OnboardingDeck[]): ContentDocument[] {
  return [];
}

export function completeOnboarding(_db: Database, _userId: string): void {}

export function skipOnboarding(_db: Database, _userId: string): void {}
