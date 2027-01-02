import { draftCard, type ContentDocument } from '@memorylab/core';

import { aiFetch, useAi } from '../../ai/useAi';
import { useAuth } from '../../auth/AuthProvider';
import { useStorage } from '../../storage/StorageProvider';
import { DraftedCardLine } from './DraftedCardLine';
import type { CardKind } from './fields';

/** The drafted card of a note this browser stores, which another draft can replace. */
export function DraftedCard({
  userId,
  note,
  kind,
  disabled,
  onEdit,
  onRemove,
  onChoose,
}: {
  userId: string;
  note: ContentDocument;
  kind: CardKind;
  disabled: boolean;
  onEdit: () => void;
  onRemove: () => void;
  /** Called as the person asks for another draft. */
  onChoose?: () => void;
}) {
  const { user } = useAuth();
  const storage = useStorage();
  const canRewrite = useAi() === 'on';

  const rewrite = async (as: CardKind, signal: AbortSignal) => {
    if (!user) return false;
    onChoose?.();
    const text = { noteId: note.id, title: String(note.title ?? ''), content: String(note.content ?? '') };
    const drafted = await draftCard(aiFetch(storage, user), text, as, signal);
    return !!drafted && storage.write('rewriteDraft', userId, note.id, drafted);
  };

  return <DraftedCardLine note={note} kind={kind} disabled={disabled} canRewrite={canRewrite} onEdit={onEdit} onRemove={onRemove} onRewrite={rewrite} />;
}
