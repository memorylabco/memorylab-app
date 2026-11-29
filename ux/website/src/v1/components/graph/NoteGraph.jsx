import { useEffect, useRef, useCallback, useMemo } from 'react';
import {
  forceSimulation,
  forceLink,
  forceManyBody,
  forceCollide,
  forceX,
  forceY,
} from 'd3-force';
import { zoom as d3Zoom, zoomIdentity } from 'd3-zoom';
import { drag as d3Drag } from 'd3-drag';
import { select } from 'd3-selection';
import { easeQuadOut } from 'd3-ease';
import 'd3-transition';
import { findGhostTitles, buildLinks, buildDegreeMap } from './graphModel';

const NODE_RADIUS = 2;
const LABEL_FONT_SIZE = 4;
const MAX_LABEL_WIDTH = 100; // graph units — wraps long titles across multiple lines
const LABEL_LINE_HEIGHT = LABEL_FONT_SIZE + 2;
const LABEL_FULL_ALPHA_ZOOM = 4; // labels fully opaque above this zoom
const LABEL_ZERO_ZOOM = 2;       // labels fully transparent below this zoom (except hovered)
const MIN_LABEL_SCREEN_PX = 14;    // hovered label never rendered smaller than this on screen
const HIT_RADIUS = NODE_RADIUS * 2;
const FADE_DURATION = 100; // ms

// RGB color constants for interpolation
const C_NODE_DEFAULT  = [117, 117, 117]; // #757575
const C_NODE_DIMMED   = [212, 212, 212]; // #d4d4d4
const C_EDGE_DEFAULT  = [204, 204, 204]; // #cccccc
const C_EDGE_DIMMED   = [235, 235, 235]; // #ebebeb
const C_LABEL_DEFAULT = [85,  85,  85 ]; // #555555
const C_LABEL_DIMMED  = [212, 212, 212]; // #d4d4d4

// Linear-interpolates between two [r,g,b] triples by t (0..1), returns a CSS rgb() string.
// Drives the hover/dim crossfade for nodes, edges, and labels in drawFrame.
function lerpRgb([r1, g1, b1], [r2, g2, b2], t) {
  return `rgb(${Math.round(r1 + (r2 - r1) * t)},${Math.round(g1 + (g2 - g1) * t)},${Math.round(b1 + (b2 - b1) * t)})`;
}

// Break a title into lines that fit within maxWidth (in current canvas units).
// Needs a live canvas ctx to measure text — canvas has no built-in text wrapping.
function wrapText(ctx, text, maxWidth) {
  const words = text.split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(test).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

// Converts the hoverColor prop ("#rrggbb") into an [r,g,b] array to match the RGB
// constants above; falls back to C_NODE_DEFAULT if hex is missing or malformed.
function parseHex(hex) {
  if (!hex || hex[0] !== '#' || hex.length < 7) return C_NODE_DEFAULT;
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}

// Node radius scales with degree (sqrt-scaled past a degree of 2) so hub nodes render
// bigger without becoming wildly oversized. Shared between drawFrame's rendering and
// forceCollide's physical radius so the collision boundary always matches what's drawn —
// otherwise a well-connected node can render larger than the personal space the
// simulation reserves for it, letting neighbors sit closer than they visually should.
function nodeRadiusFor(degree) {
  return NODE_RADIUS + Math.sqrt(Math.max(0, degree - 2)) * 0.5;
}

// Bounding box {minX, maxX, minY, maxY} over a set of nodes' positions. Feeds
// computeFitTransform, which fits the camera to whichever node set is passed in.
function computeBounds(nodes) {
  return nodes.reduce(
    (b, n) => ({
      minX: Math.min(b.minX, n.x ?? 0), maxX: Math.max(b.maxX, n.x ?? 0),
      minY: Math.min(b.minY, n.y ?? 0), maxY: Math.max(b.maxY, n.y ?? 0),
    }),
    { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity }
  );
}

// The camera transform that fits `bounds` within a W×H viewport, padded, capped at 4x zoom.
function computeFitTransform(bounds, W, H) {
  const { minX, maxX, minY, maxY } = bounds;
  const graphW = maxX - minX;
  const graphH = maxY - minY;
  if (graphW < 1 || graphH < 1) {
    return zoomIdentity.translate(W / 2, H / 2).scale(4);
  }
  const padding = 60;
  const fitScale = Math.min((W - padding * 2) / graphW, (H - padding * 2) / graphH, 4);
  return zoomIdentity
    .translate(W / 2 - ((minX + maxX) / 2) * fitScale, H / 2 - ((minY + maxY) / 2) * fitScale)
    .scale(fitScale);
}

/**
 * NoteGraph — Obsidian-style force-directed note link graph.
 * Renders to Canvas for smooth performance at large node counts.
 *
 * Simulates and renders exactly the `notes` it's given — synthesizes a ghost node for
 * any unresolved `[[title]]` reference within that set. When the set changes (filtering,
 * note created/deleted, focus), the layout reflows and the camera re-fits to match,
 * smoothly for incremental changes.
 *
 * @param {Array}    props.notes          - Array of NoteDocument objects to simulate/render
 * @param {Function} props.onNoteClick    - (noteId: string) => void
 * @param {string}   props.hoverColor     - Fill color for the hovered node
 * @param {string}   props.focusedNodeId  - Node to permanently highlight in primary color
 */
const NoteGraph = ({ notes = [], onNoteClick, hoverColor, refreshKey = 0, focusedNodeId = null }) => {
  const canvasRef = useRef(null);
  const nodesRef = useRef([]);
  const linksRef = useRef([]);
  const simulationRef = useRef(null);
  const txRef = useRef({ x: 0, y: 0, k: 1 });
  const cameraReadyRef = useRef(false); // true once txRef holds a real computed transform, not just its initial default
  const zoomBehaviorRef = useRef(null);
  const isDraggingRef = useRef(false);
  const hoveredNodeIdRef = useRef(null);
  const degreeMapRef = useRef(new Map());
  const graphBoundsRef = useRef(null); // bounds used for zoom-to-fit; updated after simulation convergence and after drag
  const prevCanvasSizeRef = useRef({ w: 0, h: 0 }); // tracks last known CSS canvas size for resize translation compensation

  // Refs so drawFrame/zoom filter always read the latest prop values without
  // needing to be re-created (avoids re-attaching d3-zoom on every render).
  const hoverColorRef = useRef(hoverColor);
  const hoverColorRgbRef = useRef(parseHex(hoverColor));
  const onNoteClickRef = useRef(onNoteClick);
  const focusedNodeIdRef = useRef(focusedNodeId);
  const prevFocusedNodeIdRef = useRef(focusedNodeId); // tracks last-seen focusedNodeId so the focus-fit effect only fires on a real transition
  useEffect(() => {
    hoverColorRef.current = hoverColor;
    hoverColorRgbRef.current = parseHex(hoverColor);
  }, [hoverColor]);
  useEffect(() => { onNoteClickRef.current = onNoteClick; }, [onNoteClick]);

  // Fade animation: dimProgress 0 = no dimming, 1 = full dimming
  const dimProgressRef = useRef(0);
  const animRafRef = useRef(null);

  // Smooth zoom: targetTxRef accumulates wheel input across rapid events.
  const targetTxRef = useRef({ x: 0, y: 0, k: 1 });

  useEffect(() => () => {
    if (animRafRef.current) cancelAnimationFrame(animRafRef.current);
  }, []);

  // Stable key that only changes when nodes are added or removed.
  const noteIdsKey = useMemo(
    () => notes.map(n => n.id).sort().join(','),
    [notes]
  );

  // Paint all nodes and edges directly to the canvas — called from the simulation
  // tick, zoom handler, and hover changes instead of triggering a React re-render.
  const drawFrame = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Skip painting until the camera has a real, computed transform at least once —
    // otherwise txRef.current is still its {x:0,y:0,k:1} default and nodes would
    // flash at the literal top-left origin before the first fit/follow step runs.
    if (!cameraReadyRef.current) return;
    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const { x, y, k } = txRef.current;
    const nodes = nodesRef.current;
    const links = linksRef.current;
    const hoveredId = hoveredNodeIdRef.current;
    const focusedId = focusedNodeIdRef.current;
    const hColor = hoverColorRef.current;
    const hColorRgb = hoverColorRgbRef.current;
    const dim = dimProgressRef.current;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (nodes.length === 0) {
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.fillStyle = '#aaa';
      ctx.font = '14px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('No connections to display', canvas.width / dpr / 2, canvas.height / dpr / 2);
      ctx.restore();
      return;
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.translate(x, y);
    ctx.scale(k, k);

    // Compute which nodes and edges are connected to the hovered node.
    const connectedNodeIds = new Set();
    const connectedLinkSet = new Set();
    if (hoveredId) {
      links.forEach((link, i) => {
        const srcId = typeof link.source === 'object' ? link.source.id : link.source;
        const tgtId = typeof link.target === 'object' ? link.target.id : link.target;
        if (srcId === hoveredId || tgtId === hoveredId) {
          connectedLinkSet.add(i);
          connectedNodeIds.add(srcId === hoveredId ? tgtId : srcId);
        }
      });
    }

    // Interpolated colors based on dim progress
    const edgeDimColor       = lerpRgb(C_EDGE_DEFAULT,  C_EDGE_DIMMED,   dim);
    const edgeHighlightColor = lerpRgb(C_EDGE_DEFAULT,  hColorRgb,       dim);
    const nodeDimColor       = lerpRgb(C_NODE_DEFAULT,  C_NODE_DIMMED,   dim);
    const labelDimColor      = lerpRgb(C_LABEL_DEFAULT, C_LABEL_DIMMED,  dim);

    // Edges — two batched paths: dimmed first, then highlighted on top.
    ctx.lineWidth = 1 / k;
    const resolvedLinks = links.map(link => ({
      src: typeof link.source === 'object' ? link.source : nodes.find(n => n.id === link.source),
      tgt: typeof link.target === 'object' ? link.target : nodes.find(n => n.id === link.target),
    }));

    const nodeRadius = (id) => nodeRadiusFor(degreeMapRef.current.get(id) ?? 0);

    ctx.beginPath();
    ctx.strokeStyle = edgeDimColor;
    resolvedLinks.forEach(({ src, tgt }, i) => {
      if (!src || !tgt || connectedLinkSet.has(i)) return;
      ctx.moveTo(src.x ?? 0, src.y ?? 0);
      ctx.lineTo(tgt.x ?? 0, tgt.y ?? 0);
    });
    ctx.stroke();

    if (connectedLinkSet.size > 0) {
      ctx.beginPath();
      ctx.strokeStyle = edgeHighlightColor;
      connectedLinkSet.forEach(i => {
        const { src, tgt } = resolvedLinks[i];
        if (!src || !tgt) return;
        ctx.moveTo(src.x ?? 0, src.y ?? 0);
        ctx.lineTo(tgt.x ?? 0, tgt.y ?? 0);
      });
      ctx.stroke();
    }

    // Nodes
    nodes.forEach(node => {
      const isHovered = hoveredId === node.id;
      const isFocused = focusedId === node.id;
      const isConnected = connectedNodeIds.has(node.id);
      const r = (isHovered || isFocused) ? nodeRadius(node.id) * 1.2 : nodeRadius(node.id);
      ctx.beginPath();
      ctx.arc(node.x ?? 0, node.y ?? 0, r, 0, Math.PI * 2);
      if (node.isPending) {
        ctx.fillStyle = isHovered ? hColor : `rgb(${C_NODE_DIMMED.join(',')})`;
        ctx.fill();
        ctx.save();
        ctx.setLineDash([2 / k, 1.5 / k]);
        ctx.lineWidth = 1.5 / k;
        ctx.strokeStyle = isHovered ? hColor : '#9e9e9e';
        ctx.stroke();
        ctx.restore();
      } else {
        if (isHovered || isFocused) {
          ctx.fillStyle = hColor;
        } else if (isConnected) {
          ctx.fillStyle = '#757575';
        } else {
          ctx.fillStyle = nodeDimColor;
        }
        ctx.fill();
      }
    });

    // Labels: fade out as zoom decreases (Obsidian-style); hovered node always shown.
    // labelAlpha: 0 below LABEL_ZERO_ZOOM, 1 above LABEL_FULL_ALPHA_ZOOM, linear in between.
    const labelAlpha = Math.max(0, Math.min(1, (k - LABEL_ZERO_ZOOM) / (LABEL_FULL_ALPHA_ZOOM - LABEL_ZERO_ZOOM)));

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    nodes.forEach(node => {
      const isHovered = hoveredId === node.id;
      const isFocused = focusedId === node.id;
      const isConnected = connectedNodeIds.has(node.id);

      if (isHovered || isFocused) {
        // Hovered/focused node: always visible, font size floored at MIN_LABEL_SCREEN_PX screen pixels.
        const fontSize = Math.max(LABEL_FONT_SIZE, MIN_LABEL_SCREEN_PX / k);
        const lineHeight = fontSize + 2;
        ctx.globalAlpha = 1;
        ctx.font = `${fontSize}px sans-serif`;
        ctx.fillStyle = '#555';
        const r = nodeRadius(node.id) * 1.2;
        const baseY = (node.y ?? 0) + r + 16 / k + dim * NODE_RADIUS * 0.4;
        const lines = wrapText(ctx, node.title, MAX_LABEL_WIDTH);
        lines.forEach((line, i) => ctx.fillText(line, node.x ?? 0, baseY + i * lineHeight));
      } else {
        if (labelAlpha === 0) return;
        ctx.globalAlpha = labelAlpha;
        ctx.font = `${LABEL_FONT_SIZE}px sans-serif`;
        ctx.fillStyle = isConnected ? '#555' : labelDimColor;
        const baseY = (node.y ?? 0) + NODE_RADIUS + 2;
        const lines = wrapText(ctx, node.title, MAX_LABEL_WIDTH);
        lines.forEach((line, i) => ctx.fillText(line, node.x ?? 0, baseY + i * LABEL_LINE_HEIGHT));
      }
    });
    ctx.globalAlpha = 1;

    ctx.restore();
  }, []);

  // Sync focusedNodeId ref and repaint. Placed after drawFrame to avoid TDZ.
  useEffect(() => { focusedNodeIdRef.current = focusedNodeId; drawFrame(); }, [focusedNodeId, drawFrame]);

  // Compensate translation for canvas size change so the current view center stays
  // at the canvas center. Preserves both zoom scale and pan position.
  // newX = x + (newW - oldW) / 2  — shifts by half the width delta
  const applyZoomCenter = useCallback(() => {
    const canvas = canvasRef.current;
    const zoomBehavior = zoomBehaviorRef.current;
    if (!canvas || !zoomBehavior) return;
    const dpr = window.devicePixelRatio || 1;
    const W = canvas.width / dpr;
    const H = canvas.height / dpr;
    if (W < 1 || H < 1) return;

    const { w: prevW, h: prevH } = prevCanvasSizeRef.current;
    if (prevW < 1 || prevH < 1) { applyZoomFit(); return; } // first visible frame — fit instead of delta

    const { x, y, k } = txRef.current;
    select(canvas).call(
      zoomBehavior.transform,
      zoomIdentity.translate(x + (W - prevW) / 2, y + (H - prevH) / 2).scale(k)
    );
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // One-shot zoom-to-fit using the bounds stored from the last converged simulation.
  // Used only for the "canvas just became visible after being hidden" case (see
  // applyZoomCenter below) — any fit driven by an active simulation transition
  // (mount, Refresh, focus) instead goes through the continuous camera-follow
  // mechanism below, so the camera tracks the real, visible settling animation
  // rather than snapping to a single precomputed snapshot.
  const applyZoomFit = useCallback(() => {
    const canvas = canvasRef.current;
    const zoomBehavior = zoomBehaviorRef.current;
    if (!canvas || !zoomBehavior) return;
    const dpr = window.devicePixelRatio || 1;
    const W = canvas.width / dpr;
    const H = canvas.height / dpr;
    if (W < 1 || H < 1) return;

    const bounds = graphBoundsRef.current;
    // bounds is null when the background simulation (e.g. a full reset that ran
    // entirely while the canvas was hidden) hasn't settled yet — there's nothing
    // real to fit to. Leave cameraReadyRef false so followStep's next tick SNAPS
    // to the live in-progress layout instead of treating this no-op as having
    // established a real camera position (which would make it lerp from the
    // meaningless {0,0,1} default instead).
    if (!bounds) { drawFrame(); return; }

    cameraReadyRef.current = true;
    select(canvas).call(zoomBehavior.transform, computeFitTransform(bounds, W, H));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Continuous camera-follow: while cameraFollowRef is set, every simulation tick
  // (see tickHandler below) recomputes the fit target from the tracked nodes'
  // CURRENT live positions and eases the camera a step closer — rather than fitting
  // once to a precomputed/predicted snapshot. This is what lets the camera arrive
  // smoothly at the right place while the real, visible explode/settle animation
  // plays out untouched, for both a full reset (track every node) and a focus
  // transition (track just the focused neighborhood, surviving any later rebuild
  // that narrows the node set down to match).
  const cameraFollowRef = useRef(null); // null | { all: true } | { ids: Set<string> }
  const FOLLOW_LERP = 0.12;

  const followStep = useCallback(() => {
    const follow = cameraFollowRef.current;
    if (!follow) return;
    const canvas = canvasRef.current;
    const zoomBehavior = zoomBehaviorRef.current;
    if (!canvas || !zoomBehavior) return;
    const dpr = window.devicePixelRatio || 1;
    const W = canvas.width / dpr;
    const H = canvas.height / dpr;
    if (W < 1 || H < 1) return; // hidden — resize()'s first-visible-frame path will fit once it's shown

    const trackedNodes = follow.all
      ? nodesRef.current
      : nodesRef.current.filter(n => follow.ids.has(n.id));
    if (trackedNodes.length === 0) return;

    const target = computeFitTransform(computeBounds(trackedNodes), W, H);

    if (!cameraReadyRef.current) {
      // No real previous camera position exists yet — txRef.current is still its
      // meaningless {0,0,1} default, not an actual prior framing. Snap straight to
      // the first computed target instead of lerping from that default, which would
      // otherwise look like the camera flying in from the corner on every fresh load.
      cameraReadyRef.current = true;
      select(canvas).call(zoomBehavior.transform, target);
      return;
    }

    const { x, y, k } = txRef.current;
    select(canvas).call(
      zoomBehavior.transform,
      zoomIdentity
        .translate(x + (target.x - x) * FOLLOW_LERP, y + (target.y - y) * FOLLOW_LERP)
        .scale(k + (target.k - k) * FOLLOW_LERP)
    );
  }, []);

  // Simulation tick handler: advance the follow camera, then paint the frame.
  const tickHandler = useCallback(() => {
    followStep();
    drawFrame();
  }, [followStep, drawFrame]);

  // Resize the backing buffer to match CSS size × devicePixelRatio so the canvas
  // is sharp on retina screens and adapts when the panel is resized.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      const { width, height } = canvas.getBoundingClientRect();
      const w = Math.round(width * dpr);
      const h = Math.round(height * dpr);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      if (width >= 1 && height >= 1) {
        applyZoomCenter(); // reads prevCanvasSizeRef (old size) and canvas.width/height (new size)
        prevCanvasSizeRef.current = { w: width, h: height };
      } else {
        drawFrame();
      }
    };

    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();
    return () => ro.disconnect();
  }, [drawFrame, applyZoomCenter]);

  // Set up d3-zoom. Declared before the simulation effect so zoomBehaviorRef is
  // ready when the simulation needs to apply the initial fit-to-screen transform.
  useEffect(() => { // eslint-disable-line react-hooks/exhaustive-deps
    const canvas = canvasRef.current;
    if (!canvas) return;

    const zoomBehavior = d3Zoom()
      .scaleExtent([0.1, 16])
      .filter((event) => {
        // Block pan/zoom when the pointer lands on a node — the pointer handlers
        // take over for node drag. Pinch (2 touches) always passes through.
        if (event.type === 'mousedown' || event.type === 'pointerdown') {
          const rect = canvas.getBoundingClientRect();
          const { x, y, k } = txRef.current;
          const gx = (event.clientX - rect.left - x) / k;
          const gy = (event.clientY - rect.top - y) / k;
          const onNode = nodesRef.current.some(n => {
            const dx = (n.x ?? 0) - gx, dy = (n.y ?? 0) - gy;
            return dx * dx + dy * dy <= HIT_RADIUS * HIT_RADIUS;
          });
          if (onNode) return false;
        }
        if (event.type === 'touchstart' && event.touches.length === 1) {
          const rect = canvas.getBoundingClientRect();
          const { x, y, k } = txRef.current;
          const touch = event.touches[0];
          const gx = (touch.clientX - rect.left - x) / k;
          const gy = (touch.clientY - rect.top - y) / k;
          const onNode = nodesRef.current.some(n => {
            const dx = (n.x ?? 0) - gx, dy = (n.y ?? 0) - gy;
            return dx * dx + dy * dy <= HIT_RADIUS * HIT_RADIUS;
          });
          if (onNode) return false;
        }
        if (event.type === 'wheel') return false; // handled by our own wheel listener
        return !event.ctrlKey && !event.button;
      })
      .on('start', (event) => {
        // d3-zoom only interrupts transitions named "zoom" internally; our transition
        // is named 'wheel-zoom' so it keeps running when a pan starts. Cancel it here
        // so its final frame cannot snap the view back to the stale transition target.
        select(canvas).interrupt('wheel-zoom');
        // 'start' also fires for OUR OWN programmatic zoomBehavior.transform() calls
        // (followStep, applyZoomFit, applyZoomCenter all use it) — those carry no
        // sourceEvent. Only a real user gesture (mousedown/touchstart/etc., which has
        // one) should override the auto-follow camera; otherwise follow would disarm
        // itself on its own very first tick.
        if (event.sourceEvent) cameraFollowRef.current = null;
      })
      .on('zoom', (event) => {
        // Fires on every interpolation frame (transition or direct pan).
        const { x, y, k } = event.transform;
        txRef.current = { x, y, k };
        // Keep target in sync for pan/fit, but not during wheel-zoom transitions
        // (wheel handler owns targetTxRef while animating so accumulation works correctly).
        if (!isWheelZooming) targetTxRef.current = { x, y, k };
        drawFrame();
      });

    select(canvas).call(zoomBehavior);
    zoomBehaviorRef.current = zoomBehavior;

    let isWheelZooming = false;

    // Wheel events: accumulate into targetTxRef, then re-target the named transition
    // each tick WITHOUT calling interrupt(). A named transition ('wheel-zoom') is
    // re-targeted smoothly by d3-transition when called again mid-flight, giving
    // Obsidian-style continuous smooth zoom instead of snap-and-restart.
    const onWheel = (event) => {
      event.preventDefault();
      cameraFollowRef.current = null; // manual zoom always takes priority over auto-follow
      const t = targetTxRef.current;
      const delta = -event.deltaY * (event.deltaMode === 1 ? 0.16 : event.deltaMode ? 3.5 : 0.007)
        * (event.ctrlKey ? 10 : 1);
      const factor = Math.pow(2, delta);
      const newK = Math.max(0.1, Math.min(16, t.k * factor));
      const rect = canvas.getBoundingClientRect();
      const px = event.clientX - rect.left;
      const py = event.clientY - rect.top;
      targetTxRef.current = {
        x: px - (px - t.x) * (newK / t.k),
        y: py - (py - t.y) * (newK / t.k),
        k: newK,
      };
      isWheelZooming = true;
      select(canvas)
        .transition('wheel-zoom')
        .duration(300)
        .ease(easeQuadOut)
        .on('end interrupt', () => {
          isWheelZooming = false;
          // Sync target to actual current position so the next wheel zoom
          // computes from where we really are, not the stale final target.
          targetTxRef.current = { ...txRef.current };
        })
        .call(zoomBehavior.transform, zoomIdentity
          .translate(targetTxRef.current.x, targetTxRef.current.y)
          .scale(targetTxRef.current.k));
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });

    return () => {
      isWheelZooming = false; // prevent stale flag if canvas unmounts mid-transition
      select(canvas).on('.zoom', null);
      canvas.removeEventListener('wheel', onWheel);
      zoomBehaviorRef.current = null;
    };
  }, [drawFrame]); // eslint-disable-line react-hooks/exhaustive-deps

  // Explicit refresh: clear stored positions so the rebuild below sees an empty
  // prevNodeMap and performs a full phyllotaxis reset + zoom-fit.
  // This effect is declared before the rebuild effect so it runs first within the
  // same render (React executes useEffect hooks in declaration order).
  useEffect(() => {
    nodesRef.current = [];
  }, [refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // (Re)build simulation only when the set of notes changes (nodes added/removed).
  useEffect(() => {
    const prevNodeMap = new Map(
      nodesRef.current.map(n => [n.id, { x: n.x, y: n.y }])
    );
    // Initial load or explicit refresh (positions cleared above): full reset.
    // Incremental change (note created/deleted): keep existing positions so the
    // graph doesn't jump — new nodes start near the center and settle via forces.
    const isFullReset = prevNodeMap.size === 0;

    // Synthesize a ghost node for every unresolved [[title]] reference that doesn't
    // match a real note id — keeps them as stable, persistently-positioned graph
    // members (same as real notes) rather than something GraphCore re-derives per filter.
    const realNoteIds = new Set(notes.map(n => n.id));
    const ghostTitles = findGhostTitles(notes, realNoteIds);

    const nodeEntries = [
      ...notes.map(n => ({ id: n.id, title: n.title || 'Untitled', isPending: false })),
      ...[...ghostTitles].map(([id, title]) => ({ id, title, isPending: true })),
    ];

    const nodes = nodeEntries.map(entry => {
      const prev = prevNodeMap.get(entry.id);
      return {
        id: entry.id,
        title: entry.title,
        isPending: entry.isPending,
        x: prev?.x ?? (Math.random() - 0.5) * 100,
        y: prev?.y ?? (Math.random() - 0.5) * 100,
      };
    });

    const allNodeIds = new Set(nodeEntries.map(e => e.id));
    const links = buildLinks(notes, allNodeIds);

    nodesRef.current = nodes;
    linksRef.current = links;
    degreeMapRef.current = buildDegreeMap(links);

    if (simulationRef.current) simulationRef.current.stop();

    const sim = forceSimulation(nodes)
      .velocityDecay(0.25) // less friction than d3's default 0.4 — a push carries further before settling
      .force('link', forceLink(links).id(d => d.id).distance(30))
      .force('charge', forceManyBody().strength(-80))
      .force('x', forceX(0).strength(0.15))
      .force('y', forceY(0).strength(0.15))
      .force('collide', forceCollide(NODE_RADIUS + 3).iterations(3))
      .stop();

    // A full reset (mount / explicit Refresh) seeds a tight phyllotaxis cluster and
    // arms the camera to follow every node as the simulation explodes outward and
    // settles. Incremental changes (filter toggled, note created/deleted) leave
    // cameraFollowRef untouched — if a focus is active, the focus effect already
    // armed it on the focused neighborhood, and it naturally keeps tracking that
    // same neighborhood through this rebuild even as the node set narrows; if no
    // focus is active, the camera correctly stays put while the layout reflows.
    if (isFullReset) {
      const goldenAngle = Math.PI * (3 - Math.sqrt(5));
      nodes.forEach((n, i) => {
        const r = 10 * Math.sqrt(0.5 + i);
        n.x = r * Math.cos(i * goldenAngle);
        n.y = r * Math.sin(i * goldenAngle);
      });
      if (nodes.length > 0) {
        cameraFollowRef.current = { all: true };
      } else {
        // Nothing to fit a camera to. Mark it ready immediately instead of waiting on
        // applyZoomFit's bounds-from-simulation-end: with zero nodes that 'end' event
        // still only fires once alpha fully decays (~5s), and on a page where the canvas
        // is visible from mount, the very first resize()'s applyZoomFit call races ahead
        // of it and finds graphBoundsRef still null — leaving cameraReadyRef false forever
        // and drawFrame's guard permanently blocking the "No connections to display" text.
        cameraFollowRef.current = null;
        cameraReadyRef.current = true;
        drawFrame();
      }
    }

    sim.alpha(isFullReset ? 1 : 0.3).on('tick', tickHandler).on('end', () => {
      // Keep a snapshot of real, settled bounds for applyZoomFit's "canvas just
      // became visible after being hidden" case, so it never needs to guess from
      // an unconverged layout.
      graphBoundsRef.current = computeBounds(nodesRef.current);
      cameraFollowRef.current = null;
    }).restart();
    simulationRef.current = sim;
    return () => {
      if (animRafRef.current) cancelAnimationFrame(animRafRef.current);
      sim.stop();
    };
  }, [noteIdsKey, refreshKey, tickHandler]); // eslint-disable-line react-hooks/exhaustive-deps

  // Update node titles, links, and ghost membership in place when note content changes,
  // without restarting the simulation. Real-note membership changes always go through
  // the rebuild effect above (noteIdsKey); this effect only ever needs to add/remove
  // GHOST nodes here, since a ghost can appear/disappear purely from a content edit
  // (e.g. typing a new [[Title]]) with no real note id ever changing.
  useEffect(() => {
    if (!simulationRef.current) return;

    const nodeMap = new Map(nodesRef.current.map(n => [n.id, n]));
    notes.forEach(note => {
      const node = nodeMap.get(note.id);
      if (node) {
        node.title = note.title || 'Untitled';
        node.isPending = false;
      }
    });

    const realNoteIds = new Set(notes.map(n => n.id));
    const ghostTitles = findGhostTitles(notes, realNoteIds);

    const currentNodes = nodesRef.current;
    const survivingNodes = currentNodes.filter(n => !n.isPending || ghostTitles.has(n.id));
    const existingGhostIds = new Set(survivingNodes.filter(n => n.isPending).map(n => n.id));
    const newGhostNodes = [...ghostTitles]
      .filter(([id]) => !existingGhostIds.has(id))
      .map(([id, title]) => ({
        id, title, isPending: true,
        x: (Math.random() - 0.5) * 100,
        y: (Math.random() - 0.5) * 100,
      }));
    const nodesChanged = survivingNodes.length !== currentNodes.length || newGhostNodes.length > 0;
    const updatedNodes = nodesChanged ? [...survivingNodes, ...newGhostNodes] : survivingNodes;
    if (nodesChanged) {
      nodesRef.current = updatedNodes;
      simulationRef.current.nodes(updatedNodes); // re-initializes attached forces against the new node list
    }

    const allNodeIds = new Set(updatedNodes.map(n => n.id));
    const newLinks = buildLinks(notes, allNodeIds);

    const oldLinks = linksRef.current;
    // Canonical undirected key: smaller id first, so order of source/target doesn't matter.
    const linkKey = (l) => {
      const src = typeof l.source === 'object' ? l.source.id : l.source;
      const tgt = typeof l.target === 'object' ? l.target.id : l.target;
      return src < tgt ? `${src}:${tgt}` : `${tgt}:${src}`;
    };
    const oldLinkSet = new Set(oldLinks.map(linkKey));
    const linksChanged =
      oldLinks.length !== newLinks.length ||
      newLinks.some(l => !oldLinkSet.has(linkKey(l)));

    if (linksChanged || nodesChanged) {
      linksRef.current = newLinks;
      degreeMapRef.current = buildDegreeMap(newLinks);
      simulationRef.current.force('link').links(newLinks);
      // No camera fit here — a ghost appearing/disappearing from a content edit never
      // moves the camera, same as any other incremental change (see rebuild effect).
      simulationRef.current.alpha(Math.max(simulationRef.current.alpha(), 0.1)).restart();
    } else {
      drawFrame();
    }
  }, [notes, drawFrame]); // eslint-disable-line react-hooks/exhaustive-deps

  // Arm the camera to follow the focused note's neighborhood on a real focus
  // transition (never on defocus, which must never move the camera — see the two
  // effects above). This is the one deliberate "take me there" navigation action;
  // everything else only ever reflows the layout in place. The neighbor-id set is
  // snapshotted once here from this component's own already-current linksRef, but
  // tickHandler's followStep re-resolves their positions fresh every tick — so it
  // keeps tracking correctly even through a later rebuild that narrows nodesRef
  // down to just this neighborhood (e.g. GraphCore's focus-driven search filter).
  useEffect(() => {
    const prev = prevFocusedNodeIdRef.current;
    prevFocusedNodeIdRef.current = focusedNodeId;
    if (focusedNodeId === prev) return;

    if (focusedNodeId == null) {
      cameraFollowRef.current = null; // defocus never moves the camera
      return;
    }

    const neighborIds = new Set([focusedNodeId]);
    linksRef.current.forEach(link => {
      const src = typeof link.source === 'object' ? link.source.id : link.source;
      const tgt = typeof link.target === 'object' ? link.target.id : link.target;
      if (src === focusedNodeId) neighborIds.add(tgt);
      if (tgt === focusedNodeId) neighborIds.add(src);
    });
    cameraFollowRef.current = { ids: neighborIds };

    // The simulation may already be fully settled (no more ticks firing), in
    // which case followStep would never get a chance to run — nudge it awake.
    const sim = simulationRef.current;
    if (sim) sim.alpha(Math.max(sim.alpha(), 0.3)).restart();
  }, [focusedNodeId]);

  const getNodeAtPoint = useCallback((clientX, clientY) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const { x, y, k } = txRef.current;
    const gx = (clientX - rect.left - x) / k;
    const gy = (clientY - rect.top - y) / k;
    return nodesRef.current.find(n => {
      const dx = (n.x ?? 0) - gx, dy = (n.y ?? 0) - gy;
      return dx * dx + dy * dy <= HIT_RADIUS * HIT_RADIUS;
    }) ?? null;
  }, []);

  // Animate dimProgress toward `target` (0 or 1) from its current value.
  const startFade = useCallback((target) => {
    if (animRafRef.current) cancelAnimationFrame(animRafRef.current);
    const from = dimProgressRef.current;
    if (from === target) { drawFrame(); return; }
    let startTs = null;
    const step = (ts) => {
      if (startTs === null) startTs = ts;
      const t = Math.min((ts - startTs) / FADE_DURATION, 1);
      const eased = t * t * (3 - 2 * t); // smoothstep
      dimProgressRef.current = from + (target - from) * eased;
      drawFrame();
      if (t < 1) {
        animRafRef.current = requestAnimationFrame(step);
      } else {
        dimProgressRef.current = target;
        animRafRef.current = null;
      }
    };
    animRafRef.current = requestAnimationFrame(step);
  }, [drawFrame]);

  const handlePointerMove = useCallback((e) => {
    if (isDraggingRef.current) return; // d3-drag owns cursor during drag
    const node = getNodeAtPoint(e.clientX, e.clientY);
    const newId = node?.id ?? null;
    if (newId !== hoveredNodeIdRef.current) {
      const wasHovering = hoveredNodeIdRef.current !== null;
      const isHovering = newId !== null;
      hoveredNodeIdRef.current = newId;
      if (canvasRef.current) {
        canvasRef.current.style.cursor = node ? 'pointer' : 'grab';
      }
      if (!wasHovering && isHovering) {
        startFade(1);
      } else if (wasHovering && !isHovering) {
        startFade(0);
      } else {
        drawFrame();
      }
    }
  }, [drawFrame, startFade, getNodeAtPoint]);

  // Set up d3-drag for node dragging. subject() does hit-testing — returning null
  // declines the drag so d3-zoom can handle panning on background clicks.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let dragged = false;

    const dragBehavior = d3Drag()
      .subject((event) => {
        const { x, y, k } = txRef.current;
        const gx = (event.x - x) / k;
        const gy = (event.y - y) / k;
        return nodesRef.current.find(n => {
          const dx = (n.x ?? 0) - gx, dy = (n.y ?? 0) - gy;
          return dx * dx + dy * dy <= HIT_RADIUS * HIT_RADIUS;
        }) ?? null;
      })
      .on('start', (event) => {
        dragged = false;
        isDraggingRef.current = true;
        // Cancel any in-flight wheel-zoom transition. The zoom 'start' handler only fires
        // for pan gestures, not drag — so without this, the transition keeps animating
        // txRef.k/x/y while the drag handler reads them, corrupting the fx/fy computation.
        select(canvas).interrupt('wheel-zoom');
        // Dragging a node always takes priority over the auto-follow camera.
        cameraFollowRef.current = null;
        // Pin to current simulation position (aligned with Observable canvas example).
        // fx/fy are in graph space; sourceEvent is used in 'drag' to convert canvas→graph.
        event.subject.fx = event.subject.x;
        event.subject.fy = event.subject.y;
        if (!event.active) simulationRef.current?.alphaTarget(0.3).restart();
        canvas.style.cursor = 'grabbing';
        drawFrame();
      })
      .on('drag', (event) => {
        // event.x/y mix canvas and graph space due to zoom — must use sourceEvent.
        const { x, y, k } = txRef.current;
        const rect = canvas.getBoundingClientRect();
        const src = event.sourceEvent;
        const clientX = src.clientX ?? src.touches?.[0]?.clientX;
        const clientY = src.clientY ?? src.touches?.[0]?.clientY;
        // Reject synthetic events — e.g. RxDB dispatches a coordinateless mousemove
        // on an interval to prevent the browser tab from hibernating; d3-drag captures
        // it at the window level, but undefined clientX would produce NaN fx/fy.
        if (!isFinite(clientX) || !isFinite(clientY)) return;
        dragged = true;
        const newFx = (clientX - rect.left - x) / k;
        const newFy = (clientY - rect.top - y) / k;
        event.subject.fx = newFx;
        event.subject.fy = newFy;
        drawFrame();
      })
      .on('end', (event) => {
        isDraggingRef.current = false;
        const node = event.subject;
        if (!dragged) onNoteClickRef.current?.(node.id);
        node.fx = null;
        node.fy = null;
        simulationRef.current?.alphaTarget(0).restart();
        canvas.style.cursor = 'grab';
      });

    select(canvas).call(dragBehavior);
    return () => select(canvas).on('.drag', null);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <canvas
      ref={canvasRef}
      style={{ width: '100%', height: '100%', display: 'block', cursor: 'grab', touchAction: 'none' }}
      onPointerMove={handlePointerMove}
    />
  );
};

export default NoteGraph;
