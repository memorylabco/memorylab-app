import { deckSwatches, type PageNode } from '@memorylab/core';
import { useState } from 'react';
import { AlertDialog, AlertDialogClose } from './components/AlertDialog';
import { Button } from './components/Button';
import { Combobox } from './components/Combobox';
import { Dialog, DialogClose } from './components/Dialog';
import { Menu, MenuItem, MenuRadioGroup, MenuRadioItem, MenuSeparator } from './components/Menu';
import { Popover } from './components/Popover';
import { RadioGroup } from './components/RadioGroup';
import { Select } from './components/Select';
import { Switch } from './components/Switch';
import { Tabs } from './components/Tabs';
import { useToast } from './components/Toast';
import type { DeckGroup } from './frame/frameData';
import { Sidebar } from './frame/Sidebar';
import { TopBar } from './frame/TopBar';
import { ThemeToggle } from './theme/ThemeToggle';
import './ComponentGallery.css';

type Note = { id: string; title: string; deck: string };

const notes: Note[] = [
  { id: 'krebs', title: 'Krebs cycle', deck: 'Cell Biology' },
  { id: 'etc', title: 'Electron transport chain', deck: 'Cell Biology' },
  { id: 'mito', title: 'Mitochondria — structure', deck: 'Cell Biology' },
  { id: 'inherit', title: 'Mitochondrial inheritance', deck: 'Genetics' },
  { id: 'subjunctive', title: 'Present subjunctive', deck: 'Spanish' },
];

const topics = ['Biology', 'Languages › Spanish', 'Engineering', 'History', 'Medicine'];

const [orange, yellow, green, blue, purple] = deckSwatches;

const deckGroups: DeckGroup[] = [
  {
    topicId: 'bio',
    path: ['Biology'],
    decks: [
      { id: 'cell-biology', title: 'Cell Biology', color: orange.hex, due: 8 },
      { id: 'genetics', title: 'Genetics', color: yellow.hex, due: 0 },
    ],
  },
  { topicId: 'spanish', path: ['Languages', 'Spanish'], decks: [{ id: 'verbs', title: 'Spanish verbs', color: blue.hex, due: 6 }] },
  {
    topicId: 'eng',
    path: ['Engineering'],
    decks: [
      { id: 'system-design', title: 'System Design', color: green.hex, due: 4 },
      { id: 'algorithms', title: 'Algorithms', color: purple.hex, due: 0 },
    ],
  },
  { topicId: null, path: [], decks: [{ id: 'misc', title: 'Odds and ends', due: 0 }] },
];

const pages: PageNode[] = [
  {
    id: 'thesis',
    title: 'Thesis reading',
    children: [
      { id: 'week-3', title: 'Week 3 — Energy', children: [{ id: 'atp', title: 'ATP synthase', children: [] }] },
      { id: 'week-4', title: 'Week 4 — Signalling', children: [] },
    ],
  },
  { id: 'trip', title: 'Spanish trip prep', children: [{ id: 'phrases', title: 'Phrases', children: [] }] },
  { id: 'interviews', title: 'Interview prep', children: [] },
];

const noop = () => {};

// A page to look at the components in both themes until the screens use them.
export function ComponentGallery() {
  const toast = useToast();
  const [recall, setRecall] = useState('0.9');
  const [forgot, setForgot] = useState(false);
  const [colour, setColour] = useState<string>(deckSwatches[0].hex);
  const [keep, setKeep] = useState('keep');
  const [filter, setFilter] = useState('all');
  const [topic, setTopic] = useState('Biology');
  const [deck, setDeck] = useState<Note | null>(null);

  return (
    <main className="gallery">
      <header className="gallery-header">
        <h1>Components</h1>
        <ThemeToggle />
      </header>

      <section>
        <h2>Sidebar and top bar</h2>
        <div className="gallery-frame">
          <div className="gallery-sidebar">
            <Sidebar
              place={{ screen: 'page', pageId: 'week-3' }}
              due={18}
              notes={572}
              deckGroups={deckGroups}
              pages={pages}
              onHide={noop}
              onSearch={noop}
              onNewDeck={noop}
              onNewPage={noop}
            />
          </div>
          <div className="gallery-top-bars">
            <TopBar
              crumbs={[{ label: 'Pages' }, { label: 'Thesis reading', to: '/pages/thesis' }, { label: 'Week 3 — Energy' }]}
              sync="synced"
              sidebarHidden={false}
              studyAIOpen={false}
              onShowSidebar={noop}
              onSearch={noop}
              onStudyAI={noop}
            />
            <TopBar
              crumbs={[{ label: 'All notes', to: '/notes' }, { label: 'Mitochondria — structure' }]}
              sync="offline"
              sidebarHidden
              studyAIOpen={false}
              onShowSidebar={noop}
              onSearch={noop}
              onStudyAI={noop}
            />
          </div>
        </div>
      </section>

      <section>
        <h2>Button</h2>
        <div className="gallery-row">
          <Button variant="primary">Save</Button>
          <Button variant="accent">Create deck</Button>
          <Button>Cancel</Button>
          <Button variant="danger">Delete deck</Button>
          <Button variant="danger-outline">Delete account…</Button>
          <Button variant="ghost">Skip</Button>
          <Button size="lg" variant="accent">
            Send them, then sign out
          </Button>
          <Button size="sm">Rename</Button>
          <Button disabled>Disabled</Button>
        </div>
      </section>

      <section>
        <h2>Menu and popover</h2>
        <div className="gallery-row">
          <Menu trigger={<Button aria-label="Deck options">⋯</Button>}>
            <MenuItem>Rename</MenuItem>
            <MenuSeparator />
            <MenuRadioGroup label="Move to topic" value={topic} onValueChange={setTopic}>
              {topics.map((name) => (
                <MenuRadioItem key={name} value={name}>
                  {name}
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
            <MenuSeparator />
            <MenuItem onClick={() => toast.show({ title: 'Cell Biology archived. It won’t come up in revision.', action: { label: 'Undo', onClick: () => {} } })}>
              Archive deck
            </MenuItem>
            <MenuItem danger>Delete deck…</MenuItem>
          </Menu>
          <Popover trigger={<Button>Sub-page</Button>} title="New sub-page">
            <p className="gallery-note">Pages nest as deep as you like.</p>
          </Popover>
        </div>
      </section>

      <section>
        <h2>Dialogs and toast</h2>
        <div className="gallery-row">
          <Dialog
            trigger={<Button variant="accent">New deck</Button>}
            title="New deck"
            footer={
              <>
                <DialogClose>Cancel</DialogClose>
                <DialogClose variant="accent">Create deck</DialogClose>
              </>
            }
          >
            <Combobox label="Topic" items={topics} itemKey={(t) => t} itemLabel={(t) => t} value={topic} onChoose={setTopic} />
            <RadioGroup
              label="Colour"
              variant="swatches"
              options={deckSwatches.map((swatch) => ({ value: swatch.hex, label: swatch.name, color: swatch.hex }))}
              value={colour}
              onValueChange={setColour}
            />
          </Dialog>
          <AlertDialog
            trigger={<Button variant="danger-outline">Delete Cell Biology…</Button>}
            title="Delete Cell Biology?"
            description="What happens to its 42 notes?"
            actions={
              <>
                <AlertDialogClose>Cancel</AlertDialogClose>
                <AlertDialogClose variant="danger">Delete deck</AlertDialogClose>
              </>
            }
          >
            <RadioGroup
              label="Its notes"
              options={[
                { value: 'keep', label: 'Keep them', description: 'They move to Ungrouped in All notes, with their cards and revision dates.' },
                { value: 'delete', label: 'Delete them too', description: 'The notes and their cards are deleted on every device.' },
              ]}
              value={keep}
              onValueChange={setKeep}
            />
          </AlertDialog>
          <Button onClick={() => toast.show({ title: 'Linked to Krebs cycle', action: { label: 'Undo', onClick: () => {} } })}>
            Show a toast
          </Button>
        </div>
      </section>

      <section className="gallery-narrow">
        <h2>Settings controls</h2>
        <div className="gallery-setting">
          <Select
            label="Target recall"
            items={[
              { value: '0.8', label: '80%' },
              { value: '0.85', label: '85%' },
              { value: '0.9', label: '90%' },
              { value: '0.95', label: '95%' },
            ]}
            value={recall}
            onValueChange={setRecall}
          />
        </div>
        <Switch
          label="Forgot button"
          description="Adds a third button for notes you couldn’t recall. They come back tomorrow."
          checked={forgot}
          onCheckedChange={setForgot}
        />
      </section>

      <section>
        <h2>Tabs</h2>
        <Tabs
          label="Filter notes"
          tabs={[
            { value: 'all', label: 'All', count: 42 },
            { value: 'due', label: 'Due', count: 8 },
            { value: 'cards', label: 'Has cards', count: 31 },
            { value: 'none', label: 'No cards', count: 11 },
          ]}
          value={filter}
          onValueChange={setFilter}
        >
          <p className="gallery-note">Showing {filter}.</p>
        </Tabs>
      </section>

      <section className="gallery-narrow">
        <h2>Combobox</h2>
        <Combobox
          label="Deck"
          items={notes}
          itemKey={(note) => note.id}
          itemLabel={(note) => note.title}
          value={deck}
          onChoose={setDeck}
          placeholder="Pick a note"
          empty="No notes match"
          create={{ label: (query) => `Create note “${query}”`, onCreate: () => {} }}
          renderItem={(note) => (
            <span className="gallery-option">
              <span>{note.title}</span>
              <span className="gallery-note">{note.deck}</span>
            </span>
          )}
        />
        <div className="gallery-search">
          <Combobox label="Search notes, decks and pages" placeholder="Search notes, decks and pages" items={notes} itemKey={(note) => note.id} itemLabel={(note) => note.title} inline onChoose={() => {}} empty="Nothing matches" />
        </div>
      </section>
    </main>
  );
}
