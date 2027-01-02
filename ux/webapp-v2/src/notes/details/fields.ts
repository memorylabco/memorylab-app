import { clozeAnswers, type Cloze, type Flashcard } from '@memorylab/core';

export { clozeOf, flashcardOf, storedCard, type CardKind, type Cloze, type Flashcard } from '@memorylab/core';

export const canSaveFlashcard = (card: Flashcard) => card.front.trim() !== '' && card.back.trim() !== '';

export const canSaveCloze = (card: Cloze) => clozeAnswers(card.text).length > 0;

export function makeBlank(cloze: string, start: number, end: number): string {
  if (start >= end || !cloze.slice(start, end).trim()) return cloze;
  return `${cloze.slice(0, start)}{{${cloze.slice(start, end)}}}${cloze.slice(end)}`;
}
