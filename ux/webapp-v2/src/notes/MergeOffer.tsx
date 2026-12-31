import { tagsOf } from '@memorylab/core';
import type { MergeOffer as Offer } from '@memorylab/storage';
import { EditorContent, useEditor } from '@tiptap/react';
import { useEffect, useRef, useState } from 'react';

import { Button } from '../components/Button';
import { Dialog, DialogClose } from '../components/Dialog';
import { noteExtensions } from '../editor/noteMarkdown';
import { noteTitle } from '../linkPicker/notes';
import { useQuery, useStorage } from '../storage/StorageProvider';
import { CardText } from './details/CardText';
import { clozeOf, flashcardOf } from './details/fields';
import type { SaveStatus } from './useNoteSaver';
import './MergeOffer.css';

const text = (value: unknown) => (typeof value === 'string' ? value : '');

const looks = (offer: Offer) =>
  JSON.stringify([offer.connection.id, ...[offer.result.title, offer.result.content, offer.result.tags, offer.result.flashcard, offer.result.cloze]]);

/**
 * Asks whether to merge the note into the older note it repeats, as the content API offers, showing the older note as
 * the merge would leave it before merging. The note's edits are saved first, so the merge takes them, and the merge
 * shown is read again after every write, so only what was shown is merged. The note screen then opens the older note.
 */
export function MergeOffer({ userId, id, save }: { userId: string; id: string; save: () => Promise<SaveStatus> }) {
  const storage = useStorage();
  const { data: offer } = useQuery('mergeOffer', userId, id);
  const [preview, setPreview] = useState<Offer | null>(null);
  const [changed, setChanged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const shown = useRef<Offer | null>(null);

  const show = (next: Offer | null, { again = false } = {}) => {
    if (again && next && shown.current && looks(next) !== looks(shown.current)) setChanged(true);
    if (!next) setChanged(false);
    shown.current = next;
    setPreview(next);
  };

  // Each write, in this tab or another, reads the merge shown again; the last read speaks for storage.
  const open = preview !== null;
  useEffect(() => {
    if (!open) return;
    let latest = 0;
    let stopped = false;
    const unsubscribe = storage.onChange(() => {
      const run = ++latest;
      storage.read('mergeOffer', userId, id).then(
        (fresh) => !stopped && run === latest && show(fresh ?? null, { again: true }),
        () => undefined,
      );
    });
    return () => {
      stopped = true;
      unsubscribe();
    };
  }, [open, storage, userId, id]);

  if (!offer) return null;
  const title = noteTitle(offer.kept);

  const attempt = async (run: () => Promise<void>, failed: string) => {
    setFailure(null);
    setBusy(true);
    try {
      await run();
    } catch {
      setFailure(failed);
    } finally {
      setBusy(false);
    }
  };

  const review = () =>
    attempt(async () => {
      // A conflict shows its own notice, which the person settles first.
      if ((await save()) !== 'saved') throw new Error('The note is not saved');
      setChanged(false);
      show((await storage.read('mergeOffer', userId, id)) ?? null);
    }, 'Memory Lab couldn’t save this note, so it can’t be merged yet. Try again.');

  const merge = (chosen: Offer) =>
    attempt(async () => {
      try {
        await storage.write('mergeNotes', userId, chosen.connection.id, chosen.result);
      } catch (error) {
        const fresh = await storage.read('mergeOffer', userId, id).catch(() => chosen);
        if (fresh && looks(fresh) === looks(chosen)) {
          show(null);
          throw error;
        }
        show(fresh ?? null, { again: true });
      }
    }, 'Memory Lab couldn’t merge the notes. Try again.');

  const keepBoth = () =>
    attempt(async () => {
      await storage.write('keepBothNotes', userId, offer.connection.id);
    }, 'Memory Lab couldn’t save that change. Try again.');

  const keptTitle = preview ? noteTitle(preview.kept) : title;

  return (
    <div role="group" aria-label={`Merge with ${title}?`} className="note-merge">
      <div className="note-merge-ask">
        <span className="note-merge-question">Merge with {title}?</span>
        <span className="note-merge-actions">
          <Button size="sm" variant="primary" disabled={busy} onClick={review}>
            Merge
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={keepBoth}>
            Keep both
          </Button>
        </span>
      </div>
      {offer.connection.reason && <p className="note-merge-reason">{offer.connection.reason}</p>}
      {failure && (
        <p role="alert" className="note-merge-failed">
          {failure}
        </p>
      )}
      <Dialog
        open={open}
        onOpenChange={(next) => !next && show(null)}
        title={`Merge into ${keptTitle}?`}
        description={`This note will be deleted. Its title, text, tags, cards and connections move into ${keptTitle}, which will read:`}
        size="lg"
        footer={
          <>
            <DialogClose variant="ghost">Cancel</DialogClose>
            <Button variant="primary" disabled={busy} onClick={() => preview && merge(preview)}>
              Merge notes
            </Button>
          </>
        }
      >
        {changed && (
          <p role="status" className="note-merge-changed">
            These notes changed. The merge now reads as below.
          </p>
        )}
        {preview && <Merged note={preview.result} title={keptTitle} />}
      </Dialog>
    </div>
  );
}

function Merged({ note, title }: { note: Offer['result']; title: string }) {
  const flashcard = flashcardOf(note);
  const cloze = clozeOf(note);
  const tags = tagsOf(note);
  return (
    <div role="group" aria-label={`${title} after the merge`} className="note-merge-preview">
      <p className="note-merge-preview-title">{title}</p>
      <NoteText key={text(note.content)} markdown={text(note.content)} />
      {tags.length > 0 && (
        <p className="note-merge-preview-tags">
          {tags.map((tag) => (
            <span key={tag} className="note-tag">
              #{tag}
            </span>
          ))}
        </p>
      )}
      {flashcard && (
        <div className="note-card">
          <span className="note-card-kind">Flashcard</span>
          <CardText kind="flashcard" card={flashcard} />
        </div>
      )}
      {cloze && (
        <div className="note-card">
          <span className="note-card-kind">Cloze</span>
          <CardText kind="cloze" card={cloze} />
        </div>
      )}
    </div>
  );
}

function NoteText({ markdown }: { markdown: string }) {
  const editor = useEditor({
    extensions: noteExtensions(),
    content: markdown,
    contentType: 'markdown',
    editable: false,
    immediatelyRender: true,
    shouldRerenderOnTransaction: false,
    editorProps: { attributes: { class: 'note-body note-merge-preview-text' } },
  });
  return <EditorContent editor={editor} />;
}
