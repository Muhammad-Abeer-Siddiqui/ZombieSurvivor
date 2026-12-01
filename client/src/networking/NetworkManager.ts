import { Client, Room } from 'colyseus.js';
import { GameRoomState, PlayerInput } from '@zombie-survivor/shared';

/** Authoritative answer to a shop purchase request */
export interface ShopResult {
  ok: boolean;
  itemId: string;
  type: 'weapon' | 'upgrade' | 'unknown';
}

/** Callback fired when the connection/room state changes */
export interface ConnectionStatus {
  connected: boolean;
  roomId?: string;
  sessionId?: string;
  error?: string;
}

/**
 * Wraps a Colyseus room connection.
 * - Connects to the server via WebSocket
 * - Sends PlayerInput each frame
 * - Exposes the room state for rendering
 */
export class NetworkManager {
  private client: Client;
  private room: Room<GameRoomState> | null = null;
  private _sessionId: string = '';
  private _connectionStatus: ConnectionStatus = { connected: false };

  /** Callback fired when connection status changes */
  onStatusChange: ((status: ConnectionStatus) => void) | null = null;

  /** Callback fired when room state changes (per-frame sync) */
  onStateChange: ((state: GameRoomState) => void) | null = null;

  /** Callback fired when the server confirms or rejects a shop purchase */
  onShopResult: ((result: ShopResult) => void) | null = null;

  /**
   * Server URL — set via VITE_SERVER_URL env var, or derived from the page host
   * on port 2567 for dev. Deriving the host means opening the dev site from a
   * phone / another machine on the LAN reaches the machine serving the game
   * rather than the device itself (which "localhost" would target).
   */
  static getServerUrl(): string {
    const configured = import.meta.env.VITE_SERVER_URL;
    if (configured) return configured;

    // A production build served by the game server itself (tunnel or deploy)
    // talks to that same origin; local dev/preview uses the separate server port.
    const isLocalHost = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname);
    if (!import.meta.env.DEV && !isLocalHost) return window.location.origin;

    const host = window.location.hostname || 'localhost';
    const protocol = window.location.protocol === 'https:' ? 'https:' : 'http:';
    return `${protocol}//${host}:2567`;
  }

  /**
   * Browser XHR failures reject with a raw ProgressEvent that has no `message`,
   * which used to surface as "undefined" in the UI. Produce something useful.
   */
  static describeError(err: unknown): string {
    const anyErr = err as any;
    if (anyErr?.message) return anyErr.message;
    if (anyErr?.data?.error) return anyErr.data.error;
    if (anyErr?.statusMessage) return anyErr.statusMessage;
    if (anyErr?.statusCode) return `server returned HTTP ${anyErr.statusCode}`;

    const url = NetworkManager.getServerUrl();
    const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(url);
    return isLocal
      ? `cannot reach the game server at ${url} — is "npm run dev:server" running?`
      : `cannot reach the game server at ${url} — the server may be offline or still starting`;
  }

  constructor() {
    this.client = new Client(NetworkManager.getServerUrl());
  }

  /** The Colyseus session ID (set after joining) */
  get sessionId(): string {
    return this._sessionId;
  }

  /** Current connection status */
  get connectionStatus(): ConnectionStatus {
    return this._connectionStatus;
  }

  /** Access the room directly for advanced use */
  getRoom(): Room<GameRoomState> | null {
    return this.room;
  }

  /** Set up listeners on the current room (shared setup method) */
  private setupRoomListeners(): void {
    if (!this.room) return;

    this._sessionId = this.room.sessionId;
    this._connectionStatus = {
      connected: true,
      roomId: this.room.roomId,
      sessionId: this.room.sessionId,
    };
    this.onStatusChange?.(this._connectionStatus);

    // Listen for state changes
    this.room.onStateChange((state: GameRoomState) => {
      this.onStateChange?.(state);
    });

    // Server-confirmed shop purchases (the client never assumes success)
    this.room.onMessage('shopResult', (result: ShopResult) => {
      this.onShopResult?.(result);
    });

    // Listen for errors
    this.room.onError((code: number, message?: string) => {
      console.error(`[Network] Room error ${code}: ${message}`);
      this._connectionStatus = { ...this._connectionStatus, error: message };
      this.onStatusChange?.(this._connectionStatus);
    });

    // Listen for leave
    this.room.onLeave((code: number) => {
      console.log(`[Network] Left room (code: ${code})`);
      this._connectionStatus = { connected: false };
      this.onStatusChange?.(this._connectionStatus);
      this.room = null;
    });
  }

  /** Join or create a game room (backward compatible — used for quick-join) */
  async joinOrCreate(options?: { name?: string }): Promise<void> {
    try {
      this.room = await this.client.joinOrCreate<GameRoomState>('game', options, GameRoomState);
      this.setupRoomListeners();
      console.log(`[Network] Joined room ${this.room.roomId} as ${this.room.sessionId}`);
    } catch (err: any) {
      console.error('[Network] Failed to join room:', err);
      this._connectionStatus = { connected: false, error: NetworkManager.describeError(err) };
      this.onStatusChange?.(this._connectionStatus);
      throw err;
    }
  }

  /** Create a new room with player name and color */
  async createRoom(options?: { playerName?: string; playerColor?: string }): Promise<string> {
    try {
      this.room = await this.client.create<GameRoomState>('game', options, GameRoomState);
      this.setupRoomListeners();
      const roomId = this.room.roomId;
      console.log(`[Network] Created room ${roomId} as ${this.room.sessionId}`);
      return roomId;
    } catch (err: any) {
      console.error('[Network] Failed to create room:', err);
      this._connectionStatus = { connected: false, error: NetworkManager.describeError(err) };
      this.onStatusChange?.(this._connectionStatus);
      throw err;
    }
  }

  /** Join an existing room by its room ID */
  async joinRoomById(roomId: string, options?: { playerName?: string; playerColor?: string }): Promise<void> {
    try {
      this.room = await this.client.joinById<GameRoomState>(roomId, options, GameRoomState);
      this.setupRoomListeners();
      console.log(`[Network] Joined room ${roomId} as ${this.room.sessionId}`);
    } catch (err: any) {
      console.error('[Network] Failed to join room by ID:', err);
      this._connectionStatus = { connected: false, error: NetworkManager.describeError(err) };
      this.onStatusChange?.(this._connectionStatus);
      throw err;
    }
  }

  /** Send a PlayerInput packet to the server */
  sendInput(input: PlayerInput): void {
    if (!this.room) return;
    this.room.send('input', input);
  }

  /** Send a ready signal */
  sendReady(): void {
    if (!this.room) return;
    this.room.send('ready', {});
  }

  /** Leave the current room */
  async leave(): Promise<void> {
    if (this.room) {
      await this.room.leave();
      this.room = null;
    }
    this._connectionStatus = { connected: false };
    this.onStatusChange?.(this._connectionStatus);
  }

  /** Clean up */
  dispose(): void {
    if (this.room) {
      this.room.removeAllListeners();
      this.room.leave();
      this.room = null;
    }
    this._connectionStatus = { connected: false };
  }
}
