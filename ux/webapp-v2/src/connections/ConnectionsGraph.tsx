import { useEffect, useRef } from 'react';

import { Button } from '../components/Button';
import { PlusIcon } from '../components/icons';
import { plural } from '../home/homeData';
import type { Graph, GraphNode } from './graph';
import { graphCanvas, type GraphCanvas } from './graphCanvas';

const zoomStep = 1.5;

const named = (node: GraphNode) => (node.unwritten ? `${node.title} (not written yet)` : node.title);

/**
 * The graph, drawn on a canvas. The notes are listed for the keyboard and screen readers too, out of sight: focusing
 * one marks it on the graph.
 */
export function ConnectionsGraph({ graph, onOpen }: { graph: Graph; onOpen: (node: GraphNode) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawn = useRef<GraphCanvas | null>(null);
  const opened = useRef(onOpen);

  useEffect(() => {
    opened.current = onOpen;
  });

  useEffect(() => {
    const canvas = graphCanvas(canvasRef.current!, (node) => opened.current(node));
    drawn.current = canvas;
    return () => {
      canvas.destroy();
      drawn.current = null;
    };
  }, []);

  useEffect(() => {
    drawn.current?.show(graph);
  }, [graph]);

  return (
    <div className="connections-graph">
      <canvas ref={canvasRef} role="img" aria-label={`Graph of ${plural(graph.nodes.length, 'note')}`} className="connections-canvas" />
      <ul aria-label="Notes in the graph" className="ml-visually-hidden connections-list">
        {graph.nodes.map((node) => (
          <li key={node.id}>
            <button
              type="button"
              onClick={() => onOpen(node)}
              onFocus={() => drawn.current?.focus(node.id)}
              onBlur={() => drawn.current?.focus(null)}
            >
              {named(node)}
            </button>{' '}
            <span data-links="">{node.linked.length > 0 ? `Linked to ${node.linked.join(', ')}` : 'No links'}</span>
          </li>
        ))}
      </ul>
      {graph.nodes.length === 0 && <p className="connections-empty">No connections to display</p>}
      <div className="connections-zoom">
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
      <div className="connections-key" aria-hidden="true">
        <span>
          <span className="connections-key-note" />
          Note
        </span>
        <span>
          <span className="connections-key-unwritten" />
          Not written yet
        </span>
        <span>Bigger = more links</span>
      </div>
    </div>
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
