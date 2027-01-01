import {
  connectionSentence,
  RELATION_NAMES,
  type DeckGroup,
  type Graph,
  type GraphLink,
  type GraphNode,
  type GraphPlace,
  type Grouping,
} from '@memorylab/core';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';

import { Button } from '../components/Button';
import { CloseIcon, PlusIcon } from '../components/icons';
import { useVisit } from '../frame/visits';
import { plural } from '../home/homeData';
import { graphCanvas, type GraphCanvas } from './graphCanvas';

const zoomStep = 1.5;
const placeKept = 'connections-graph';

const named = (node: GraphNode) => (node.unwritten ? `${node.title} (not written yet)` : node.title);

/**
 * The graph, drawn on a canvas. The notes and lines are listed for the keyboard and screen readers too, out of sight:
 * focusing a note marks it on the graph, and choosing a line selects it. Zoomed out, the decks are drawn in place of the
 * notes and listed before them, and choosing one zooms in to its notes.
 */
export function ConnectionsGraph({
  graph,
  grouping,
  empty,
  onOpen,
}: {
  graph: Graph;
  grouping: Grouping;
  empty: string;
  onOpen: (node: GraphNode) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawn = useRef<GraphCanvas | null>(null);
  const opened = useRef(onOpen);
  const kept = useVisit()?.kept;
  const lists = useRef<HTMLDivElement>(null);
  const [grouped, setGrouped] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const details = useRef<HTMLElement>(null);
  // The line's button in the list, when the keyboard chose it there, to go back to once its details close.
  const chosenFrom = useRef<HTMLElement | null>(null);
  const nodes = useMemo(() => new Map(graph.nodes.map((node) => [node.id, node])), [graph]);
  const selected = graph.links.find((link) => link.id === selectedId) ?? null;
  // The graph drops a line it no longer has, so it isn't selected again if it comes back.
  if (selectedId !== null && !selected) setSelectedId(null);

  useEffect(() => {
    opened.current = onOpen;
  });

  useEffect(() => {
    const canvas = graphCanvas(
      canvasRef.current!,
      (action) => {
        if ('open' in action) return opened.current(action.open);
        chosenFrom.current = null;
        setSelectedId(action.select?.id ?? null);
      },
      setGrouped,
      kept?.get(placeKept) as GraphPlace | undefined,
    );
    drawn.current = canvas;
    return () => {
      const place = canvas.place();
      if (place) kept?.set(placeKept, place);
      canvas.destroy();
      drawn.current = null;
    };
  }, []);

  useEffect(() => {
    drawn.current?.show(graph, grouping);
  }, [graph, grouping]);

  useEffect(() => {
    if (selectedId !== null && chosenFrom.current) details.current?.focus();
  }, [selectedId]);

  const select = (id: string | null) => {
    setSelectedId(id);
    drawn.current?.select(id);
  };
  const selectedNow = useRef(selectedId);
  useEffect(() => {
    selectedNow.current = selectedId;
  });

  const mark = useCallback((id: string | null) => drawn.current?.focus(id), []);
  const open = useCallback((node: GraphNode) => opened.current(node), []);
  const choose = useCallback((id: string, button: HTMLElement) => {
    chosenFrom.current = button;
    if (id === selectedNow.current) details.current?.focus();
    else select(id);
  }, []);

  const openDeck = (id: string) => {
    const note = drawn.current?.openDeck(id);
    // The decks' list goes as the notes show, and the keyboard would go with it.
    if (note) lists.current?.querySelector<HTMLElement>(`[data-note="${CSS.escape(note)}"]`)?.focus();
  };

  const close = () => {
    select(null);
    chosenFrom.current?.focus();
    chosenFrom.current = null;
  };

  return (
    <div className="connections-graph">
      <canvas ref={canvasRef} role="img" aria-label={`Graph of ${plural(graph.nodes.length, 'note')}`} className="connections-canvas" />
      <div ref={lists}>
        {grouped && <DeckList groups={grouping.groups} onOpen={openDeck} onMark={mark} />}
        <NoteLists graph={graph} nodes={nodes} onOpen={open} onChoose={choose} onMark={mark} />
      </div>
      {selected && <ConnectionDetails ref={details} link={selected} nodes={nodes} onClose={close} />}
      {graph.nodes.length === 0 && <p className="connections-empty">{empty}</p>}
      <div className="connections-zoom" data-over-graph="">
        <Button iconOnly aria-label="Zoom in" onClick={() => drawn.current?.zoom(zoomStep)}>
          <PlusIcon size={16} />
        </Button>
        <Button iconOnly aria-label="Zoom out" onClick={() => drawn.current?.zoom(1 / zoomStep)}>
          <MinusIcon />
        </Button>
        <Button iconOnly aria-label="Fit to screen" onClick={() => drawn.current?.fit()}>
          <FitIcon />
        </Button>
      </div>
      <div className="connections-key" data-over-graph="" aria-hidden="true">
        {grouped ? (
          <>
            <span>
              <span className="connections-key-note" />
              Deck
            </span>
            <span>Bigger = more notes</span>
            <span>Thicker = more connections</span>
          </>
        ) : (
          <>
            <span>
              <span className="connections-key-note" />
              Note
            </span>
            <span>
              <span className="connections-key-unwritten" />
              Not written yet
            </span>
            <span>Bigger = more links</span>
          </>
        )}
      </div>
    </div>
  );
}

function DeckList({ groups, onOpen, onMark }: { groups: DeckGroup[]; onOpen: (id: string) => void; onMark: (id: string | null) => void }) {
  return (
    <ul aria-label="Decks in the graph" className="ml-visually-hidden connections-list">
      {groups.map((group) => (
        <li key={group.id}>
          <button type="button" onClick={() => onOpen(group.id)} onFocus={() => onMark(group.id)} onBlur={() => onMark(null)}>
            {`${group.title}${group.kind === 'topic' ? ' (topic)' : ''}, ${plural(group.noteIds.length, 'note')}`}
          </button>{' '}
          <span>{group.linked.length > 0 ? `Linked to ${group.linked.join(', ')}` : 'No links'}</span>
        </li>
      ))}
    </ul>
  );
}

/** Drawn again only with a new graph: a large one has tens of thousands of buttons. */
const NoteLists = memo(function NoteLists({
  graph,
  nodes,
  onOpen,
  onChoose,
  onMark,
}: {
  graph: Graph;
  nodes: Map<string, GraphNode>;
  onOpen: (node: GraphNode) => void;
  onChoose: (id: string, button: HTMLElement) => void;
  onMark: (id: string | null) => void;
}) {
  return (
    <>
      <ul aria-label="Notes in the graph" className="ml-visually-hidden connections-list">
        {graph.nodes.map((node) => (
          <li key={node.id}>
            <button type="button" data-note={node.id} onClick={() => onOpen(node)} onFocus={() => onMark(node.id)} onBlur={() => onMark(null)}>
              {named(node)}
            </button>{' '}
            <span data-links="">{node.linked.length > 0 ? `Linked to ${node.linked.join(', ')}` : 'No links'}</span>
          </li>
        ))}
      </ul>
      <ul aria-label="Connections in the graph" className="ml-visually-hidden connections-list">
        {graph.links.map((link) => (
          <li key={link.id}>
            <button type="button" onClick={(event) => onChoose(link.id, event.currentTarget)} onFocus={() => onMark(link.id)} onBlur={() => onMark(null)}>
              {connectionSentence(named(nodes.get(link.source)!), link.relation, named(nodes.get(link.target)!))}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
});

function ConnectionDetails({
  ref,
  link,
  nodes,
  onClose,
}: {
  ref: RefObject<HTMLElement | null>;
  link: GraphLink;
  nodes: Map<string, GraphNode>;
  onClose: () => void;
}) {
  return (
    <section ref={ref} tabIndex={-1} aria-label="Connection" className="connections-details" data-over-graph="">
      <div className="connections-details-heading">
        <p className="connections-details-type">{link.relation ? RELATION_NAMES[link.relation] : 'No type yet'}</p>
        <Button iconOnly size="sm" aria-label="Close" onClick={onClose}>
          <CloseIcon size={14} />
        </Button>
      </div>
      <p className="connections-details-notes">{`${named(nodes.get(link.source)!)} → ${named(nodes.get(link.target)!)}`}</p>
      <p className="connections-details-reason">{link.reason ?? 'No reason yet'}</p>
    </section>
  );
}

function MinusIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
      <path d="M5 12h14" />
    </svg>
  );
}

function FitIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
    </svg>
  );
}
