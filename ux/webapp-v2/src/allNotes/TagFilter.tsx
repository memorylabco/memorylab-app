import { useMemo, useState } from 'react';

import { Button } from '../components/Button';
import { Combobox } from '../components/Combobox';
import { ChevronDownIcon, CloseIcon } from '../components/icons';
import { Popover } from '../components/Popover';
import { listTags } from '../tags/listTags';
import type { NoteRow } from './notesList';

/** Narrows All notes to the notes with one of their tags, a tag's spellings in every case counted as one. */
export function TagFilter({ notes, tag, onChange }: { notes: NoteRow[]; tag: string | undefined; onChange: (tag: string | undefined) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="all-notes-tag">
      <Popover
        title="Filter by tag"
        align="start"
        open={open}
        onOpenChange={setOpen}
        trigger={
          <button type="button" className="tags-open" aria-label={tag ? `Filter by tag: ${tag}` : 'Filter by tag'} data-chosen={tag ? true : undefined}>
            <span className="all-notes-tag-name">{tag ? `#${tag}` : 'Tag'}</span>
            <ChevronDownIcon size={14} />
          </button>
        }
      >
        <TagOptions
          notes={notes}
          onChoose={(chosen) => {
            setOpen(false);
            onChange(chosen);
          }}
        />
      </Popover>
      {tag && (
        <Button variant="ghost" iconOnly aria-label="Clear tag filter" onClick={() => onChange(undefined)}>
          <CloseIcon />
        </Button>
      )}
    </div>
  );
}

function TagOptions({ notes, onChoose }: { notes: NoteRow[]; onChoose: (tag: string) => void }) {
  const tags = useMemo(() => listTags(notes.flatMap(({ id, tags }) => tags.map((tag) => ({ id, tag, archived: false })))), [notes]);
  return (
    <Combobox
      label="Find a tag"
      placeholder="Find a tag"
      inline
      autoFocus
      items={tags}
      itemKey={(tag) => tag.name}
      itemLabel={(tag) => tag.name}
      renderItem={(tag) => (
        <span className="all-notes-tag-option">
          <span>#{tag.name}</span>
          <span className="all-notes-tag-count">{tag.notes}</span>
        </span>
      )}
      empty={tags.length > 0 ? 'No tags match' : 'No tags yet'}
      onChoose={(tag) => onChoose(tag.name)}
    />
  );
}
