/**
 * SyncStatusContext
 * Global context for tracking cloud sync status
 */

import React, { createContext, useContext, useState, useCallback } from 'react';

const SyncStatusContext = createContext(null);

export const SyncStatusProvider = ({ children }) => {
  const [syncStatus, setSyncStatus] = useState({
    isSyncing: false,
    dirtyCount: 0,
    lastSyncTime: null,
    lastEditTime: null,
    syncError: null,
    isOffline: false,
    isUnauthenticated: false,
  });

  const updateSyncStatus = useCallback((updates) => {
    setSyncStatus((prev) => ({ ...prev, ...updates }));
  }, []);

  const startSync = useCallback((dirtyCount) => {
    setSyncStatus((prev) => ({
      ...prev,
      isSyncing: true,
      dirtyCount,
      syncError: null,
    }));
  }, []);

  const completeSync = useCallback((success) => {
    setSyncStatus((prev) => ({
      ...prev,
      isSyncing: false,
      dirtyCount: 0,
      lastSyncTime: success ? new Date().toISOString() : prev.lastSyncTime,
      syncError: success ? null : prev.syncError,
    }));
  }, []);

  const setSyncError = useCallback(() => {
    setSyncStatus((prev) => ({
      ...prev,
      syncError: 'Sync failed. Your changes will be retried automatically.',
      isSyncing: false,
    }));
  }, []);

  const setOffline = useCallback((isOffline) => {
    setSyncStatus((prev) => ({
      ...prev,
      isOffline,
      isSyncing: false,
      syncError: isOffline ? null : prev.syncError,
    }));
  }, []);

  const setUnauthenticated = useCallback((isUnauthenticated) => {
    setSyncStatus((prev) => ({
      ...prev,
      isUnauthenticated,
      isSyncing: false,
      syncError: isUnauthenticated ? null : prev.syncError,
    }));
  }, []);

  const value = {
    ...syncStatus,
    updateSyncStatus,
    startSync,
    completeSync,
    setSyncError,
    setOffline,
    setUnauthenticated,
  };

  return (
    <SyncStatusContext.Provider value={value}>
      {children}
    </SyncStatusContext.Provider>
  );
};

export const useSyncStatus = () => {
  const context = useContext(SyncStatusContext);
  if (!context) {
    throw new Error('useSyncStatus must be used within SyncStatusProvider');
  }
  return context;
};
