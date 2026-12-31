import { useCallback, useEffect, useRef, useState } from 'react';

import { useAuth } from '../../auth/AuthProvider';
import { authorisedFetch } from '../../auth/authorisedFetch';
import { contentApiUrl } from '../../auth/config';
import { useStorage } from '../../storage/StorageProvider';
import { useUnsavedText } from '../../update/typedText';
import { draftMarkdown } from './draftMarkdown';
import { extractNotes, type Draft } from './extractNotes';

export type Source = 'selection' | 'page';

export type ExtractionState =
  | { kind: 'idle' }
  | { kind: 'extracting' }
  | { kind: 'drafts'; from: Source; drafts: Draft[] }
  | { kind: 'nothing' }
  | { kind: 'failed' }
  | { kind: 'stopped' };

export type Extraction = {
  state: ExtractionState;
  online: boolean;
  saving: boolean;
  saveFailed: boolean;
  /** Asks the AI for notes from the text, unless it is already asking or the browser is offline. */
  extract(text: string, from: Source): void;
  change(id: string, draft: Pick<Draft, 'title' | 'content'>): void;
  discard(id: string): void;
  /** Saves the drafts named that have a title and text, together, once however often it is asked while they save. */
  save(ids: string[]): void;
};

const idle: ExtractionState = { kind: 'idle' };

export const savable = (draft: Draft) => draft.title.trim() !== '' && draft.content.trim() !== '';

/** The AI's drafts of notes from a page, kept until each is saved or discarded. */
export function useExtraction(userId: string, pageId: string, online: boolean): Extraction {
  const { user } = useAuth();
  const storage = useStorage();
  const [state, setState] = useState<ExtractionState>(idle);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const request = useRef<AbortController | null>(null);
  const savingNow = useRef(false);
  const latest = useRef(state);
  latest.current = state;

  useEffect(() => {
    if (online || !request.current) return;
    request.current.abort();
    request.current = null;
    setState({ kind: 'stopped' });
  }, [online]);

  useEffect(
    () => () => {
      request.current?.abort();
      request.current = null;
    },
    [],
  );

  const extract = useCallback(
    (text: string, from: Source) => {
      const trimmed = text.trim();
      if (request.current || !trimmed || !navigator.onLine || !user) return;
      const controller = new AbortController();
      request.current = controller;
      setSaveFailed(false);
      setState({ kind: 'extracting' });
      extractNotes(authorisedFetch(contentApiUrl, user.idToken), trimmed, controller.signal)
        .then(
          (drafts) => {
            if (controller.signal.aborted) return;
            setState(drafts.length > 0 ? { kind: 'drafts', from, drafts } : { kind: 'nothing' });
          },
          () => {
            if (!controller.signal.aborted) setState({ kind: 'failed' });
          },
        )
        .finally(() => {
          if (request.current === controller) request.current = null;
        });
    },
    [user],
  );

  const keep = (keepDraft: (draft: Draft) => Draft | null) =>
    setState((last) => {
      if (last.kind !== 'drafts') return last;
      const drafts = last.drafts.map(keepDraft).filter((draft): draft is Draft => draft !== null);
      return drafts.length > 0 ? { ...last, drafts } : idle;
    });

  useUnsavedText(state.kind === 'drafts');

  const save = (ids: string[]) => {
    const current = latest.current;
    if (savingNow.current || current.kind !== 'drafts') return;
    const chosen = current.drafts.filter((draft) => ids.includes(draft.id) && savable(draft));
    if (chosen.length === 0) return;
    const saved = new Set(chosen.map((draft) => draft.id));
    savingNow.current = true;
    setSaving(true);
    setSaveFailed(false);
    const notes = chosen.map((draft) => ({
      id: draft.id,
      title: draft.title.trim(),
      content: draftMarkdown(draft.content),
    }));
    storage
      .write('saveExtractedNotes', userId, pageId, notes)
      .then(
        () => keep((draft) => (saved.has(draft.id) ? null : draft)),
        () => setSaveFailed(true),
      )
      .finally(() => {
        savingNow.current = false;
        setSaving(false);
      });
  };

  return {
    state,
    online,
    saving,
    saveFailed,
    extract,
    // A change made while drafts save would be dropped with the draft once the save lands.
    change: (id, changed) => {
      if (!savingNow.current) keep((draft) => (draft.id === id ? { ...draft, ...changed } : draft));
    },
    discard: (id) => keep((draft) => (draft.id === id ? null : draft)),
    save,
  };
}
