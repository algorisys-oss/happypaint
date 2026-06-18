/**
 * Google Drive Storage Provider
 *
 * Implements CloudStorageProvider for Google Drive API v3. Auth via PKCE OAuth
 * (see google-drive-auth.ts). Files are stored as opaque `.happypaint` blobs in
 * a "HappyPaint" folder (auto-created on first save). The `.happypaint`
 * container is already compressed, so we upload the bytes as-is.
 *
 * Uses the narrow `drive.file` scope — HappyPaint only ever sees files it
 * created or that the user explicitly opened with it.
 *
 * See docs/cloud-storage.md for API details.
 */

import type {
  AuthState,
  CloudFileInfo,
  CloudStorageProvider,
  FolderInfo,
  ListOptions,
  ListResult,
  ProviderConfig,
  SaveOptions,
} from '../types';
import { HAPPYPAINT_MIME } from '../../happypaint-file';
import { saveTokens, loadTokens, clearTokens, type StoredTokens } from '../token-store';
import { initiateGoogleAuth } from './google-drive-auth';

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const FOLDER_NAME = 'HappyPaint';
const PROVIDER_ID = 'google-drive';
const FILE_EXT = '.happypaint';

export class GoogleDriveProvider implements CloudStorageProvider {
  // ── Identity ───────────────────────────────────────────

  readonly id = PROVIDER_ID;
  readonly displayName = 'Google Drive';
  readonly icon = 'Cloud';
  readonly supportsAuth = true;
  readonly supportsFolders = true;

  // ── State ──────────────────────────────────────────────

  private tokens: StoredTokens | null = null;
  private config: ProviderConfig | null = null;
  private defaultFolderId: string | null = null;
  private authCallbacks = new Set<(state: AuthState) => void>();

  constructor(config?: ProviderConfig) {
    this.config = config ?? null;
  }

  // ── Lifecycle ──────────────────────────────────────────

  async initialize(config?: ProviderConfig): Promise<void> {
    this.config = config ?? this.config;
    this.tokens = loadTokens(PROVIDER_ID);
    if (this.tokens) {
      this.notifyAuthChange();
    }
  }

  dispose(): void {
    this.authCallbacks.clear();
  }

  // ── Auth ───────────────────────────────────────────────

  getAuthState(): AuthState {
    if (!this.tokens) {
      return { isAuthenticated: false };
    }
    return {
      isAuthenticated: true,
      userEmail: this.tokens.userEmail,
      userName: this.tokens.userName,
      userAvatar: this.tokens.userAvatar,
      expiresAt: this.tokens.expiresAt,
    };
  }

  async signIn(): Promise<void> {
    this.tokens = await initiateGoogleAuth();
    saveTokens(PROVIDER_ID, this.tokens);
    this.notifyAuthChange();
  }

  async signOut(): Promise<void> {
    if (this.tokens) {
      try {
        await fetch(`https://oauth2.googleapis.com/revoke?token=${this.tokens.accessToken}`, {
          method: 'POST',
        });
      } catch {
        // best-effort
      }
    }
    clearTokens(PROVIDER_ID);
    this.tokens = null;
    this.defaultFolderId = null;
    this.notifyAuthChange();
  }

  onAuthStateChange(cb: (state: AuthState) => void): () => void {
    this.authCallbacks.add(cb);
    return () => {
      this.authCallbacks.delete(cb);
    };
  }

  // ── Save ───────────────────────────────────────────────

  async save(blob: Blob, options: SaveOptions): Promise<CloudFileInfo> {
    this.ensureAuth();

    const fileName = (options.fileName || 'untitled') + FILE_EXT;

    if (options.overwriteFileId) {
      return this.updateFile(options.overwriteFileId, blob, fileName);
    }
    const folderId = options.folderId || (await this.ensureDefaultFolder());
    return this.createFile(fileName, blob, folderId);
  }

  // ── Load ───────────────────────────────────────────────

  async load(fileId: string): Promise<Blob> {
    this.ensureAuth();
    const response = await this.fetchWithAuth(`${DRIVE_API}/files/${fileId}?alt=media`);
    return response.blob();
  }

  // ── Delete ─────────────────────────────────────────────

  async delete(fileId: string): Promise<void> {
    this.ensureAuth();
    await this.fetchWithAuth(`${DRIVE_API}/files/${fileId}`, { method: 'DELETE' });
  }

  // ── List ───────────────────────────────────────────────

  async list(options?: ListOptions): Promise<ListResult> {
    this.ensureAuth();

    const folderId = options?.folderId || (await this.ensureDefaultFolder());

    let q = `'${folderId}' in parents and trashed = false`;
    if (options?.query) {
      q += ` and name contains '${options.query.replace(/'/g, "\\'")}'`;
    }

    const orderBy =
      options?.orderBy === 'name'
        ? 'name'
        : options?.orderBy === 'createdTime'
          ? 'createdTime desc'
          : 'modifiedTime desc';

    const params = new URLSearchParams({
      q,
      fields: 'nextPageToken,files(id,name,mimeType,size,createdTime,modifiedTime,thumbnailLink,shared)',
      orderBy,
      pageSize: String(options?.pageSize || 50),
    });
    if (options?.pageToken) {
      params.set('pageToken', options.pageToken);
    }

    const data = await this.fetchJson(`${DRIVE_API}/files?${params}`);
    return {
      files: (data.files || []).map(mapDriveFile),
      nextPageToken: data.nextPageToken,
      hasMore: !!data.nextPageToken,
    };
  }

  // ── Folders ────────────────────────────────────────────

  async listFolders(parentId?: string): Promise<FolderInfo[]> {
    this.ensureAuth();
    const pid = parentId || 'root';
    const q = `'${pid}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
    const params = new URLSearchParams({
      q,
      fields: 'files(id,name,parents)',
      orderBy: 'name',
      pageSize: '100',
    });
    const data = await this.fetchJson(`${DRIVE_API}/files?${params}`);
    return (data.files || []).map((f: any) => ({
      id: f.id,
      name: f.name,
      parentId: f.parents?.[0],
    }));
  }

  async createFolder(name: string, parentId?: string): Promise<FolderInfo> {
    this.ensureAuth();
    const metadata: Record<string, any> = {
      name,
      mimeType: 'application/vnd.google-apps.folder',
    };
    if (parentId) metadata.parents = [parentId];

    const response = await this.fetchWithAuth(`${DRIVE_API}/files`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(metadata),
    });
    const data = await response.json();
    return { id: data.id, name: data.name, parentId };
  }

  // ── Private: File Operations ───────────────────────────

  private async createFile(name: string, body: Blob, folderId: string): Promise<CloudFileInfo> {
    const metadata = { name, mimeType: HAPPYPAINT_MIME, parents: [folderId] };
    const form = new FormData();
    form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
    form.append('file', body);

    const url = `${DRIVE_UPLOAD}/files?uploadType=multipart&fields=id,name,mimeType,size,createdTime,modifiedTime`;
    const response = await this.fetchWithAuth(url, { method: 'POST', body: form });
    const data = await response.json();
    return mapDriveFile(data);
  }

  private async updateFile(fileId: string, body: Blob, name: string): Promise<CloudFileInfo> {
    // Update name first…
    await this.fetchWithAuth(`${DRIVE_API}/files/${fileId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    });
    // …then the content.
    const response = await this.fetchWithAuth(
      `${DRIVE_UPLOAD}/files/${fileId}?uploadType=media&fields=id,name,mimeType,size,createdTime,modifiedTime`,
      { method: 'PATCH', headers: { 'Content-Type': HAPPYPAINT_MIME }, body },
    );
    const data = await response.json();
    return mapDriveFile(data);
  }

  // ── Private: Default Folder ────────────────────────────

  private async ensureDefaultFolder(): Promise<string> {
    if (this.config?.folderId) return this.config.folderId;
    if (this.defaultFolderId) return this.defaultFolderId;

    const q = `name = '${FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and 'root' in parents and trashed = false`;
    const data = await this.fetchJson(`${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id,name)`);

    if (data.files?.length > 0) {
      this.defaultFolderId = data.files[0].id;
    } else {
      const folder = await this.createFolder(FOLDER_NAME);
      this.defaultFolderId = folder.id;
    }
    return this.defaultFolderId!;
  }

  // ── Private: HTTP ──────────────────────────────────────

  private ensureAuth(): void {
    if (!this.tokens || this.tokens.expiresAt < Date.now()) {
      this.tokens = null;
      clearTokens(PROVIDER_ID);
      this.notifyAuthChange();
      throw new Error('Session expired. Please sign in to Google Drive again.');
    }
  }

  private async fetchWithAuth(url: string, init?: RequestInit): Promise<Response> {
    this.ensureAuth();
    const response = await fetch(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${this.tokens!.accessToken}`,
        ...(init?.headers as Record<string, string> | undefined),
      },
    });

    if (response.status === 401) {
      this.tokens = null;
      clearTokens(PROVIDER_ID);
      this.notifyAuthChange();
      throw new Error('Session expired. Please sign in to Google Drive again.');
    }
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      const message = error.error?.message || `Google Drive error: ${response.status}`;
      throw new Error(message);
    }
    return response;
  }

  private async fetchJson(url: string): Promise<any> {
    const response = await this.fetchWithAuth(url);
    return response.json();
  }

  private notifyAuthChange(): void {
    const state = this.getAuthState();
    for (const cb of this.authCallbacks) {
      cb(state);
    }
  }
}

// ── Helpers ────────────────────────────────────────────────

function mapDriveFile(f: any): CloudFileInfo {
  return {
    id: f.id,
    name: f.name?.replace(/\.happypaint$/i, '') || f.name,
    mimeType: f.mimeType,
    size: f.size ? parseInt(f.size, 10) : undefined,
    createdAt: f.createdTime,
    updatedAt: f.modifiedTime,
    thumbnailUrl: f.thumbnailLink,
    shared: f.shared,
  };
}
