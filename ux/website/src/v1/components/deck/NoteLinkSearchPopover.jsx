import React, { useRef, useEffect } from 'react';
import {
  Popper,
  Paper,
  List,
  ListItem,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Typography,
} from '@mui/material';
import StickyNote2OutlinedIcon from '@mui/icons-material/StickyNote2Outlined';
import AddCircleOutlineIcon from '@mui/icons-material/AddCircleOutline';
import ScrollContainer from '../scroll/ScrollContainer';

/**
 * NoteLinkSearchPopover - Floating note list anchored to the editor cursor or button.
 *
 * Purely presentational. The parent (InlineNoteInput) manages filtering,
 * selected index, and keyboard navigation via the editor.
 *
 * @param {Boolean}  props.open          Whether the popover is visible
 * @param {Element}  props.anchorEl      DOM element or virtual anchor to position against
 * @param {Array}    props.filteredNotes Pre-filtered notes to display
 * @param {Number}   props.selectedIndex Currently highlighted index
 * @param {Function} props.onHover       Called with index on mouse enter
 * @param {Function} props.onSelect      Called with the selected note object
 * @param {Function} props.onClose       Called when the popover should close
 * @param {String}   props.wikiQuery     Current search text; used to label the create option
 * @param {Function} props.onCreateNote  Optional: called with query when "Create" is clicked
 */
const NoteLinkSearchPopover = ({
  open,
  anchorEl,
  filteredNotes = [],
  selectedIndex = 0,
  onHover,
  onSelect,
  onClose,
  wikiQuery = '',
  onCreateNote,
}) => {
  const scrollRef = useRef(null);

  // Scroll highlighted item into view
  useEffect(() => {
    if (!scrollRef.current || selectedIndex < 0) return;
    const el = scrollRef.current.querySelector(`[data-index="${selectedIndex}"]`);
    if (el) el.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);

  if (!open || !anchorEl) return null;

  const showCreateOption = Boolean(onCreateNote && wikiQuery.trim());

  return (
    <Popper
      open={open}
      anchorEl={anchorEl}
      placement="bottom-start"
      modifiers={[
        { name: 'offset', options: { offset: [0, 6] } },
        { name: 'flip', enabled: true },
      ]}
      style={{ zIndex: 1400, width: 320 }}
    >
      <Paper
        elevation={4}
        sx={{ borderRadius: 2, overflow: 'hidden', border: '1px solid', borderColor: 'divider' }}
      >
        <ScrollContainer scrollRef={scrollRef} sx={{ maxHeight: 280 }}>
          <List dense disablePadding>
            {filteredNotes.length === 0 && !showCreateOption && (
              <ListItem>
                <Typography variant="body2" color="text.secondary" sx={{ px: 1, py: 0.5 }}>
                  No notes found
                </Typography>
              </ListItem>
            )}
            {filteredNotes.map((note, idx) => (
              <ListItem key={note.id} disablePadding data-index={idx}>
                <ListItemButton
                  selected={idx === selectedIndex}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onSelect(note)}
                  onMouseEnter={() => onHover?.(idx)}
                  sx={{
                    py: 0.75,
                    px: 2,
                    '&.Mui-selected': { bgcolor: 'action.selected' },
                    '&.Mui-selected:hover': { bgcolor: 'action.selected' },
                  }}
                >
                  <ListItemIcon sx={{ minWidth: 28 }}>
                    <StickyNote2OutlinedIcon sx={{ fontSize: 16, color: 'text.secondary' }} />
                  </ListItemIcon>
                  <ListItemText
                    primary={note.title || 'Untitled'}
                    primaryTypographyProps={{ variant: 'body2', noWrap: true }}
                  />
                </ListItemButton>
              </ListItem>
            ))}
            {showCreateOption && (
              <ListItem disablePadding data-index={filteredNotes.length}>
                <ListItemButton
                  selected={selectedIndex === filteredNotes.length}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onCreateNote(wikiQuery)}
                  onMouseEnter={() => onHover?.(filteredNotes.length)}
                  sx={{
                    py: 0.75,
                    px: 2,
                    '&.Mui-selected': { bgcolor: 'action.selected' },
                    '&.Mui-selected:hover': { bgcolor: 'action.selected' },
                  }}
                >
                  <ListItemIcon sx={{ minWidth: 28 }}>
                    <AddCircleOutlineIcon sx={{ fontSize: 16, color: 'text.secondary' }} />
                  </ListItemIcon>
                  <ListItemText
                    primary={`Link "${wikiQuery}"`}
                    primaryTypographyProps={{ variant: 'body2', noWrap: true }}
                  />
                </ListItemButton>
              </ListItem>
            )}
          </List>
        </ScrollContainer>
      </Paper>
    </Popper>
  );
};

export default NoteLinkSearchPopover;
