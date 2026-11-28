import { Combobox as BaseCombobox } from '@base-ui/react/combobox';
import { useId, useState, type ReactNode } from 'react';
import { PlusIcon, SearchIcon } from './icons';
import './popup.css';
import './Combobox.css';

export type ComboboxGroup<Item> = { label: string; items: readonly Item[] };

type ItemSource<Item> =
  | { items: readonly Item[]; groups?: never }
  | { groups: readonly ComboboxGroup<Item>[]; items?: never };

export type ComboboxProps<Item> = ItemSource<Item> & {
  label: string;
  hideLabel?: boolean;
  placeholder?: string;
  itemKey: (item: Item) => string;
  // Used to filter, and shown in the input once an item is the value.
  itemLabel: (item: Item) => string;
  renderItem?: (item: Item) => ReactNode;
  // Matches the label anywhere, ignoring case and accents, unless replaced; null shows the items as given.
  filter?: ((item: Item, query: string) => boolean) | null;
  query?: string;
  onQueryChange?: (query: string) => void;
  onChoose: (item: Item) => void;
  // Passing a value, even null, makes this a picker that keeps the chosen item in its input.
  value?: Item | null;
  empty?: ReactNode;
  create?: { label: (query: string) => ReactNode; onCreate: (query: string) => void };
  // Shows the list under the input, always open, as in a search dialog.
  inline?: boolean;
  autoFocus?: boolean;
};

type Entry<Item> =
  | { kind: 'item'; key: string; label: string; item: Item }
  | { kind: 'create'; key: string; label: string; query: string };

type EntryGroup<Item> = { label: string; items: Entry<Item>[] };

export function Combobox<Item>(props: ComboboxProps<Item>) {
  const { label, hideLabel, placeholder, itemKey, itemLabel, renderItem, filter, onChoose, value, empty, create, inline, autoFocus } =
    props;
  const id = useId();
  const picker = value !== undefined;
  const chosen = value !== null && value !== undefined;
  const valueLabel = chosen ? itemLabel(value) : '';
  const [ownQuery, setOwnQuery] = useState(valueLabel);
  const [shownValueLabel, setShownValueLabel] = useState(valueLabel);
  if (picker && valueLabel !== shownValueLabel) {
    setShownValueLabel(valueLabel);
    setOwnQuery(valueLabel);
  }
  const query = props.query ?? ownQuery;
  const { contains } = BaseCombobox.useFilter();

  const setQuery = (next: string) => {
    setOwnQuery(next);
    props.onQueryChange?.(next);
  };

  const toEntry = (item: Item): Entry<Item> => ({ kind: 'item', key: itemKey(item), label: itemLabel(item), item });
  // A picker shows every item until the user types something other than its value.
  const filtering = filter !== null && query.trim() !== '' && !(chosen && query === valueLabel);
  const matches = (entry: Entry<Item>) =>
    !filtering || entry.kind === 'create' || (filter ? filter((entry as { item: Item }).item, query) : contains(entry, query, (e) => e.label));

  const trimmed = query.trim();
  const sourceItems = props.groups ? props.groups.flatMap((group) => group.items) : props.items;
  const named = sourceItems.some((item) => itemLabel(item).trim().toLocaleLowerCase() === trimmed.toLocaleLowerCase());
  const createEntry: Entry<Item> | undefined =
    create && trimmed && !named ? { kind: 'create', key: trimmed, label: trimmed, query: trimmed } : undefined;

  let entries: Entry<Item>[] | EntryGroup<Item>[];
  if (props.groups) {
    const groups = props.groups
      .map((group) => ({ label: group.label, items: group.items.map(toEntry).filter(matches) }))
      .filter((group) => group.items.length > 0);
    entries = createEntry ? [...groups, { label: '', items: [createEntry] }] : groups;
  } else {
    const flat = props.items.map(toEntry).filter(matches);
    entries = createEntry ? [...flat, createEntry] : flat;
  }

  const renderEntry = (entry: Entry<Item>) => (
    <BaseCombobox.Item key={`${entry.kind}:${entry.key}`} value={entry} className="ml-popup-item ml-combobox-item" data-kind={entry.kind}>
      {entry.kind === 'create' ? (
        <>
          <PlusIcon />
          {create?.label(entry.query)}
        </>
      ) : (
        (renderItem?.(entry.item) ?? entry.label)
      )}
    </BaseCombobox.Item>
  );

  const list = (
    <>
      <BaseCombobox.Empty className="ml-combobox-empty">{empty}</BaseCombobox.Empty>
      <BaseCombobox.List className="ml-combobox-list">
        {props.groups
          ? (group: EntryGroup<Item>) => (
              <BaseCombobox.Group key={group.label ? `group:${group.label}` : 'create'} items={group.items} className="ml-combobox-group">
                {group.label && <BaseCombobox.GroupLabel className="ml-popup-label">{group.label}</BaseCombobox.GroupLabel>}
                <BaseCombobox.Collection>{renderEntry}</BaseCombobox.Collection>
              </BaseCombobox.Group>
            )
          : renderEntry}
      </BaseCombobox.List>
    </>
  );

  return (
    <BaseCombobox.Root<Entry<Item>>
      items={entries}
      filter={null}
      autoHighlight
      inline={inline}
      open={inline ? true : undefined}
      inputValue={query}
      onInputValueChange={(next) => setQuery(next)}
      value={chosen ? toEntry(value) : null}
      itemToStringLabel={(entry) => entry.label}
      isItemEqualToValue={(a, b) => a.kind === b.kind && a.key === b.key}
      onValueChange={(entry) => {
        if (!entry) return;
        if (entry.kind === 'create') {
          create?.onCreate(entry.query);
          setQuery('');
          return;
        }
        onChoose(entry.item);
        setQuery(picker ? entry.label : '');
      }}
    >
      <div className="ml-combobox" data-inline={inline || undefined}>
        <label id={`${id}-label`} htmlFor={id} className={hideLabel || inline ? 'ml-visually-hidden' : 'ml-combobox-label'}>
          {label}
        </label>
        <div className="ml-combobox-field">
          {inline && <SearchIcon className="ml-combobox-search-icon" />}
          {/* Base UI hides the rest of the page from screen readers while the list is open, the label too. */}
          <BaseCombobox.Input id={id} aria-labelledby={`${id}-label`} placeholder={placeholder} className="ml-combobox-input" autoFocus={autoFocus} />
        </div>
        {inline ? (
          <div className="ml-combobox-inline-list">{list}</div>
        ) : (
          <BaseCombobox.Portal>
            <BaseCombobox.Positioner sideOffset={6} align="start">
              <BaseCombobox.Popup className="ml-popup ml-combobox-popup">{list}</BaseCombobox.Popup>
            </BaseCombobox.Positioner>
          </BaseCombobox.Portal>
        )}
      </div>
    </BaseCombobox.Root>
  );
}
