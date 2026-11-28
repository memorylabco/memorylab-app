import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Combobox } from './Combobox';

type Note = { id: string; title: string; deck: string };

const notes: Note[] = [
  { id: 'n1', title: 'Krebs cycle', deck: 'Cell Biology' },
  { id: 'n2', title: 'Electron transport chain', deck: 'Cell Biology' },
  { id: 'n3', title: 'Mitochondria — structure', deck: 'Cell Biology' },
  { id: 'n4', title: 'Mitochondrial inheritance', deck: 'Genetics' },
];

const noteProps = {
  itemKey: (note: Note) => note.id,
  itemLabel: (note: Note) => note.title,
};

describe('Combobox', () => {
  it('narrows the items to the typed text, highlights the first, and hands back the item chosen', async () => {
    const user = userEvent.setup();
    const onChoose = vi.fn();
    render(<Combobox label="Link a note" items={notes} {...noteProps} onChoose={onChoose} />);

    await user.type(screen.getByRole('combobox', { name: 'Link a note' }), 'mito');

    const options = await screen.findAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual([
      'Mitochondria — structure',
      'Mitochondrial inheritance',
    ]);
    await user.keyboard('{ArrowDown}{Enter}');
    expect(onChoose).toHaveBeenCalledWith(notes[3]);
  });

  it('is chosen from with a click', async () => {
    const user = userEvent.setup();
    const onChoose = vi.fn();
    render(<Combobox label="Link a note" items={notes} {...noteProps} onChoose={onChoose} />);

    await user.type(screen.getByRole('combobox', { name: 'Link a note' }), 'krebs');
    await user.click(await screen.findByRole('option', { name: 'Krebs cycle' }));

    expect(onChoose).toHaveBeenCalledWith(notes[0]);
  });

  it('shows its empty state when nothing matches', async () => {
    const user = userEvent.setup();
    render(
      <Combobox label="Link a note" items={notes} {...noteProps} onChoose={() => {}} empty="No notes match" />,
    );

    await user.type(screen.getByRole('combobox', { name: 'Link a note' }), 'photosynthesis');

    expect(await screen.findByText('No notes match')).toBeInTheDocument();
    expect(screen.queryAllByRole('option')).toEqual([]);
  });

  it('renders each item its own way, in labelled groups', async () => {
    const user = userEvent.setup();
    render(
      <Combobox
        label="Link a note"
        groups={[
          { label: 'Title matches', items: [notes[0]!] },
          { label: 'Related by meaning', items: [notes[1]!, notes[2]!] },
        ]}
        {...noteProps}
        filter={null}
        renderItem={(note) => (
          <>
            <strong>{note.title}</strong> <span>{note.deck}</span>
          </>
        )}
        onChoose={() => {}}
      />,
    );

    await user.click(screen.getByRole('combobox', { name: 'Link a note' }));

    const related = await screen.findByRole('group', { name: 'Related by meaning' });
    expect(within(related).getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Electron transport chain Cell Biology',
      'Mitochondria — structure Cell Biology',
    ]);
    expect(within(screen.getByRole('group', { name: 'Title matches' })).getByRole('option')).toHaveTextContent(
      'Krebs cycle',
    );
  });

  it('leaves filtering to the caller when given no filter, and reports the query', async () => {
    const user = userEvent.setup();
    function Search() {
      const [query, setQuery] = useState('');
      const results = query ? notes.filter((note) => note.deck === 'Genetics') : [];
      return (
        <Combobox
          label="Search"
          items={results}
          {...noteProps}
          filter={null}
          query={query}
          onQueryChange={setQuery}
          onChoose={() => {}}
        />
      );
    }
    render(<Search />);

    await user.type(screen.getByRole('combobox', { name: 'Search' }), 'inherit');

    expect(await screen.findByRole('option', { name: 'Mitochondrial inheritance' })).toBeInTheDocument();
    expect(screen.getAllByRole('option')).toHaveLength(1);
    expect(screen.getByRole('combobox', { name: 'Search' })).toHaveValue('inherit');
  });

  it('offers to create what was typed when no item has that name', async () => {
    const user = userEvent.setup();
    const onCreate = vi.fn();
    const onChoose = vi.fn();
    render(
      <Combobox
        label="Link a note"
        items={notes}
        {...noteProps}
        onChoose={onChoose}
        create={{ label: (query) => `Create note “${query}”`, onCreate }}
      />,
    );
    const input = screen.getByRole('combobox', { name: 'Link a note' });

    await user.type(input, 'kreb');
    expect(await screen.findByRole('option', { name: 'Create note “kreb”' })).toBeInTheDocument();
    await user.clear(input);
    await user.type(input, 'krebs cycle');
    await waitFor(() => expect(screen.queryByRole('option', { name: /Create note/ })).not.toBeInTheDocument());

    await user.clear(input);
    await user.type(input, 'glycolysis');
    await user.click(await screen.findByRole('option', { name: 'Create note “glycolysis”' }));

    expect(onCreate).toHaveBeenCalledWith('glycolysis');
    expect(onChoose).not.toHaveBeenCalled();
  });

  it('shows its list without being opened when inline, for a search that is always open', async () => {
    const user = userEvent.setup();
    const onChoose = vi.fn();
    const { container } = render(<Combobox label="Search" items={notes} {...noteProps} inline onChoose={onChoose} />);

    const list = screen.getByRole('listbox');
    expect(container).toContainElement(list);
    expect(within(list).getAllByRole('option')).toHaveLength(4);

    await user.type(screen.getByRole('combobox', { name: 'Search' }), 'chain');
    await user.keyboard('{Enter}');
    expect(onChoose).toHaveBeenCalledWith(notes[1]);
  });

  it('shows the chosen item in the input when it picks a value', async () => {
    const user = userEvent.setup();
    function DeckPicker() {
      const [deck, setDeck] = useState<Note | null>(notes[0]!);
      return <Combobox label="Deck" items={notes} {...noteProps} value={deck} onChoose={setDeck} />;
    }
    render(<DeckPicker />);
    const input = screen.getByRole('combobox', { name: 'Deck' });
    expect(input).toHaveValue('Krebs cycle');

    await user.clear(input);
    await user.type(input, 'electron');
    await user.click(await screen.findByRole('option', { name: 'Electron transport chain' }));

    await waitFor(() => expect(input).toHaveValue('Electron transport chain'));
  });

  it('follows a value changed from outside', async () => {
    const user = userEvent.setup();
    function DeckPicker() {
      const [deck, setDeck] = useState<Note | null>(notes[0]!);
      return (
        <>
          <Combobox label="Deck" items={notes} {...noteProps} value={deck} onChoose={setDeck} />
          <button onClick={() => setDeck(notes[2]!)}>Use the suggested deck</button>
        </>
      );
    }
    render(<DeckPicker />);

    await user.click(screen.getByRole('button', { name: 'Use the suggested deck' }));

    expect(screen.getByRole('combobox', { name: 'Deck' })).toHaveValue('Mitochondria — structure');
  });

  it('shows a chosen item that is a falsy value, such as 0', () => {
    render(
      <Combobox
        label="Deck"
        items={[0, 1]}
        itemKey={String}
        itemLabel={(n) => (n === 0 ? 'Ungrouped' : 'Biology')}
        value={0}
        onChoose={() => {}}
      />,
    );

    expect(screen.getByRole('combobox', { name: 'Deck' })).toHaveValue('Ungrouped');
  });

  it('keeps the create action apart from an item whose key looks like one', async () => {
    const user = userEvent.setup();
    const onCreate = vi.fn();
    const lookalike = { id: 'create:glycolysis', title: 'Glycolysis, in brief', deck: 'Cell Biology' };
    render(
      <Combobox
        label="Link a note"
        items={[lookalike]}
        {...noteProps}
        value={lookalike}
        onChoose={() => {}}
        create={{ label: (query) => `Create note “${query}”`, onCreate }}
      />,
    );
    const input = screen.getByRole('combobox', { name: 'Link a note' });

    await user.clear(input);
    await user.type(input, 'glycolysis');
    const create = await screen.findByRole('option', { name: 'Create note “glycolysis”' });
    expect(create).toHaveAttribute('aria-selected', 'false');
    await user.click(create);

    expect(onCreate).toHaveBeenCalledWith('glycolysis');
  });
});
