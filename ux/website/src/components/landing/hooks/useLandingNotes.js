import { useState, useEffect, useCallback } from 'react';

const LANDING_NOTES_KEY = 'landing-demo-notes';

// Default demo notes
const DEFAULT_NOTES = [
  {
    id: 'demo-1',
    title: 'Learning Spanish',
    content: 'Key phrases for travel: "¿Dónde está el baño?" means "Where is the bathroom?" - essential for any traveler!',
    reviewData: {
      createdAt: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(), // 1 day ago
      lastReviewedAt: null,
      nextReviewDate: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      reviewCount: 0,
      difficulty: 1,
      interval: 1
    }
  },
  {
    id: 'demo-2',
    title: 'React Concepts',
    content: 'useState hook allows functional components to have state. It returns an array with the current state value and a setter function.',
    reviewData: {
      createdAt: new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString(), // 2 days ago
      lastReviewedAt: null,
      nextReviewDate: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(),
      reviewCount: 0,
      difficulty: 1,
      interval: 2
    }
  }
];

const generateId = () => 'note-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9);

export const useLandingNotes = () => {
  const [notes, setNotes] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

  // Initialize notes from localStorage or use defaults
  useEffect(() => {
    const savedNotes = localStorage.getItem(LANDING_NOTES_KEY);
    if (savedNotes) {
      try {
        setNotes(JSON.parse(savedNotes));
      } catch (error) {
        console.error('Error parsing saved notes:', error);
        setNotes(DEFAULT_NOTES);
      }
    } else {
      setNotes(DEFAULT_NOTES);
    }
    setIsLoading(false);
  }, []);

  // Save notes to localStorage whenever notes change
  useEffect(() => {
    if (!isLoading && notes.length >= 0) {
      localStorage.setItem(LANDING_NOTES_KEY, JSON.stringify(notes));
    }
  }, [notes, isLoading]);

  return {
    data: notes,
    isLoading
  };
};

export const useSubmitLandingNote = () => {
  const [isLoading, setIsLoading] = useState(false);
  
  const submitNote = useCallback(async ({ title, content }) => {
    setIsLoading(true);
    
    // Simulate API delay
    await new Promise(resolve => setTimeout(resolve, 500));
    
    try {
      const newNote = {
        id: generateId(),
        title: title || '',
        content,
        reviewData: {
          createdAt: new Date().toISOString(),
          lastReviewedAt: null,
          nextReviewDate: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
          reviewCount: 0,
          difficulty: 1,
          interval: 1
        }
      };

      // Update localStorage
      const savedNotes = localStorage.getItem(LANDING_NOTES_KEY);
      const currentNotes = savedNotes ? JSON.parse(savedNotes) : DEFAULT_NOTES;
      const updatedNotes = [...currentNotes, newNote];
      localStorage.setItem(LANDING_NOTES_KEY, JSON.stringify(updatedNotes));
      
      // Trigger a storage event to update the notes list
      window.dispatchEvent(new StorageEvent('storage', {
        key: LANDING_NOTES_KEY,
        newValue: JSON.stringify(updatedNotes)
      }));
      
      setIsLoading(false);
      return newNote;
    } catch (error) {
      setIsLoading(false);
      throw error;
    }
  }, []);

  return [submitNote, { isLoading }];
};

export const useUpdateLandingNote = () => {
  const [isLoading, setIsLoading] = useState(false);
  
  const updateNote = useCallback(async ({ noteId, title, content }) => {
    setIsLoading(true);
    
    // Simulate API delay
    await new Promise(resolve => setTimeout(resolve, 300));
    
    try {
      const savedNotes = localStorage.getItem(LANDING_NOTES_KEY);
      const currentNotes = savedNotes ? JSON.parse(savedNotes) : DEFAULT_NOTES;
      
      const updatedNotes = currentNotes.map(note => 
        note.id === noteId 
          ? { ...note, title: title || '', content }
          : note
      );
      
      localStorage.setItem(LANDING_NOTES_KEY, JSON.stringify(updatedNotes));
      
      // Trigger a storage event to update the notes list
      window.dispatchEvent(new StorageEvent('storage', {
        key: LANDING_NOTES_KEY,
        newValue: JSON.stringify(updatedNotes)
      }));
      
      setIsLoading(false);
      return { noteId, title, content };
    } catch (error) {
      setIsLoading(false);
      throw error;
    }
  }, []);

  return [updateNote, { isLoading }];
};

export const useDeleteLandingNote = () => {
  const [isLoading, setIsLoading] = useState(false);
  
  const deleteNote = useCallback(async ({ noteId }) => {
    setIsLoading(true);
    
    // Simulate API delay
    await new Promise(resolve => setTimeout(resolve, 300));
    
    try {
      const savedNotes = localStorage.getItem(LANDING_NOTES_KEY);
      const currentNotes = savedNotes ? JSON.parse(savedNotes) : DEFAULT_NOTES;
      
      const updatedNotes = currentNotes.filter(note => note.id !== noteId);
      
      localStorage.setItem(LANDING_NOTES_KEY, JSON.stringify(updatedNotes));
      
      // Trigger a storage event to update the notes list
      window.dispatchEvent(new StorageEvent('storage', {
        key: LANDING_NOTES_KEY,
        newValue: JSON.stringify(updatedNotes)
      }));
      
      setIsLoading(false);
      return { noteId };
    } catch (error) {
      setIsLoading(false);
      throw error;
    }
  }, []);

  return [deleteNote, { isLoading }];
};