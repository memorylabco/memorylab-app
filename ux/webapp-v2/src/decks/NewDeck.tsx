import { deckSwatches } from '@memorylab/core';
import { useId, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';

import { useAuth } from '../auth/AuthProvider';
import { Button } from '../components/Button';
import { Dialog } from '../components/Dialog';
import { Select } from '../components/Select';
import { useQuery, useStorage } from '../storage/StorageProvider';
import { useUnsavedText } from '../update/typedText';
import { ColourPicker } from './ColourPicker';
import { topicChoices, type TopicPick } from './deckWrites';
import './NewDeck.css';

const noTopic = 'none';
const newTopic = 'new';
const topicValue = (id: string) => `topic:${id}`;

/** New deck: a name, a topic or a new one, and a colour. It mounts afresh each time it opens. */
export function NewDeck({ onClose }: { onClose: () => void }) {
  const userId = useAuth().user?.id ?? '';
  const storage = useStorage();
  const navigate = useNavigate();
  const nameId = useId();
  const topicNameId = useId();
  const { data: topics } = useQuery('topics', userId);
  // Chosen once, so a deck sent twice is still one deck.
  const [ids] = useState(() => ({ deck: crypto.randomUUID(), topic: crypto.randomUUID() }));
  const [title, setTitle] = useState('');
  const [topic, setTopic] = useState(noTopic);
  const [topicTitle, setTopicTitle] = useState('');
  const [color, setColor] = useState<string>(deckSwatches[0].hex);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const sending = useRef(false);

  // Its box goes while another topic is picked.
  useUnsavedText(topicTitle.trim() !== '');

  const choices = topicChoices(topics ?? []);
  const chosen = choices.find((choice) => topicValue(choice.id) === topic);
  const making = topic === newTopic;
  const name = title.trim();
  const canCreate = name !== '' && (!making || topicTitle.trim() !== '') && (topic === noTopic || making || !!chosen);

  const pick = (): TopicPick => (making ? { newId: ids.topic, title: topicTitle } : (chosen?.id ?? null));
  const where = making
    ? topicTitle.trim()
      ? `a new topic, ${topicTitle.trim()}`
      : 'a new topic'
    : (chosen?.path ?? 'no topic');

  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (sending.current || !canCreate) return;
    sending.current = true;
    setSaving(true);
    setFailed(false);
    try {
      await storage.write('createDeck', userId, { id: ids.deck, title: name, color, topic: pick() });
      onClose();
      navigate(`/decks/${ids.deck}`);
    } catch {
      setFailed(true);
    } finally {
      sending.current = false;
      setSaving(false);
    }
  };

  const items = [
    { value: noTopic, label: 'No topic' },
    ...choices.map((choice) => ({ value: topicValue(choice.id), label: choice.path })),
    { value: newTopic, label: 'New topic…' },
  ];

  return (
    <Dialog
      title="New deck"
      open
      onSubmit={create}
      onOpenChange={(open) => {
        // Closed mid-save, its result would close or navigate away from whatever came next.
        if (!open && !sending.current) onClose();
      }}
      footer={
        <>
          <span className="new-deck-summary">
            <span className="new-deck-swatch" style={{ background: color }} aria-hidden="true" />
            <span>
              <strong>{name || 'Your deck'}</strong> in {where}
            </span>
          </span>
          <span className="new-deck-buttons">
            <Button size="lg" disabled={saving} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="accent" size="lg" disabled={!canCreate || saving}>
              Create deck
            </Button>
          </span>
        </>
      }
    >
      <div className="new-deck">
        {failed && (
          <p role="alert" className="new-deck-problem">
            Memory Lab couldn’t create this deck. Nothing was changed. Try again.
          </p>
        )}
        <div className="new-deck-field">
          <label htmlFor={nameId}>Name</label>
          <input id={nameId} className="new-deck-input" value={title} autoFocus onChange={(event) => setTitle(event.target.value)} />
        </div>
        <div className="new-deck-field">
          <Select label="Topic" items={items} value={topic} onValueChange={setTopic} />
          {making && (
            <div className="new-deck-new-topic">
              <label htmlFor={topicNameId}>New topic name</label>
              <input
                id={topicNameId}
                className="new-deck-input"
                value={topicTitle}
                autoFocus
                onChange={(event) => setTopicTitle(event.target.value)}
              />
              <span className="new-deck-hint">Topics group decks in the sidebar. They’re one level deep.</span>
            </div>
          )}
        </div>
        <ColourPicker value={color} onChange={setColor} />
      </div>
    </Dialog>
  );
}
