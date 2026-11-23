/**
 * Base content document mirroring server's ContentEntity.
 * Type-specific fields (title, content, name, color, etc.) are stored
 * flat at root level via the index signature, matching the server's
 * [JsonExtensionData] serialization.
 */
export interface ContentDocument {
  id: string;
  userId: string;
  contentType: string;
  createdAt: number;
  updatedAt: number;
  _deleted: boolean;
  [key: string]: any;
}
