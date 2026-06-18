/**
 * Storage Manager — Singleton Orchestrator
 *
 * Sits between the UI and cloud providers. Manages the active provider,
 * persists configuration in localStorage, and delegates CRUD operations.
 * Payloads are opaque `.happypaint` Blobs (see storage/cloud/types.ts).
 */

import type {
  AuthState,
  CloudFileInfo,
  CloudStorageProvider,
  ListOptions,
  ListResult,
  ProviderConfig,
  ProviderRegistration,
  SaveOptions,
} from './types';
import { ProviderRegistry } from './provider-registry';

const CONFIG_KEY = 'happypaint:cloud:config';

export class StorageManager {
  private registry: ProviderRegistry;
  private activeProvider: CloudStorageProvider | null = null;
  private config: ProviderConfig | null = null;

  constructor(registry: ProviderRegistry) {
    this.registry = registry;
  }

  // ── Provider management ────────────────────────────────────

  /** Get the currently active provider (or null). */
  getActiveProvider(): CloudStorageProvider | null {
    return this.activeProvider;
  }

  /** Set (or switch) the active cloud provider. */
  async setActiveProvider(providerId: string, config?: ProviderConfig): Promise<void> {
    if (this.activeProvider) {
      this.activeProvider.dispose();
      this.activeProvider = null;
    }

    const provider = this.registry.createProvider(providerId, config);
    this.config = config ?? { providerId, displayName: provider.displayName };
    await provider.initialize(config);
    this.activeProvider = provider;
    this.persistConfig();
  }

  /** Get all available provider registrations. */
  getAvailableProviders(): ProviderRegistration[] {
    return this.registry.getAll();
  }

  /**
   * Restore the last-used provider from localStorage.
   * Call once at app startup. Fails silently if no config / provider not found.
   */
  async restoreFromConfig(): Promise<void> {
    const config = this.loadPersistedConfig();
    if (!config) return;
    try {
      await this.setActiveProvider(config.providerId, config);
    } catch (e) {
      console.warn('[StorageManager] Failed to restore provider:', e);
    }
  }

  // ── Delegated CRUD ─────────────────────────────────────────

  async save(blob: Blob, options: SaveOptions): Promise<CloudFileInfo> {
    this.ensureProvider();
    return this.activeProvider!.save(blob, options);
  }

  async load(fileId: string): Promise<Blob> {
    this.ensureProvider();
    return this.activeProvider!.load(fileId);
  }

  async delete(fileId: string): Promise<void> {
    this.ensureProvider();
    return this.activeProvider!.delete(fileId);
  }

  async list(options?: ListOptions): Promise<ListResult> {
    this.ensureProvider();
    return this.activeProvider!.list(options);
  }

  // ── Auth delegation ────────────────────────────────────────

  getAuthState(): AuthState {
    return this.activeProvider?.getAuthState() ?? { isAuthenticated: false };
  }

  async signIn(): Promise<void> {
    this.ensureProvider();
    return this.activeProvider!.signIn();
  }

  async signOut(): Promise<void> {
    this.ensureProvider();
    await this.activeProvider!.signOut();
  }

  // ── Config persistence ─────────────────────────────────────

  getConfig(): ProviderConfig | null {
    return this.config;
  }

  clearConfig(): void {
    try {
      localStorage.removeItem(CONFIG_KEY);
    } catch {
      /* ignore */
    }
    this.config = null;
  }

  private persistConfig(): void {
    if (!this.config) return;
    try {
      localStorage.setItem(CONFIG_KEY, JSON.stringify(this.config));
    } catch {
      console.warn('[StorageManager] Failed to persist config');
    }
  }

  private loadPersistedConfig(): ProviderConfig | null {
    try {
      const raw = localStorage.getItem(CONFIG_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  // ── Internal ───────────────────────────────────────────────

  private ensureProvider(): void {
    if (!this.activeProvider) {
      throw new Error('No cloud storage provider configured.');
    }
  }
}
