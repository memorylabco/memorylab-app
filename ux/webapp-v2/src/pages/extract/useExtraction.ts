import { useEffect, useRef, useState } from 'react';

import { aiFetch } from '../../ai/useAi';
import { useAuth } from '../../auth/AuthProvider';
import { contentApiUrl } from '../../auth/config';
import { forgetForm, keepForm, takeForm } from '../../notes/unsavedForms';
import type { DeckChoice } from '../../notes/details/choices';
import { useStorage } from '../../storage/StorageProvider';
import { draftMarkdown } from './draftMarkdown';
import { extractNotes, type Draft } from './extractNotes';
import { useDraftDecks } from './useDraftDecks';

export type Source = 'selection' | 'page';

/**
 * `submitted` once sent to be saved, until storage answers: whether its note is stored isn't known if the page is left first.
 * `deckId` is the deck the AI suggested, or null for none, and missing until it answers.
 */
export type KeptDraft = Draft & { submitted?: boolean; deckId?: string | null };

type Drafts = { from: Source; drafts: KeptDraft[] };

type Asked = { text: string; from: Source };

export type Extraction = {
  /** What the AI last did, or is doing. */
  state: 'idle' | 'extracting' | 'nothing' | 'failed' | 'stopped';
  /** The drafts neither saved nor discarded, and what they were drafted from. */
  drafted: Drafts | null;
  /** False until the drafts left by an earlier visit are known, which new ones would replace. */
  ready: boolean;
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
  /** The deck suggested for a draft, which its note is saved in. */
  deckOf(draft: KeptDraft): DeckChoice | undefined;
  /** Whether the AI is still to say which deck a draft belongs in. */
  suggesting(draft: KeptDraft): boolean;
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
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const request = useRef<AbortController | null>(null);
  const savingNow = useRef(false);
  const latest = useRef(drafted);
  const open = useRef(true);
  const readyNow = useRef(false);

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
    const restore = async () => {
      const left = (await takeForm(userId, pageId, 'extracted-notes')) as Drafts | undefined;
      if (!current || !left) return;
      show(left);
      const submitted = left.drafts.filter((draft) => draft.submitted);
      if (submitted.length === 0) return;
      // Sent again as they were: storage skips a note it has, archived or deleted ones too.
      await send(submitted).then(
        () => settle(submitted),
        () => open.current && setSaveFailed(true),
      );
    };
    void restore()
      .catch(() => undefined)
      .then(() => {
        if (!current) return;
        readyNow.current = true;
        setReady(true);
      });
    return () => {
      current = false;
    };
  }, [storage, userId, pageId]);

  useEffect(() => {
    if (online || !request.current) return;
    request.current.abort();
    request.current = null;
    // AI turned off stops it too, and the panel says so.
    setState(navigator.onLine ? 'idle' : 'stopped');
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
    extractNotes(aiFetch(storage, user), text, controller.signal)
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
    if (request.current || !readyNow.current || !trimmed || !navigator.onLine) return;
    if (latest.current) setAsked({ text: trimmed, from });
    else start({ text: trimmed, from });
  };

  const answer = (agreed: boolean) => {
    setAsked(null);
    if (agreed && asked) start(asked);
  };

  const keep = (keepDraft: (draft: KeptDraft) => KeptDraft | null) => {
    const last = latest.current;
    // A save can answer after the page was left, and opened again with drafts since edited.
    if (!last || !open.current) return;
    const drafts = last.drafts.map(keepDraft).filter((draft): draft is KeptDraft => draft !== null);
    replace(drafts.length > 0 ? { ...last, drafts } : null);
  };

  const { deckOf, suggesting } = useDraftDecks(userId, online, drafted?.drafts, (id, deckId) =>
    keep((draft) => (draft.id === id && !draft.submitted ? { ...draft, deckId } : draft)),
  );

  const send = async (drafts: KeptDraft[]) => {
    const filed: boolean | null = await storage.write(
      'saveExtractedNotes',
      userId,
      pageId,
      drafts.map(({ id, title, content, deckId }) => ({
        id,
        title: title.trim(),
        content: draftMarkdown(content),
        deckId: deckId ?? null,
      })),
    );
    if (filed) return;
    // A tab on an older build can hold the database, and it saves drafts in no deck.
    for (const { id, deckId } of drafts) {
      if (deckId) await storage.write('acceptDeckSuggestion', userId, id, deckId).catch(() => undefined);
    }
  };

  const settle = (saved: Draft[]) => keep((draft) => (saved.some(({ id }) => id === draft.id) ? null : draft));

  const save = (ids: string[]) => {
    const current = latest.current;
    if (savingNow.current || !current) return;
    const chosen = current.drafts.filter((draft) => ids.includes(draft.id) && savable(draft));
    if (chosen.length === 0) return;
    savingNow.current = true;
    setSaving(true);
    setSaveFailed(false);
    // The deck shown, kept with the draft so that sending it again saves it in the same one.
    const sent = chosen.map((draft) => ({ ...draft, submitted: true, deckId: deckOf(draft)?.id }));
    keep((draft) => sent.find(({ id }) => id === draft.id) ?? draft);
    send(sent)
      .then(
        () => settle(chosen),
        () => {
          // One submitted on an earlier visit may be stored all the same.
          const refused = new Map(chosen.filter((draft) => !draft.submitted).map((draft) => [draft.id, draft]));
          keep((draft) => refused.get(draft.id) ?? draft);
          setSaveFailed(true);
        },
      )
      .finally(() => {
        savingNow.current = false;
        setSaving(false);
      });
  };

  // Until storage answers, a draft submitted on an earlier visit is most likely saved.
  const shown = ready ? drafted : drafted && { ...drafted, drafts: drafted.drafts.filter((draft) => !draft.submitted) };

  return {
    state,
    drafted: shown && shown.drafts.length > 0 ? shown : null,
    ready,
    online,
    saving,
    saveFailed,
    extract,
    asking: asked !== null,
    answer,
    // A change made while drafts save would be dropped with the draft once the save lands.
    change: (id, changed) => {
      if (!savingNow.current) keep((draft) => (draft.id === id && !draft.submitted ? { ...draft, ...changed } : draft));
    },
    discard: (id) => keep((draft) => (draft.id === id ? null : draft)),
    deckOf,
    suggesting,
    save,
  };
}
