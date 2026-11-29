import { createContext, useContext, useState, useMemo, useCallback } from 'react';
import SnackbarNotification from './SnackbarNotification';

const NotificationContext = createContext();

/**
 * NotificationProvider - Provides notification functionality to all child components
 *
 * @param {Object} props
 * @param {ReactNode} props.children - Child components
 */
export const NotificationProvider = ({ children }) => {
  const [notification, setNotification] = useState({
    open: false,
    message: '',
    severity: 'success'
  });

  const showNotification = useCallback((message, severity = 'success') => {
    setNotification({
      open: true,
      message,
      severity
    });
  }, []);

  const hideNotification = useCallback(() => {
    setNotification(prev => ({
      ...prev,
      open: false
    }));
  }, []);

  // Memoize context value to prevent unnecessary re-renders
  const contextValue = useMemo(() => ({ showNotification }), [showNotification]);

  return (
    <NotificationContext.Provider value={contextValue}>
      {children}
      <SnackbarNotification
        open={notification.open}
        message={notification.message}
        severity={notification.severity}
        onClose={hideNotification}
      />
    </NotificationContext.Provider>
  );
};

/**
 * useNotification - Hook to access notification functionality
 *
 * @returns {Object} - { showNotification: (message, severity) => void }
 *
 * @example
 * const { showNotification } = useNotification();
 * showNotification('Success!', 'success');
 * showNotification('Error occurred', 'error');
 */
export const useNotification = () => {
  const context = useContext(NotificationContext);
  if (!context) {
    throw new Error('useNotification must be used within NotificationProvider');
  }
  return context;
};

export default NotificationContext;
