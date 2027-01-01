import type { ContentDocument } from './contentDocument';
import { foldedTag } from './tagNames';

export const removedTagType = 'removedTag';

export type RemovedTag = Pick<ContentDocument, 'id' | 'userId' | 'contentType'> & { tag: string };

/**
 * The document that records a tag taken off the last of the person's notes that had it. Each tag has its own, so that
 * a setting changed on another device can't replace it in a sync.
 */
export function removedTag(userId: string, tag: string): RemovedTag {
  // Two devices that record the same tag make two documents, which say the same.
  const unique = `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
  return { id: `${removedTagType}-${userId}-${unique}`, userId, contentType: removedTagType, tag: foldedTag(tag) };
}
