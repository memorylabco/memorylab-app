import { useState, useCallback } from 'react';
import { Alert } from 'react-native';
import config from '../config';

// Simplified mobile platform hooks without authentication for initial testing
export const useMobilePlatformSimple = () => {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  // Mock authentication for now
  const useGoogleLogin = () => {
    const [isLoginLoading, setIsLoginLoading] = useState(false);

    const googleLogin = useCallback(async () => {
      try {
        setIsLoginLoading(true);
        setError(null);

        // Mock successful login
        await new Promise(resolve => setTimeout(resolve, 1000));
        
        const mockResult = {
          user: { name: 'Test User', email: 'test@example.com' },
          token: 'mock-token-123'
        };
        
        return mockResult;
      } catch (err) {
        setError(err.message);
        throw err;
      } finally {
        setIsLoginLoading(false);
      }
    }, []);

    return { googleLogin, isLoginLoading };
  };

  // Mock API calls
  const useGetNotes = () => ({
    refetch: useCallback(async () => {
      try {
        setIsLoading(true);
        await new Promise(resolve => setTimeout(resolve, 500));
        
        const mockNotes = [
          { id: 1, title: 'Sample Note 1', content: 'This is a sample note to test the UI' },
          { id: 2, title: 'Another Note', content: 'Another sample note with some content' },
          { id: 3, title: 'Third Note', content: 'More sample content for testing' },
        ];
        
        return { data: mockNotes };
      } catch (error) {
        throw error;
      } finally {
        setIsLoading(false);
      }
    }, [])
  });

  const useGetDueNotes = () => ({
    refetch: useCallback(async () => {
      try {
        setIsLoading(true);
        await new Promise(resolve => setTimeout(resolve, 500));
        
        const mockDueNotes = [
          { id: 1, title: 'Review Note', content: 'This note is due for review' },
        ];
        
        return { data: mockDueNotes };
      } catch (error) {
        throw error;
      } finally {
        setIsLoading(false);
      }
    }, [])
  });

  // Other hooks return mock functions
  const useCreateNote = () => ({
    mutate: useCallback(async (noteData) => {
      await new Promise(resolve => setTimeout(resolve, 500));
      return { id: Date.now(), ...noteData };
    }, [])
  });

  const useUpdateNote = () => ({
    mutate: useCallback(async ({ id, ...noteData }) => {
      await new Promise(resolve => setTimeout(resolve, 500));
      return { id, ...noteData };
    }, [])
  });

  const useDeleteNote = () => ({
    mutate: useCallback(async (id) => {
      await new Promise(resolve => setTimeout(resolve, 500));
      return { success: true };
    }, [])
  });

  const useCompleteNote = () => ({
    mutate: useCallback(async (noteData) => {
      await new Promise(resolve => setTimeout(resolve, 500));
      return { ...noteData, completed: true };
    }, [])
  });

  const useSubmitRevision = () => ({
    mutate: useCallback(async (revisionData) => {
      await new Promise(resolve => setTimeout(resolve, 500));
      return { success: true };
    }, [])
  });

  // Mock storage functions
  const getStoredToken = useCallback(async () => {
    return 'mock-token-123';
  }, []);

  const getStoredUser = useCallback(async () => {
    return { name: 'Test User', email: 'test@example.com' };
  }, []);

  const clearStorage = useCallback(async () => {
    console.log('Storage cleared');
  }, []);

  // Show native alerts
  const showError = useCallback((message) => {
    Alert.alert('Error', message, [{ text: 'OK' }]);
  }, []);

  const showSuccess = useCallback((message) => {
    Alert.alert('Success', message, [{ text: 'OK' }]);
  }, []);

  return {
    useGoogleLogin,
    getStoredToken,
    getStoredUser,
    clearStorage,
    useGetNotes,
    useCreateNote,
    useUpdateNote,
    useDeleteNote,
    useCompleteNote,
    useGetDueNotes,
    useSubmitRevision,
    showError,
    showSuccess,
    isLoading,
    error,
  };
};

// Export simplified hooks for easier usage
export const useMobileAuth = () => {
  const { useGoogleLogin, getStoredToken, getStoredUser, clearStorage } = useMobilePlatformSimple();
  return { useGoogleLogin, getStoredToken, getStoredUser, clearStorage };
};

export const useMobileApi = () => {
  const {
    useGetNotes,
    useCreateNote,
    useUpdateNote,
    useDeleteNote,
    useCompleteNote,
    useGetDueNotes,
    useSubmitRevision,
  } = useMobilePlatformSimple();
  
  return {
    useGetNotes,
    useCreateNote,
    useUpdateNote,
    useDeleteNote,
    useCompleteNote,
    useGetDueNotes,
    useSubmitRevision,
  };
};