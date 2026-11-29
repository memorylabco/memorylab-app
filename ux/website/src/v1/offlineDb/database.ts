import { createRxDatabase, RxDatabase, addRxPlugin, removeRxDatabase } from 'rxdb';
import { getRxStorageDexie } from 'rxdb/plugins/storage-dexie';
import { wrappedValidateAjvStorage } from 'rxdb/plugins/validate-ajv';
import { RxDBDevModePlugin } from 'rxdb/plugins/dev-mode';
import { RxDBQueryBuilderPlugin } from 'rxdb/plugins/query-builder';
import { RxDBUpdatePlugin } from 'rxdb/plugins/update';
import { RxDBLeaderElectionPlugin } from 'rxdb/plugins/leader-election';
import { checkpointWriteSchema, checkpointStoreSchema } from './checkpoints/checkpointSchema';
import { contentSchema } from './content/contentSchema';
import { laterWrite, sameRevision } from '@memorylab/core';

/**
 * Database collections interface
 */
export interface DatabaseCollections {
  checkpoint_store: any; // RxCollection<CheckpointStoreDocument> — subgraph checkpoints, local-only
  checkpoint_writes: any; // RxCollection<CheckpointWriteDocument>
  content: any; // RxCollection<ContentDocument> — unified mixed-type collection
}

/**
 * Application database instance
 */
export type AppDatabase = RxDatabase<DatabaseCollections>;

/**
 * Database manager class
 * Handles initialization and provides access to database and collections
 */
class DatabaseManager {
  private db: AppDatabase | null = null;
  private initPromise: Promise<void> | null = null;
  private currentUserId: string | null = null;
  private userIdListeners: Set<(userId: string | null) => void> = new Set();

  /**
   * Initialize the database
   * Only initializes once, subsequent calls return the same promise
   */
  async initialize(isDevelopment: boolean = false, useMemoryStorage: boolean = false): Promise<void> {
    // Return existing promise if initialization is in progress
    if (this.initPromise) {
      return this.initPromise;
    }

    // Return immediately if already initialized
    if (this.db) {
      return;
    }

    this.initPromise = this._doInitialize(isDevelopment, useMemoryStorage);
    return this.initPromise;
  }

  /**
   * Internal initialization logic
   */
  private async _doInitialize(isDevelopment: boolean, useMemoryStorage: boolean): Promise<void> {
    try {
      // Add plugins for development
      if (isDevelopment) {
        addRxPlugin(RxDBDevModePlugin);
      }

      // Add essential plugins
      addRxPlugin(RxDBQueryBuilderPlugin);
      addRxPlugin(RxDBUpdatePlugin);
      addRxPlugin(RxDBLeaderElectionPlugin);

      // Create database instance with fixed name (single user per browser profile)
      const dbName = 'memorylab';

      let storage: any;
      if (useMemoryStorage) {
        const { getRxStorageMemory } = await import('rxdb/plugins/storage-memory');
        storage = getRxStorageMemory();
      } else {
        storage = isDevelopment
          ? wrappedValidateAjvStorage({ storage: getRxStorageDexie() })
          : getRxStorageDexie();
      }

      this.db = await createRxDatabase<DatabaseCollections>({
        name: dbName,
        storage,
        multiInstance: !useMemoryStorage, // memory storage is single-instance by nature
        eventReduce: true, // Enable event reduce for better performance
        ignoreDuplicate: isDevelopment, // Only allowed in dev-mode
        allowSlowCount: true // Fix for QU14: Running a count() query in slow mode is allowed
      });

      // Add collections
      await this.db.addCollections({
        checkpoint_store: {
          schema: checkpointStoreSchema
        },
        checkpoint_writes: {
          schema: checkpointWriteSchema
        },
        content: {
          schema: contentSchema,
          conflictHandler: {
            isEqual: sameRevision,
            async resolve(i: any) {
              return laterWrite(i.newDocumentState, i.realMasterState);
            }
          }
        }
      });

      // Add standard timestamp hooks to all collections
      const addTimestampHooks = (db: AppDatabase) => {
        Object.values(db.collections).forEach(collection => {
          collection.preInsert((docData: any) => {
            const now = Date.now();
            if (docData.createdAt === undefined) docData.createdAt = now;
            if (docData.updatedAt === undefined) docData.updatedAt = now;
          }, false);
        });
      };
      addTimestampHooks(this.db);

    } catch (error) {
      console.error('Failed to initialize database:', error);
      this.initPromise = null;
      throw error;
    }
  }

  /**
   * Get the database instance
   * Throws error if not initialized
   */
  getDatabase(): AppDatabase {
    if (!this.db) {
      throw new Error('Database not initialized. Call initialize() first.');
    }
    return this.db;
  }

  /**
   * Get the content collection directly (unified mixed-type collection)
   */
  getContentCollection() {
    if (!this.db) {
      throw new Error('Database not initialized. Call initialize() first.');
    }
    return this.db.content;
  }

  /**
   * Check if database is initialized
   */
  isInitialized(): boolean {
    return this.db !== null;
  }

  /**
   * Set the current user ID for filtering queries
   * Call this on login with user.id, on logout with null
   * @param userId - The user's ID (email) or null for anonymous/guest
   */
  setCurrentUserId(userId: string | null): void {
    const changed = this.currentUserId !== userId;
    this.currentUserId = userId;
    if (changed) {
      this.notifyUserIdListeners();
    }
  }

  /**
   * Get the current user ID for filtering queries
   * Returns null if no user is logged in (anonymous/guest mode)
   */
  getCurrentUserId(): string | null {
    return this.currentUserId;
  }

  /**
   * Subscribe to userId changes
   * @param listener - Callback when userId changes
   * @returns Unsubscribe function
   */
  subscribeToUserIdChanges(listener: (userId: string | null) => void): () => void {
    this.userIdListeners.add(listener);
    return () => {
      this.userIdListeners.delete(listener);
    };
  }

  /**
   * Notify all listeners of userId change
   */
  private notifyUserIdListeners(): void {
    this.userIdListeners.forEach(listener => {
      try {
        listener(this.currentUserId);
      } catch (err) {
        console.error('Error in userId listener:', err);
      }
    });
  }

  /**
   * Destroy the database
   * Useful for logout or cleanup
   */
  async destroy(): Promise<void> {
    if (this.db) {
      const dbName = this.db.name;
      await this.db.remove();
      this.db = null;
      this.initPromise = null;
      this.currentUserId = null;
    }
  }

  /**
   * Remove the database completely
   * Deletes all data from IndexedDB
   * Alternative to destroy() that also removes from storage
   */
  async remove(): Promise<void> {
    const dbName = 'memorylab';

    if (this.db && this.db.name === dbName) {
      await this.destroy();
    }

    try {
      // Remove from storage using RxDB's removeRxDatabase
      await removeRxDatabase(dbName, getRxStorageDexie());
    } catch (error) {
      console.error('Failed to remove database:', error);
      throw error;
    }
  }

  /**
   * Export database for debugging
   */
  async exportJSON(): Promise<any> {
    if (!this.db) {
      throw new Error('Database not initialized');
    }
    return this.db.exportJSON();
  }

  /**
   * Import database from JSON
   */
  async importJSON(dump: any): Promise<void> {
    if (!this.db) {
      throw new Error('Database not initialized');
    }
    await this.db.importJSON(dump);
  }
}

// Singleton instance
const databaseManager = new DatabaseManager();

export default databaseManager;
