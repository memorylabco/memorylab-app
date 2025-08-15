import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
} from 'react-native';
import config from '../../config';

const MobileDiscoverContainer = ({ onNavigate }) => {
  const [refreshing, setRefreshing] = useState(false);
  
  // Use static mock data for now to avoid loading loops
  const notes = [
    { id: 1, title: 'Sample Note 1', content: 'This is a sample note to test the UI' },
    { id: 2, title: 'Another Note', content: 'Another sample note with some content' },
    { id: 3, title: 'Third Note', content: 'More sample content for testing' },
  ];
  
  const dueNotes = [
    { id: 1, title: 'Review Note', content: 'This note is due for review' },
  ];

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    // Simulate loading time
    await new Promise(resolve => setTimeout(resolve, 1000));
    setRefreshing(false);
  }, []);

  const handleCreateNote = () => {
    onNavigate?.('notes');
  };

  const handleRevision = () => {
    onNavigate?.('revision');
  };

  return (
    <ScrollView 
      style={styles.container}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
      }
    >

      {/* Revision Status */}
      <View style={[styles.section, styles.firstSection]}>
        <Text style={styles.sectionTitle}>Revision Status</Text>
        <TouchableOpacity 
          style={styles.revisionCard}
          onPress={handleRevision}
          disabled={dueNotes.length === 0}
        >
          <View style={styles.revisionHeader}>
            <Text style={styles.revisionIcon}>🧠</Text>
            <View style={styles.revisionInfo}>
              <Text style={styles.revisionTitle}>
                {dueNotes.length > 0 ? 'Ready for Review!' : 'All Caught Up!'}
              </Text>
              <Text style={styles.revisionSubtitle}>
                {dueNotes.length > 0 
                  ? `${dueNotes.length} note${dueNotes.length === 1 ? '' : 's'} ready for review`
                  : 'No notes due for review right now'
                }
              </Text>
            </View>
          </View>
          
          {dueNotes.length > 0 && (
            <View style={styles.revisionCTA}>
              <Text style={styles.ctaText}>Start Review Session →</Text>
            </View>
          )}
        </TouchableOpacity>
      </View>

      {/* Recent Notes */}
      {notes.length > 0 && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Recent Notes</Text>
          <View style={styles.notesContainer}>
            {notes.slice(0, 3).map((note, index) => (
              <View key={note.id || index} style={styles.noteCard}>
                <Text style={styles.noteTitle} numberOfLines={1}>
                  {note.title || 'Untitled Note'}
                </Text>
                <Text style={styles.noteContent} numberOfLines={2}>
                  {note.content || 'No content'}
                </Text>
              </View>
            ))}
            
            {notes.length > 3 && (
              <TouchableOpacity 
                style={styles.viewAllButton}
                onPress={() => onNavigate?.('notes')}
              >
                <Text style={styles.viewAllText}>
                  View all {notes.length} notes →
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      )}

      {/* Empty State */}
      {notes.length === 0 && (
        <View style={styles.emptyState}>
          <Text style={styles.emptyIcon}>📖</Text>
          <Text style={styles.emptyTitle}>No notes yet</Text>
          <Text style={styles.emptySubtitle}>
            Create your first note to start your learning journey!
          </Text>
          <TouchableOpacity 
            style={styles.emptyActionButton}
            onPress={handleCreateNote}
          >
            <Text style={styles.emptyActionText}>Create First Note</Text>
          </TouchableOpacity>
        </View>
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fafafa',
  },
  section: {
    paddingHorizontal: 24,
    marginBottom: 32,
  },
  firstSection: {
    marginTop: 24,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: '600',
    color: '#333',
    fontFamily: 'System',
    marginBottom: 16,
  },
  revisionCard: {
    backgroundColor: 'white',
    borderRadius: 12,
    padding: 20,
    borderWidth: 1,
    borderColor: '#e0e0e0',
  },
  revisionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  revisionIcon: {
    fontSize: 32,
    marginRight: 16,
  },
  revisionInfo: {
    flex: 1,
  },
  revisionTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#333',
    fontFamily: 'System',
    marginBottom: 4,
  },
  revisionSubtitle: {
    fontSize: 14,
    color: '#666',
    fontFamily: 'System',
  },
  revisionCTA: {
    marginTop: 16,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: '#f0f0f0',
  },
  ctaText: {
    fontSize: 16,
    fontWeight: '500',
    color: '#1976d2',
    fontFamily: 'System',
    textAlign: 'center',
  },
  notesContainer: {
    gap: 12,
  },
  noteCard: {
    backgroundColor: 'white',
    borderRadius: 8,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e0e0e0',
  },
  noteTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
    fontFamily: 'System',
    marginBottom: 8,
  },
  noteContent: {
    fontSize: 14,
    color: '#666',
    fontFamily: 'System',
    lineHeight: 20,
  },
  viewAllButton: {
    paddingVertical: 12,
    alignItems: 'center',
  },
  viewAllText: {
    fontSize: 16,
    fontWeight: '500',
    color: '#1976d2',
    fontFamily: 'System',
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: 48,
    paddingHorizontal: 24,
  },
  emptyIcon: {
    fontSize: 64,
    marginBottom: 16,
  },
  emptyTitle: {
    fontSize: 24,
    fontWeight: '600',
    color: '#333',
    fontFamily: 'System',
    marginBottom: 8,
  },
  emptySubtitle: {
    fontSize: 16,
    color: '#666',
    fontFamily: 'System',
    textAlign: 'center',
    lineHeight: 24,
    marginBottom: 24,
  },
  emptyActionButton: {
    backgroundColor: '#1976d2',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 8,
  },
  emptyActionText: {
    fontSize: 16,
    fontWeight: '500',
    color: 'white',
    fontFamily: 'System',
  },
});

export default MobileDiscoverContainer;