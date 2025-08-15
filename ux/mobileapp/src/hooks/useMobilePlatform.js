import { useState, useCallback } from 'react';
import * as AuthSession from 'expo-auth-session';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';
import config from '../config';
import { Alert } from 'react-native';

// Complete WebBrowser auth sessions on redirect
WebBrowser.maybeCompleteAuthSession();

const TOKEN_KEY = 'auth_token';
const USER_KEY = 'user_data';

// Mobile-specific hooks that provide the same API as webapp/chrome extension hooks
export const useMobilePlatform = () => {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  // Google OAuth hook
  const useGoogleLogin = () => {
    const [isLoginLoading, setIsLoginLoading] = useState(false);

    const discovery = AuthSession.useAutoDiscovery('https://accounts.google.com');

    const [request, response, promptAsync] = AuthSession.useAuthRequest(
      {
        clientId: config.googleClientId,
        scopes: ['openid', 'profile', 'email'],
        redirectUri: AuthSession.makeRedirectUri({ useProxy: true }),
      },
      discovery
    );

    const googleLogin = useCallback(async () => {
      if (!request) return;
      
      try {
        setIsLoginLoading(true);
        setError(null);

        // Prompt for Google OAuth
        const result = await promptAsync();
        
        if (result.type === 'success' && result.authentication) {
          const { accessToken, idToken } = result.authentication;
          
          // Send the idToken to our backend for validation
          const response = await fetch(`${config.authUrl}/google-login`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ 
              token: idToken,
              platform: 'mobile'
            }),
          });

          if (response.ok) {
            const data = await response.json();
            
            // Store the JWT token and user data securely
            await SecureStore.setItemAsync(TOKEN_KEY, data.token);
            await SecureStore.setItemAsync(USER_KEY, JSON.stringify(data.user));
            
            return { user: data.user, token: data.token };
          } else {
            const errorData = await response.json();
            throw new Error(errorData.message || 'Login failed');
          }
        } else if (result.type === 'cancel') {
          throw new Error('Login cancelled');
        } else {
          throw new Error('Login failed');
        }
      } catch (err) {
        setError(err.message);
        throw err;
      } finally {
        setIsLoginLoading(false);
      }
    }, [request, promptAsync]);

    return { googleLogin, isLoginLoading };
  };

  // Get stored token
  const getStoredToken = useCallback(async () => {
    try {
      return await SecureStore.getItemAsync(TOKEN_KEY);
    } catch (error) {
      console.error('Error getting stored token:', error);
      return null;
    }
  }, []);

  // Get stored user
  const getStoredUser = useCallback(async () => {
    try {
      const userData = await SecureStore.getItemAsync(USER_KEY);
      return userData ? JSON.parse(userData) : null;
    } catch (error) {
      console.error('Error getting stored user:', error);
      return null;
    }
  }, []);

  // Clear storage (logout)
  const clearStorage = useCallback(async () => {
    try {
      await SecureStore.deleteItemAsync(TOKEN_KEY);
      await SecureStore.deleteItemAsync(USER_KEY);
    } catch (error) {
      console.error('Error clearing storage:', error);
    }
  }, []);

  // API fetch wrapper with auth
  const authenticatedFetch = useCallback(async (url, options = {}) => {
    try {
      const token = await getStoredToken();
      
      const response = await fetch(url, {
        ...options,
        headers: {
          'Content-Type': 'application/json',
          'X-USER-AUTH': token,
          ...options.headers,
        },
      });

      if (!response.ok) {
        const errorData = await response.text();
        let errorMessage;
        try {
          const parsedError = JSON.parse(errorData);
          errorMessage = parsedError.message || `HTTP ${response.status}`;
        } catch {
          errorMessage = errorData || `HTTP ${response.status}`;
        }
        
        const error = new Error(errorMessage);
        error.status = response.status;
        throw error;
      }

      const contentType = response.headers.get('content-type');
      if (contentType && contentType.includes('application/json')) {
        return await response.json();
      }
      return await response.text();
    } catch (error) {
      console.error('API Error:', error);
      throw error;
    }
  }, [getStoredToken]);

  // Notes hooks (matching webapp patterns)
  const useGetNotes = () => ({
    refetch: useCallback(async () => {
      try {
        setIsLoading(true);
        const data = await authenticatedFetch(`${config.apiUrl}/notes`);
        return { data };
      } catch (error) {
        throw error;
      } finally {
        setIsLoading(false);
      }
    }, [authenticatedFetch])
  });

  const useCreateNote = () => ({
    mutate: useCallback(async (noteData) => {
      return await authenticatedFetch(`${config.apiUrl}/notes`, {
        method: 'POST',
        body: JSON.stringify(noteData),
      });
    }, [authenticatedFetch])
  });

  const useUpdateNote = () => ({
    mutate: useCallback(async ({ id, ...noteData }) => {
      return await authenticatedFetch(`${config.apiUrl}/notes/${id}`, {
        method: 'PUT',
        body: JSON.stringify(noteData),
      });
    }, [authenticatedFetch])
  });

  const useDeleteNote = () => ({
    mutate: useCallback(async (id) => {
      return await authenticatedFetch(`${config.apiUrl}/notes/${id}`, {
        method: 'DELETE',
      });
    }, [authenticatedFetch])
  });

  const useCompleteNote = () => ({
    mutate: useCallback(async (noteData) => {
      return await authenticatedFetch(`${config.apiUrl}/notes/complete`, {
        method: 'POST',
        body: JSON.stringify(noteData),
      });
    }, [authenticatedFetch])
  });

  // Revision hooks
  const useGetDueNotes = () => ({
    refetch: useCallback(async () => {
      try {
        setIsLoading(true);
        const data = await authenticatedFetch(`${config.apiUrl}/asrs/due`);
        return { data };
      } catch (error) {
        throw error;
      } finally {
        setIsLoading(false);
      }
    }, [authenticatedFetch])
  });

  const useSubmitRevision = () => ({
    mutate: useCallback(async (revisionData) => {
      return await authenticatedFetch(`${config.apiUrl}/asrs/review`, {
        method: 'POST',
        body: JSON.stringify(revisionData),
      });
    }, [authenticatedFetch])
  });

  // Show native alert for errors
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
    authenticatedFetch,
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

// Export individual hooks for easier usage
export const useMobileAuth = () => {
  const { useGoogleLogin, getStoredToken, getStoredUser, clearStorage } = useMobilePlatform();
  return { useGoogleLogin, getStoredToken, getStoredUser, clearStorage };
};

export const useMobileApi = () => {
  const {
    authenticatedFetch,
    useGetNotes,
    useCreateNote,
    useUpdateNote,
    useDeleteNote,
    useCompleteNote,
    useGetDueNotes,
    useSubmitRevision,
  } = useMobilePlatform();
  
  return {
    authenticatedFetch,
    useGetNotes,
    useCreateNote,
    useUpdateNote,
    useDeleteNote,
    useCompleteNote,
    useGetDueNotes,
    useSubmitRevision,
  };
};