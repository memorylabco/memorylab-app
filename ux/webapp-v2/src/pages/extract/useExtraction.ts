import { useEffect, useRef, useState } from 'react';

import { useAuth } from '../../auth/AuthProvider';
import { authorisedFetch } from '../../auth/authorisedFetch';
import { contentApiUrl } from '../../auth/config';
import { forgetForm, keepForm, takeForm } from '../../notes/unsavedForms';
import { useStorage } from '../../storage/StorageProvider';
import { draftMarkdown } from './draftMarkdown';
import { extractNotes, type Draft } from './extractNotes';

export type Source = 'selection' | 'page';

type Drafts = { from: Source; drafts: Draft[] };

type Asked = { text: string; from: Source };

export type Extraction = {
  /** What the AI last did, or is doing. */
  state: 'idle' | 'extracting' | 'nothing' | 'failed' | 'stopped';
  /** The drafts neither saved nor discarded, and what they were drafted from. */
  drafted: Drafts | null;
  online: boolean;
  saving: boolean;
  saveFailed: boolean;
  /**
   * Asks the AI for notes from the text, unless it is already asking or the browser is offline. While drafts are left,
   * the person is asked first, as the new ones replace them.
   */
  extract(text: string, from: Source): void;
  /** Whether the person is being asked if new drafts may replace those left. */
  asking: boolean;
  /** Their answer. */
  answer(replace: boolean): void;
  change(id: string, draft: Pick<Draft, 'title' | 'content'>): void;
  discard(id: string): void;
  /** Saves the drafts named that have a title and text, together, once however often it is asked while they save. */
  save(ids: string[]): void;
};

export const savable = (draft: Draft) => draft.title.trim() !== '' && draft.content.trim() !== '';

/** The AI's drafts of notes from a page, kept until each is saved, discarded or replaced, though the page is left. */
export function useExtraction(userId: string, pageId: string, online: boolean): Extraction {
  const { user } = useAuth();
  const storage = useStorage();
  const [state, setState] = useState<Extraction['state']>('idle');
  const [drafted, setDrafted] = useState<Drafts | null>(null);
  const [asked, setAsked] = useState<Asked | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const request = useRef<AbortController | null>(null);
  const savingNow = useRef(false);
  const latest = useRef(drafted);
  const open = useRef(true);

  const show = (next: Drafts | null) => {
    latest.current = next;
    setDrafted(next);
  };

  const replace = (next: Drafts | null) => {
    show(next);
    if (next) keepForm(userId, pageId, 'extracted-notes', next);
    else forgetForm(userId, pageId, 'extracted-notes');
  };

  useEffect(() => {
    let current = true;
    void (async () => {
      const left = (await takeForm(userId, pageId, 'extracted-notes')) as Drafts | undefined;
      if (!left) return;
      // The page can be left between a draft's save and its answer.
      const saved = await storage.read('notesFromPage', userId, pageId).catch(() => []);
      if (!current || latest.current) return;
      const drafts = left.drafts.filter((draft) => !saved.some((note) => note.id === draft.id));
      if (drafts.length > 0) show({ ...left, drafts });
      else forgetForm(userId, pageId, 'extracted-notes');
    })();
    return () => {
      current = false;
    };
  }, [storage, userId, pageId]);

  useEffect(() => {
    if (online || !request.current) return;
    request.current.abort();
    request.current = null;
    setState('stopped');
  }, [online]);

  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
      request.current?.abort();
      request.current = null;
    };
  }, []);

  const start = ({ text, from }: Asked) => {
    if (request.current || !navigator.onLine || !user) return;
    const controller = new AbortController();
    request.current = controller;
    setSaveFailed(false);
    setState('extracting');
    extractNotes(authorisedFetch(contentApiUrl, user.idToken), text, controller.signal)
      .then(
        (drafts) => {
          if (controller.signal.aborted) return;
          if (drafts.length > 0) replace({ from, drafts });
          setState(drafts.length > 0 ? 'idle' : 'nothing');
        },
        () => {
          if (!controller.signal.aborted) setState('failed');
        },
      )
      .finally(() => {
        if (request.current === controller) request.current = null;
      });
  };

  const extract = (text: string, from: Source) => {
    const trimmed = text.trim();
    if (request.current || !trimmed || !navigator.onLine) return;
    if (latest.current) setAsked({ text: trimmed, from });
    else start({ text: trimmed, from });
  };

  const answer = (agreed: boolean) => {
    setAsked(null);
    if (agreed && asked) start(asked);
  };

  const keep = (keepDraft: (draft: Draft) => Draft | null) => {
    const last = latest.current;
    // A save can answer after the page was left, and opened again with drafts since edited.
    if (!last || !open.current) return;
    const drafts = last.drafts.map(keepDraft).filter((draft): draft is Draft => draft !== null);
    replace(drafts.length > 0 ? { ...last, drafts } : null);
  };

  const save = (ids: string[]) => {
    const current = latest.current;
    if (savingNow.current || !current) return;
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
    drafted,
    online,
    saving,
    saveFailed,
    extract,
    asking: asked !== null,
    answer,
    // A change made while drafts save would be dropped with the draft once the save lands.
    change: (id, changed) => {
      if (!savingNow.current) keep((draft) => (draft.id === id ? { ...draft, ...changed } : draft));
    },
    discard: (id) => keep((draft) => (draft.id === id ? null : draft)),
    save,
  };
}
