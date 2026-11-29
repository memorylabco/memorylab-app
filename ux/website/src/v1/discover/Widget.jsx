import React from 'react';
import { Box, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import ScrollContainer from '../components/scroll/ScrollContainer';

// Shared visual shell so every card on the Discover page reads as one system.
export const WIDGET_CONTAINER_SX = {
  border: '1px solid #e3f2fd',
  borderRadius: 12,
  backgroundColor: '#f8f9fa',
};

// Subtle, content-tied background gradient - blends the shared neutral base color
// into a low-opacity tint of a semantic palette color (e.g. 'warning', 'success',
// 'info'), so widgets read as visually distinct at a glance without the saturation
// that would undo the page's otherwise calm, neutral look. Returned as an sx
// function (theme) => value, MUI's sx system calls it automatically.
// Accepts either a theme palette key ('warning', 'success', 'info', ...) or a literal
// CSS color (e.g. a grey hex) for cases with no matching semantic palette entry -
// falls back to the raw string when `theme.palette[colorOrPaletteKey]` doesn't exist.
export const widgetGradient = (colorOrPaletteKey) => (theme) => {
  const color = theme.palette[colorOrPaletteKey]?.main ?? colorOrPaletteKey;
  return `linear-gradient(135deg, ${WIDGET_CONTAINER_SX.backgroundColor} 0%, ${alpha(color, 0.06)} 100%)`;
};

// Button hierarchy for widget content, so the one truly urgent action per widget
// (e.g. "Start Revision") visually outranks secondary/tertiary ones instead of all
// four reading identically regardless of importance.

// `fullWidth` alone renders inconsistently across these buttons because each one's
// immediate containing box differs (some render functions center their content in a
// row-flex wrapper that shrinks to the text's width, others sit directly in a
// full-width block) - `fullWidth` resolves against whichever of those it lands in, so
// the same prop produces different visual widths. Capping with maxWidth makes the
// final width deliberate and consistent regardless of that per-render-path wrapper
// difference (every widget is already at least this wide via Widget's own minWidth).
const CTA_BUTTON_MAX_WIDTH = 240;

// Primary CTA - filled, keeps its semantic color (e.g. color="warning" on Start
// Revision) - reserved for the single most important action on the page.
export const PRIMARY_CTA_BUTTON_SX = {
  py: 1.25,
  borderRadius: 2,
  fontWeight: 600,
  maxWidth: CTA_BUTTON_MAX_WIDTH,
};

// Secondary CTA - outlined, dark neutral instead of a semantic color, so it doesn't
// compete with the primary action. Hover repeats borderWidth/borderColor so MUI's
// outlined hover state doesn't shift the border back to a thicker/semantic-colored
// look and jitter the layout.
export const CTA_BUTTON_SX = {
  py: 1.25,
  borderRadius: 2,
  borderWidth: 1,
  fontWeight: 600,
  color: 'text.primary',
  borderColor: 'text.primary',
  maxWidth: CTA_BUTTON_MAX_WIDTH,
  '&:hover': {
    borderWidth: 1,
    borderColor: 'text.primary',
    backgroundColor: 'action.hover',
  },
};

// Size breakpoint reacts to the width of the containing element (via a CSS container
// query), not the viewport. The Discover content area sits next to the resizable
// Encode side panel - dragging that panel changes how much width Discover actually has
// without changing the viewport at all, so theme.breakpoints (which compile to
// viewport @media queries) never fire. The nearest ancestor with
// `containerType: 'inline-size'` (set on Discover's own content wrapper) is what this
// @container rule measures instead. (There used to also be a CONTAINER_SM breakpoint
// here, gating an intermediate "half width" tier - removed, along with the tier
// itself, once it turned out to be the source of a too-short-widget bug; see
// widthHeightSx's comment.)
export const CONTAINER_MD = '(min-width: 900px)';

const GRID_COLUMNS = 12;
const GRID_GAP = 3; // MUI spacing units - 24px. Single source of truth: the row-height
// calc below has to subtract exactly this many gaps, so it reads off this constant
// rather than a second hardcoded number that could drift out of sync with `gap` below.
const GRID_GAP_PX = GRID_GAP * 8;

// Floor for a single row-track, enforced via minmax() on gridAutoRows below - without
// it, the row-unit calc (which sizes 1 row as 1/12 of the *whole* container width)
// produces uncomfortably short rows anywhere the container isn't much wider than
// CONTAINER_MD. Measured directly: a height=3 widget at a 600px container rendered
// 132px tall, still only 207px at 899px - both well under what real card content
// (icon + text + a button) needs, forcing ScrollContainer's scrollbar to kick in on
// content that should never have needed to scroll. 64px/row means a height=3 widget
// is never shorter than 3*64 + 2*24(gap) = 240px, height=6 never shorter than
// 6*64 + 5*24(gap) = 504px.
//
// In every container width this app can currently reach, this floor is not just a
// floor - it's the actual, only value gridAutoRows ever resolves to. Discover's page
// wrapper caps at maxWidth:1000 (≤952px content box after padding), and the calc()
// below only exceeds 64px once content width passes ~1032px - a width nothing in this
// app produces today. Kept as minmax(floor, calc) rather than simplified to a bare
// `64px` anyway: it costs nothing while dormant, and means the grid starts responding
// to real container width on its own, with no code change needed here, if that
// maxWidth cap is ever raised. See WIDGET_GRID_SX's own comment for what that implies
// about the "renders as a square" claim below - it's aspirational at today's widths.
const ROW_UNIT_FLOOR_PX = 64;

// A 12-column, 12-row-unit grid: a widget declaring equal width/height units (e.g.
// width={6} height={6}) is *intended* to render as a visual square at any container
// width, because row height is computed in container-query inline-size units (`cqi`)
// rather than a fixed pixel value - "1 row unit" tracks "1 column unit" responsively,
// off the same `containerType: 'inline-size'` ancestor the @container rule above
// measures against. The calc subtracts the (GRID_COLUMNS - 1) gaps a full-width row
// actually consumes, so a column's rendered width - and therefore a row unit's height
// - stays accurate rather than gradually overshooting as gaps eat into the available
// space. That said: at every container width this app can currently reach, the
// ROW_UNIT_FLOOR_PX floor below is what actually wins, not this calc - see that
// constant's own comment for the exact numbers. So today, "renders as a square" only
// holds when width and height also happen to produce the same aspect ratio at a fixed
// 64px/unit (e.g. width={6} height={6} does; a lopsided pairing wouldn't be "square"
// so much as "two different fixed-multiple-of-64px lengths"). This becomes true in the
// fuller "any container width" sense this comment describes only once the page this
// grid lives in can exceed roughly 1032px of content width, which none of its current
// callers do.
//
// Every widget is placed and sized purely from its own width/height/column props
// (see Widget below) - nothing pairs widgets together the way the old "half" size's
// flex-stack wrapper used to. Two widgets that need to sit stacked beside a taller one
// (e.g. YourRevision above YourCapture, beside YourStats - each wraps itself in its
// own Widget, independent of the other two) each just declare the same fixed `column`
// and a `height` that's a fraction of the tall widget's - CSS Grid's own row-track+gap
// model then makes their combined height (including the gap between them) land
// exactly on the tall widget's height with no manual adjustment: a single item
// spanning N rows already renders at N*rowHeight + (N-1)*gap (that's its own internal
// gaps); two items together spanning the same N rows split k/(N-k) sum to the
// identical total, because the gap between them is the same track gap the single item
// already accounts for internally.
export const WIDGET_GRID_SX = {
  display: 'grid',
  gridTemplateColumns: `repeat(${GRID_COLUMNS}, 1fr)`,
  // 'auto' below CONTAINER_MD is deliberate, not a placeholder: an explicit-length
  // track (the fixed calc below) does NOT grow for an item that needs more room - the
  // item just overflows past its track boundary, visually overlapping whatever comes
  // next. Below CONTAINER_MD every widget is full-width/content-sized (see
  // widthHeightSx), so its row needs to size to that content, not a fixed unit - only
  // once a widget actually has a defined multi-row footprint to fill (CONTAINER_MD up)
  // does the fixed, cqi-based row height take over.
  gridAutoRows: 'auto',
  [`@container ${CONTAINER_MD}`]: {
    // minmax(), not the bare calc() this was originally - the calc alone produces
    // uncomfortably short rows anywhere the container isn't much wider than
    // CONTAINER_MD itself (see ROW_UNIT_FLOOR_PX's comment for the measured numbers).
    // minmax's floor is a per-*track* minimum, so it composes correctly with
    // alignItems:'stretch' below and widthHeightSx's per-item minHeight:0 - the track
    // itself is what's guaranteed a minimum size, not fought over between the track
    // and an item's own minHeight (that fight is exactly what caused the overlap bug
    // this file was fixed for previously).
    gridAutoRows: `minmax(${ROW_UNIT_FLOOR_PX}px, calc((100cqi - ${(GRID_COLUMNS - 1) * GRID_GAP_PX}px) / ${GRID_COLUMNS}))`,
  },
  // Explicit px string. This was briefly `gap: GRID_GAP` (the bare MUI-spacing
  // number, mirroring the p:3 / mb:8 style used elsewhere in this file) - a real
  // rendering pass caught that it produced no gap at all (getComputedStyle showed
  // `gap: normal` and widgets flush against each other): the property had actually
  // been dropped entirely by a prior edit, not silently miscompiled, but a bare
  // unitless number would be invalid CSS here regardless (`gap` takes a length,
  // unlike `p`/`m`, which MUI's sx explicitly multiplies by the theme spacing unit
  // before that ever reaches the CSS). Spelling it out in px sidesteps needing to
  // know whether `gap` specifically gets that treatment, and keeps this and the
  // calc() above reading off the exact same GRID_GAP_PX constant so they can't drift.
  gap: `${GRID_GAP_PX}px`,
  // Explicit 'stretch' (grid's own default, stated here so it doesn't look like an
  // oversight): a row-spanning widget needs to actually fill its track's computed
  // height, not just size to its own content, for the "N stacked widgets sum to
  // exactly one taller widget's height" math (see the comment above) to hold visually,
  // not just in the grid's internal track math.
  alignItems: 'stretch',
  // Without this, default ("sparse") placement only ever moves its search cursor
  // forward - once one widget lands at row 4, the NEXT widget's search starts from
  // row 4 too, even if an earlier column band still has rows 1-3 sitting empty.
  // Concretely: YourRevision (column 1) placed at rows 1-3, YourCapture (column 1)
  // placed at rows 4-6 pushes the cursor to row 4 - then YourStats (column 7), despite
  // being in a totally empty column, starts searching from that same row 4 instead of
  // row 1, landing mis-aligned with YourRevision instead of matching its top. 'dense'
  // makes every widget's placement rescan from the top, independent of what any
  // earlier widget did - verified against a standalone reproduction of this exact
  // grid: without 'dense', YourStats' top === YourCapture's top (wrong); with it,
  // YourStats' top === YourRevision's top and the combined YourRevision+YourCapture
  // height (gap included) lands exactly on YourStats' height, as designed.
  gridAutoFlow: 'row dense',
};

// Floor for the full-width/content-sized case specifically (see widthHeightSx) -
// content-driven height alone can otherwise leave a sparse widget looking squashed on
// a small screen. Widgets sized via explicit row-unit spans (width < 12, CONTAINER_MD
// up) don't need this: their height comes from the row-track's own minmax() floor
// above, not content.
const MIN_WIDGET_HEIGHT = 220;

// Below CONTAINER_MD, every widget goes full width with content-driven height, full
// stop - no intermediate "half width, but still sized off the full 12-column row
// unit" tier. That intermediate tier used to exist (CONTAINER_SM, still exported
// below since other code may reference the breakpoint itself) but was the actual
// source of the too-short-widget problem ROW_UNIT_FLOOR_PX documents: at half width,
// a widget's rendered width is halved, but the row-unit height was still computed as
// if the full container were in play, so the two stopped being proportionate right in
// that range. Simplest fix, not a patch: don't have that tier at all - single column,
// natural height, all the way up to CONTAINER_MD, where there's finally enough room
// for the true multi-column grid (and the minmax() floor above) to look right.
// `column`, when given, pins an explicit start line (e.g. two widgets sharing
// `column={7}` always land in the same column band, letting auto row-placement stack
// them - see the grid-level comment).
function widthHeightSx(width, height, column) {
  const w = Math.min(GRID_COLUMNS, Math.max(1, width));
  if (w >= GRID_COLUMNS) {
    return {
      gridColumn: `span ${GRID_COLUMNS}`,
      gridRow: 'auto',
      minWidth: 200,
      minHeight: MIN_WIDGET_HEIGHT,
    };
  }

  const h = Math.max(1, height ?? width);
  const columnValue = column ? `${column} / span ${w}` : `span ${w}`;

  return {
    gridColumn: `span ${GRID_COLUMNS}`,
    gridRow: 'auto',
    minWidth: 200,
    minHeight: MIN_WIDGET_HEIGHT,
    [`@container ${CONTAINER_MD}`]: {
      gridColumn: columnValue,
      gridRow: `span ${h}`,
      // Resets the content-sized floor above - once the grid's row-track sizing (with
      // its own minmax() floor) is active, that's what should determine this widget's
      // size. Leaving MIN_WIDGET_HEIGHT active here would make it fight the row track
      // any time the two disagree, overflowing past the track boundary into whatever's
      // positioned next - the exact overlap a previous fix on this file addressed.
      minHeight: 0,
    },
  };
}

/**
 * Widget
 *
 * Standardized card for the Discover page grid. `width`/`height` are footprints in
 * grid units (1-12) - e.g. width={6} height={6} is a half-row square, width={6}
 * height={3} is a half-row rectangle half that tall. Both default so a plain
 * `<Widget>` with no size props reads as a full-width, content-height card. `column`
 * pins an explicit start column (1-12) for widgets that need to land in a specific,
 * shared column band (see widthHeightSx's comment) - omit it to let the browser
 * auto-place the widget wherever it fits.
 * Sizing reacts to the width of the nearest `containerType: 'inline-size'` ancestor
 * (see Discover's content wrapper), not the viewport - needed because the Encode side
 * panel can resize without the viewport changing. Below CONTAINER_MD, every widget is
 * full width with height sized to content instead (see widthHeightSx) - deliberately
 * no intermediate "half width" tier, which is what used to make widgets render too
 * short to hold their own content in that range. Content taller than its row-unit
 * height scrolls internally via ScrollContainer rather than being clipped or breaking
 * the grid's row alignment.
 *
 * @param {Object} props
 * @param {number} props.width - Grid columns to span (1-12). 12 (default) = full width, auto height.
 * @param {number} props.height - Grid rows to span (1-12). Ignored when width is 12. Defaults to `width`.
 * @param {number} props.column - Explicit start column (1-12). Omit for auto-placement.
 * @param {string} props.title
 * @param {React.ReactNode} props.icon
 * @param {React.ReactNode} props.cornerAction - Rendered pinned to the widget card's
 *   own top-right corner (outside the content padding), hidden until the card is
 *   hovered. For a low-emphasis affordance (e.g. a "learn more" info icon) that
 *   shouldn't compete with the widget's actual content.
 * @param {Function} props.gradient - sx-style (theme) => value from widgetGradient(),
 *   overriding the shared flat background with a subtle content-tied tint.
 * @param {React.ReactNode} props.children
 * @param {string} props.className
 */
const Widget = ({
  width = GRID_COLUMNS,
  height,
  column,
  title,
  icon,
  cornerAction,
  gradient,
  children,
  className = '',
}) => {
  return (
    <Box
      className={className}
      sx={{
        ...WIDGET_CONTAINER_SX,
        ...widthHeightSx(width, height, column),
        ...(gradient && { background: gradient }),
        position: 'relative',
        p: 3,
        display: 'flex',
        flexDirection: 'column',
        transition: 'all 0.3s ease',
        '&:hover': {
          borderColor: 'primary.lighter',
          transform: 'translateY(-2px)',
          boxShadow: '0 2px 6px rgba(0, 0, 0, 0.06)',
          '& .widget-corner-action': {
            opacity: 1,
          },
        },
      }}
    >
      {cornerAction && (
        <Box
          className="widget-corner-action"
          sx={{
            position: 'absolute',
            // Pushed in further than a typical corner inset - WIDGET_CONTAINER_SX's
            // borderRadius is quite large (12, i.e. 48px), so a small offset here
            // sits visually on top of the curve instead of clearing it.
            top: 14,
            right: 14,
            opacity: 0,
            transition: 'opacity 0.2s ease',
          }}
        >
          {cornerAction}
        </Box>
      )}
      {title && (
        <Typography
          variant="subtitle1"
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 1,
            mb: 2,
            fontWeight: 600,
            flexShrink: 0,
          }}
        >
          {icon}
          {title}
        </Typography>
      )}
      <ScrollContainer sx={{ flex: 1, minHeight: 0 }}>
        {children}
      </ScrollContainer>
    </Box>
  );
};

export default Widget;
