/**
 * Cloud Storage Provider — Core Type Definitions
 *
 * Every cloud storage provider (Google Drive, Dropbox, …) implements the
 * CloudStorageProvider interface. The UI codes against this interface — never
 * against a specific provider.
 *
 * Unlike a JSON-document app, happypaint's portable artifact is already a
 * binary `.happypaint` Blob (see storage/happypaint-file.ts). So providers are
 * **Blob-based**: they store and retrieve opaque bytes and stay completely
 * ignorant of the document model. No extra compression — the container is
 * already deflate-compressed internally.
 *
 * See docs/cloud-storage.md for the full specification.
 */

// ── File & Folder Metadata ──────────────────────────────────

/** Metadata about a stored file (not the bytes themselves). */
export interface CloudFileInfo {
  id: string; // Provider-specific file ID
  name: string; // Display name (without extension)
  mimeType?: string;
  size?: number; // Bytes
  createdAt?: string; // ISO 8601
  updatedAt?: string; // ISO 8601
  thumbnailUrl?: string;
  shared?: boolean;
}

/** Folder metadata for browsing. */
export interface FolderInfo {
  id: string;
  name: string;
  parentId?: string;
}

// ── Configuration ───────────────────────────────────────────

/** Per-provider configuration, persisted in localStorage. */
export interface ProviderConfig {
  providerId: string; // e.g. "google-drive"
  displayName: string;
  folderId?: string; // Default save folder ID
}

// ── Auth ────────────────────────────────────────────────────

/** Reactive auth state exposed by each provider. */
export interface AuthState {
  isAuthenticated: boolean;
  userEmail?: string;
  userName?: string;
  userAvatar?: string;
  expiresAt?: number; // Token expiry (Unix ms)
}

// ── List / Pagination ───────────────────────────────────────

/** Options for listing files from a provider. */
export interface ListOptions {
  folderId?: string;
  query?: string;
  pageSize?: number; // Default: 50
  pageToken?: string; // Cursor for next page
  orderBy?: 'name' | 'modifiedTime' | 'createdTime';
}

/** Paginated file list result. */
export interface ListResult {
  files: CloudFileInfo[];
  nextPageToken?: string;
  hasMore: boolean;
}

// ── Save ────────────────────────────────────────────────────

/** Options for the save operation. */
export interface SaveOptions {
  /** File name (without extension) — `.happypaint` is appended. */
  fileName: string;
  folderId?: string; // Override default folder
  description?: string;
  overwriteFileId?: string; // Update an existing file in place
}

// ── Provider Interface ──────────────────────────────────────

/**
 * The interface all cloud storage providers implement. UI components program
 * against this — never against a specific provider's API. Adding a new
 * provider means implementing this interface and registering it.
 */
export interface CloudStorageProvider {
  // ── Identity ──
  readonly id: string;
  readonly displayName: string;
  readonly icon: string;
  readonly supportsAuth: boolean;
  readonly supportsFolders: boolean;

  // ── Auth ──
  getAuthState(): AuthState;
  signIn(): Promise<void>;
  signOut(): Promise<void>;
  /** Subscribe to auth state changes. Returns an unsubscribe function. */
  onAuthStateChange(cb: (state: AuthState) => void): () => void;

  // ── CRUD (Blob in, Blob out) ──
  save(blob: Blob, options: SaveOptions): Promise<CloudFileInfo>;
  load(fileId: string): Promise<Blob>;
  delete(fileId: string): Promise<void>;
  list(options?: ListOptions): Promise<ListResult>;

  // ── Folders ──
  listFolders(parentId?: string): Promise<FolderInfo[]>;
  createFolder(name: string, parentId?: string): Promise<FolderInfo>;

  // ── Lifecycle ──
  initialize(config?: ProviderConfig): Promise<void>;
  dispose(): void;
}

// ── Registry ────────────────────────────────────────────────

/** Entry in the provider registry. */
export interface ProviderRegistration {
  id: string;
  displayName: string;
  icon: string;
  factory: (config?: ProviderConfig) => CloudStorageProvider;
  featureFlag?: string;
}
