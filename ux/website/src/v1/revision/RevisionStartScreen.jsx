import React, { useMemo } from 'react';
import { Box, Typography, Button, Paper, Checkbox, FormControlLabel, Divider } from '@mui/material';
import ScrollContainer from '../components/scroll/ScrollContainer';

const UNCATEGORIZED_KEY = '__uncategorized__';
const NO_TOPIC_KEY = '__no_topic__';

/**
 * RevisionStartScreen Component
 *
 * Displays the initial screen before starting a revision session.
 * Shows a topic→deck tree filter when due notes span multiple decks.
 *
 * After the topic→deck migration, note.topicId references a deck ID.
 * Decks carry their own topicId to indicate which topic they belong to.
 *
 * @param {Object} props
 * @param {Array} props.revisionNotes - All due notes (unfiltered); note.topicId = deck ID or null
 * @param {Array} props.decks - All decks; deck.topicId = topic ID or null
 * @param {Array} props.topics - All topics (for label lookup)
 * @param {Set|null} props.selectedDeckIds - null = all selected, Set<string> = specific deck IDs
 * @param {number} props.sessionLimit - Max notes per session (0 = unlimited)
 * @param {function} props.onDeckToggle - Toggle a single deck by ID
 * @param {function} props.onTopicDeckToggle - (deckIds: string[], select: boolean) => void
 * @param {function} props.onSelectAll - Select all decks
 * @param {function} props.onDeselectAll - Deselect all decks
 * @param {function} props.onStartSession - Callback when user clicks start
 */
const RevisionStartScreen = ({
  revisionNotes = [],
  decks = [],
  topics = [],
  selectedDeckIds,
  sessionLimit = 0,
  onDeckToggle,
  onTopicDeckToggle,
  onSelectAll,
  onDeselectAll,
  onStartSession,
}) => {
  // Count notes per deck key (note.topicId = deck ID, or UNCATEGORIZED_KEY)
  const deckGroups = useMemo(() => {
    const groups = {};
    revisionNotes.forEach(note => {
      const key = note.topicId ?? UNCATEGORIZED_KEY;
      groups[key] = (groups[key] || 0) + 1;
    });
    return groups;
  }, [revisionNotes]);

  // Build topic→deck tree from the decks that have due notes
  const topicTree = useMemo(() => {
    const deckMap = Object.fromEntries(decks.map(d => [d.id, d]));
    const topicMap = Object.fromEntries(topics.map(t => [t.id, t]));

    const byTopic = {};
    Object.keys(deckGroups).forEach(key => {
      if (key === UNCATEGORIZED_KEY) return;
      const deck = deckMap[key];
      if (!deck) return;
      const topicKey = deck.topicId ?? NO_TOPIC_KEY;
      if (!byTopic[topicKey]) byTopic[topicKey] = [];
      byTopic[topicKey].push(key);
    });

    const makeDeckEntries = (deckIds) => deckIds
      .map(deckId => ({
        deckId,
        deckTitle: deckMap[deckId]?.title ?? 'Unknown Deck',
        count: deckGroups[deckId] ?? 0,
      }))
      .sort((a, b) => a.deckTitle.localeCompare(b.deckTitle));

    const topicEntries = Object.entries(byTopic)
      .filter(([topicKey]) => topicKey !== NO_TOPIC_KEY)
      .map(([topicKey, deckIds]) => ({
        topicKey,
        topicTitle: topicMap[topicKey]?.title ?? 'Unknown Topic',
        deckEntries: makeDeckEntries(deckIds),
      }))
      .sort((a, b) => a.topicTitle.localeCompare(b.topicTitle));

    const orphanDeckEntries = byTopic[NO_TOPIC_KEY]
      ? makeDeckEntries(byTopic[NO_TOPIC_KEY])
      : [];

    return { topicEntries, orphanDeckEntries };
  }, [deckGroups, decks, topics]);

  const { topicEntries, orphanDeckEntries } = topicTree;
  const uncategorizedCount = deckGroups[UNCATEGORIZED_KEY] ?? 0;

  const filteredCount = useMemo(() => {
    const count = selectedDeckIds === null
      ? revisionNotes.length
      : revisionNotes.filter(n => selectedDeckIds.has(n.topicId ?? UNCATEGORIZED_KEY)).length;
    return sessionLimit > 0 ? Math.min(count, sessionLimit) : count;
  }, [revisionNotes, selectedDeckIds, sessionLimit]);

  const isDeckSelected = (deckId) => selectedDeckIds === null || selectedDeckIds.has(deckId);
  const allSelected = selectedDeckIds === null;

  const getTopicCheckboxState = (deckEntries) => {
    const deckIds = deckEntries.map(d => d.deckId);
    const selected = deckIds.filter(isDeckSelected);
    if (selected.length === 0) return { checked: false, indeterminate: false };
    if (selected.length === deckIds.length) return { checked: true, indeterminate: false };
    return { checked: false, indeterminate: true };
  };

  const handleTopicCheckbox = (deckEntries) => {
    const deckIds = deckEntries.map(d => d.deckId);
    const { checked, indeterminate } = getTopicCheckboxState(deckEntries);
    // if fully or partially selected → deselect all; if none selected → select all
    onTopicDeckToggle(deckIds, !checked && !indeterminate);
  };

  const showFilter = topicEntries.length > 0 || orphanDeckEntries.length > 0 || uncategorizedCount > 0;

  return (
    <Box sx={{ pt: 6, px: 3, pb: 3 }}>
      <Box sx={{ maxWidth: 500, mx: 'auto' }}>
        <Paper sx={{
          padding: 4,
          textAlign: 'center',
          maxWidth: 500,
          width: '100%',
          borderRadius: 2,
          boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
        }}>
          <Typography variant="title3" gutterBottom>
            Ready to Review
          </Typography>
          <Typography variant="body1" color="textSecondary" sx={{ my: 2 }}>
            You have {filteredCount} note{filteredCount === 1 ? '' : 's'} ready for review.
          </Typography>

          {showFilter && (
            <>
              <Divider sx={{ mb: 2 }} />
              <Box sx={{ textAlign: 'left' }}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
                  <Typography variant="body2" color="text.secondary">Filter by deck</Typography>
                  <Typography
                    variant="body2"
                    color="primary"
                    sx={{ cursor: 'pointer' }}
                    onClick={allSelected ? onDeselectAll : onSelectAll}
                  >
                    {allSelected ? 'Deselect all' : 'Select all'}
                  </Typography>
                </Box>
                <ScrollContainer sx={{ maxHeight: 240 }}>
                  {topicEntries.map(({ topicKey, topicTitle, deckEntries }) => {
                    const { checked, indeterminate } = getTopicCheckboxState(deckEntries);
                    return (
                      <Box key={topicKey}>
                        {/* Topic header row */}
                        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <FormControlLabel
                            control={
                              <Checkbox
                                checked={checked}
                                indeterminate={indeterminate}
                                onChange={() => handleTopicCheckbox(deckEntries)}
                                size="small"
                                sx={{ py: 0.8 }}
                              />
                            }
                            label={
                              <Typography variant="body2" fontWeight={600}>{topicTitle}</Typography>
                            }
                          />
                        </Box>
                        {/* Deck rows under this topic */}
                        {deckEntries.map(({ deckId, deckTitle, count }) => (
                          <Box key={deckId} sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', pl: 2 }}>
                            <FormControlLabel
                              control={
                                <Checkbox
                                  checked={isDeckSelected(deckId)}
                                  onChange={() => onDeckToggle(deckId)}
                                  size="small"
                                  sx={{ py: 0.8 }}
                                />
                              }
                              label={<Typography variant="body2">{deckTitle}</Typography>}
                            />
                            <Typography variant="body2" color="text.secondary" sx={{ pr: 1 }}>
                              {count} notes
                            </Typography>
                          </Box>
                        ))}
                      </Box>
                    );
                  })}
                  {/* Decks with no topic — listed at root level */}
                  {orphanDeckEntries.map(({ deckId, deckTitle, count }) => (
                    <Box key={deckId} sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <FormControlLabel
                        control={
                          <Checkbox
                            checked={isDeckSelected(deckId)}
                            onChange={() => onDeckToggle(deckId)}
                            size="small"
                            sx={{ py: 0.8 }}
                          />
                        }
                        label={<Typography variant="body2">{deckTitle}</Typography>}
                      />
                      <Typography variant="body2" color="text.secondary" sx={{ pr: 1 }}>
                        {count} notes
                      </Typography>
                    </Box>
                  ))}
                  {/* Ungrouped notes (no deck) */}
                  {uncategorizedCount > 0 && (
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <FormControlLabel
                        control={
                          <Checkbox
                            checked={isDeckSelected(UNCATEGORIZED_KEY)}
                            onChange={() => onDeckToggle(UNCATEGORIZED_KEY)}
                            size="small"
                            sx={{ py: 0.8 }}
                          />
                        }
                        label={<Typography variant="body2">Ungrouped</Typography>}
                      />
                      <Typography variant="body2" color="text.secondary" sx={{ pr: 1 }}>
                        {uncategorizedCount} notes
                      </Typography>
                    </Box>
                  )}
                </ScrollContainer>
              </Box>
              <Divider sx={{ mt: 2, mb: 2 }} />
            </>
          )}

          <Box display="flex" justifyContent="center">
            <Button
              variant="contained"
              size="large"
              onClick={onStartSession}
              disabled={filteredCount === 0}
              sx={{ px: 4, py: 1.5 }}
            >
              Start Revision Session
            </Button>
          </Box>
        </Paper>
      </Box>
    </Box>
  );
};

export default RevisionStartScreen;
