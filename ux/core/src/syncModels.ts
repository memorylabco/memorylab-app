import type { ContentDocument } from './contentDocument';

// A checkpoint stored by the older API is { updatedAt, id }.
export interface Checkpoint {
  token: string | null;
}

export interface PullResponse {
  documents: ContentDocument[];
  checkpoint: Checkpoint;
}

export interface SyncStatus {
  isSyncing: boolean;
  lastSyncTime?: string;  // last completed pull
  lastEditTime?: string;  // last completed push
  error?: string;
  isNetworkError?: boolean;
}
