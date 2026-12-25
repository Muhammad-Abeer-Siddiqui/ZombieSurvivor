import type { MessageAction, Room } from 'trystero';
import {
  GameRoomState, GameSimulation, PlayerInput, PurchaseResult,
  encodeSnapshot, applySnapshot,
} from '@zombie-survivor/shared';
import { NET } from './config';
import { fetchRelay, openQuickChannel, patientConnection, startHeartbeat } from './connection';

export type ShopResult = PurchaseResult;

/** Callback fired when the connection/room state changes */
export interface ConnectionStatus {
  connected: boolean;
  roomId?: string;
  error?: string;
}

export interface PlayerOptions {
  playerName?: string;
  playerColor?: string;
}

const STEP = 1 / 30;
/** No 0/O or 1/I, which are easy to mix up when read aloud */
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** `t` counts snapshots, `n` counts changes of host: newer always wins */
type SnapMessage = { t: number; n: number; s: unknown };
type Command = { k: 'start' } | { k: 'buy'; item: string } | { k: 'alive' } | { k: 'bye' };

/**
 * Connects up to four players directly to each other. There is no game server:
 * one player's browser is the host and runs the GameSimulation, the others send
 * it their input and receive snapshots. If the host leaves, the player who
 * joined next takes over from the last snapshot.
 */
export class NetworkManager {
  onStatusChange: ((status: ConnectionStatus) => void) | null = null;
  onStateChange: ((state: GameRoomState) => void) | null = null;
  onShopResult: ((result: ShopResult) => void) | null = null;

  private status: ConnectionStatus = { connected: false };
  private room: Room | null = null;
  private selfId = '';
  private me: PlayerOptions = {};
  /** Goes up on every open/leave, so late async work can tell it is outdated */
  private visit = 0;

  private hello!: MessageAction<any>;
  private sorry!: MessageAction<any>;
  private snap!: MessageAction<any>;
  private input!: MessageAction<any>;
  private command!: MessageAction<any>;
  private bought!: MessageAction<any>;

  /** Connected browsers: when we last heard from them, and their quick channel */
  private peers = new Map<string, { heard: number; quick: RTCDataChannel | null }>();

  private state = new GameRoomState();
  /** Set only while this browser is the host */
  private sim: GameSimulation | null = null;
  private hostId = '';
  private term = 0;
  private tick = 0;
  private hostHeard = 0;
  /** Hosts that went silent, so they aren't picked again */
  private gone = new Set<string>();

  private stopHeartbeat: (() => void) | null = null;
  private lastBeat = 0;
  private owedTime = 0;
  private beats = 0;
  private joining: { resolve: () => void; reject: (e: Error) => void; since: number; blocked: boolean } | null = null;

  get sessionId(): string { return this.selfId; }
  get connectionStatus(): ConnectionStatus { return this.status; }
  get isHost(): boolean { return this.sim !== null; }

  static describeError(err: unknown): string {
    return err instanceof Error && err.message ? err.message : 'could not connect';
  }

  /** "abcd2345" and "ABCD-2345" are the same room */
  static cleanCode(code: string): string {
    const letters = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
    return letters.length === 8 ? `${letters.slice(0, 4)}-${letters.slice(4)}` : letters;
  }

  // ==================== Create / join / leave ====================

  async createRoom(options: PlayerOptions): Promise<string> {
    const random = crypto.getRandomValues(new Uint8Array(8));
    const code = NetworkManager.cleanCode(Array.from(random, n => CODE_LETTERS[n % CODE_LETTERS.length]).join(''));
    await this.open(code, options);
    this.becomeHost(new GameSimulation());
    this.sim!.addPlayer(this.selfId, options.playerName, options.playerColor);
    this.setStatus({ connected: true, roomId: code });
    return code;
  }

  async joinRoomById(roomId: string, options: PlayerOptions): Promise<void> {
    const code = NetworkManager.cleanCode(roomId);
    await this.open(code, options);
    await new Promise<void>((resolve, reject) => {
      this.joining = { resolve, reject, since: performance.now(), blocked: false };
    });
    this.setStatus({ connected: true, roomId: code });
  }

  private async open(code: string, options: PlayerOptions): Promise<void> {
    this.dispose();
    const visit = ++this.visit;
    const cancelled = (): void => {
      if (visit !== this.visit) throw new Error('cancelled');
    };

    const [{ joinRoom }, turnConfig] = await Promise.all([import('trystero'), fetchRelay()]);
    cancelled();
    const room = joinRoom({
      appId: NET.appId,
      password: code,
      identity: 'none',
      relayConfig: { urls: NET.meetingPoints },
      ...(turnConfig.length > 0 ? { turnConfig } : {}),
      rtcPolyfill: patientConnection(),
    }, code);
    this.room = room;
    this.me = options;

    // Register everything before the first await, so no message can be missed
    this.hello = room.makeAction<any>('hello');
    this.sorry = room.makeAction<any>('sorry');
    this.snap = room.makeAction<any>('snap');
    this.input = room.makeAction<any>('input');
    this.command = room.makeAction<any>('command');
    this.bought = room.makeAction<any>('bought');

    this.hello.onMessage((data, { peerId }) => this.onHello(peerId, data));
    this.sorry.onMessage((reason, { peerId }) => this.onSorry(peerId, reason));
    this.snap.onMessage((data, { peerId }) => this.onSnapshot(peerId, data));
    this.input.onMessage((data, { peerId }) => this.onInput(peerId, data));
    this.command.onMessage((data, { peerId }) => this.onCommand(peerId, data));
    this.bought.onMessage((data, { peerId }) => {
      if (peerId === this.hostId) this.onShopResult?.(data as ShopResult);
    });

    room.onPeerJoin(({ peerId }) => {
      const connection = room.getPeers()[peerId]?.connection;
      const quick = connection
        ? openQuickChannel(connection, (data: any) => {
          if (data?.k === 's') this.onSnapshot(peerId, data.d);
          else if (data?.k === 'i') this.onInput(peerId, data.d);
        })
        : null;
      this.peers.set(peerId, { heard: performance.now(), quick });
      this.gone.delete(peerId);
      if (!this.sim) this.sayHello(peerId);
    });
    room.onPeerLeave(({ peerId }) => this.onGone(peerId));
    room.onError((error) => {
      if (error.code === 'peer-connect-failed' && this.joining) this.joining.blocked = true;
    });

    const self = await room.getSelf();
    cancelled();
    this.selfId = self.peerId;
    this.lastBeat = performance.now();
    this.stopHeartbeat = startHeartbeat(() => this.beat());
    window.addEventListener('pagehide', this.onPageHide);
  }

  private onPageHide = (event: PageTransitionEvent): void => {
    if (!event.persisted) this.dispose();
  };

  /** Leave the room and forget everything about it */
  dispose(): void {
    this.visit++;
    this.stopHeartbeat?.();
    this.stopHeartbeat = null;
    window.removeEventListener('pagehide', this.onPageHide);
    const { room, joining } = this;
    if (room && this.selfId) {
      // Saying goodbye spares the others the wait for a timeout
      void this.command.send({ k: 'bye' }).catch(() => {}).finally(() => room.leave().catch(() => {}));
    } else {
      void room?.leave().catch(() => {});
    }
    this.room = null;
    this.joining = null;
    this.selfId = '';
    this.peers.clear();
    this.gone.clear();
    this.state = new GameRoomState();
    this.sim = null;
    this.hostId = '';
    this.term = 0;
    this.tick = 0;
    this.owedTime = 0;
    this.status = { connected: false };
    joining?.reject(new Error('cancelled'));
  }

  private setStatus(status: ConnectionStatus): void {
    this.status = status;
    this.onStatusChange?.(status);
  }

  // ==================== What the game asks for ====================

  sendInput(input: PlayerInput): void {
    if (this.sim) this.sim.setInput(this.selfId, input);
    else this.sendQuick(this.hostId, 'i', input);
  }

  startGame(): void {
    if (this.sim) this.sim.start();
    else this.sendCommand({ k: 'start' });
  }

  purchase(item: string): void {
    if (this.sim) this.onShopResult?.(this.sim.purchase(this.selfId, item));
    else this.sendCommand({ k: 'buy', item });
  }

  /** Between snapshots, keep bullets flying. The host's own state needs no help. */
  advance(dt: number): void {
    if (this.sim) return;
    for (const b of this.state.projectiles.values()) {
      b.x += b.velX * dt;
      b.y += b.velY * dt;
    }
  }

  // ==================== Heartbeat ====================

  private beat(): void {
    if (!this.room) return;
    const now = performance.now();
    const elapsed = now - this.lastBeat;
    this.lastBeat = now;
    this.beats++;

    // This computer was asleep or frozen: everybody looks silent, but it was us
    if (elapsed > 2000) {
      this.hostHeard = now;
      for (const peer of this.peers.values()) peer.heard = now;
    }

    if (this.sim) this.beatAsHost(now, elapsed);
    else this.beatAsGuest(now);
  }

  private beatAsHost(now: number, elapsed: number): void {
    const sim = this.sim!;
    this.owedTime = Math.min(0.25, this.owedTime + elapsed / 1000);
    while (this.owedTime >= STEP) {
      this.owedTime -= STEP;
      sim.step(STEP);
    }

    for (const id of Array.from(this.state.players.keys())) {
      if (id === this.selfId) continue;
      const peer = this.peers.get(id);
      if (!peer || now - peer.heard > NET.playerTimeout) sim.removePlayer(id);
    }

    // 15 a second while playing, 2 when nothing moves
    const every = this.state.status === 'playing' ? 2 : 15;
    if (this.beats % every === 0) this.broadcast();
    this.onStateChange?.(this.state);
  }

  private beatAsGuest(now: number): void {
    const second = this.beats % 30 === 0;
    if (!this.state.players.has(this.selfId)) {
      // Not in yet (or dropped while away): keep knocking
      if (second) for (const id of this.peers.keys()) this.sayHello(id);
      if (this.joining && now - this.joining.since > NET.joinTimeout) {
        this.failJoin(this.joining.blocked
          ? 'found your friend, but your networks refused to connect'
          : 'no open room with that code. Check the code and that your friend still has the game open');
      }
      return;
    }
    if (second) this.sendCommand({ k: 'alive' });
    if (now - this.hostHeard > NET.hostTimeout) this.replaceHost();
  }

  // ==================== Host side ====================

  private becomeHost(sim: GameSimulation): void {
    this.sim = sim;
    this.state = sim.state;
    this.hostId = this.selfId;
    this.owedTime = 0;
    // Guests only talk to the host, so until now the others had no reason to
    // talk to us: start counting their silence from here
    const now = performance.now();
    for (const peer of this.peers.values()) peer.heard = now;
  }

  private snapshotMessage(): SnapMessage {
    return { t: ++this.tick, n: this.term, s: encodeSnapshot(this.state) };
  }

  /** To everyone connected, not only players: that is how two hosts find out about each other */
  private broadcast(): void {
    const message = this.snapshotMessage();
    for (const id of this.peers.keys()) this.sendQuick(id, 's', message);
  }

  private onHello(peerId: string, data: any): void {
    this.touch(peerId);
    if (!this.sim) return;
    const refuse = (reason: string): void => {
      void this.sorry.send(reason, { target: peerId }).catch(() => {});
    };
    if (data?.v !== NET.version) return refuse('version');
    if (this.state.status === 'gameover') return refuse('over');
    if (!this.sim.addPlayer(peerId, data.name, data.color)) return refuse('full');
    void this.snap.send(this.snapshotMessage(), { target: peerId }).catch(() => {});
  }

  private onInput(peerId: string, data: unknown): void {
    this.touch(peerId);
    this.sim?.setInput(peerId, data);
  }

  private onCommand(peerId: string, data: any): void {
    this.touch(peerId);
    if (data?.k === 'bye') return this.onGone(peerId);
    if (!this.sim || !this.state.players.has(peerId)) return;
    if (data?.k === 'start') this.sim.start();
    if (data?.k === 'buy' && typeof data.item === 'string') {
      void this.bought.send(this.sim.purchase(peerId, data.item), { target: peerId }).catch(() => {});
    }
  }

  // ==================== Guest side ====================

  private sayHello(peerId: string): void {
    const { playerName, playerColor } = this.me;
    void this.hello.send(
      { v: NET.version, name: playerName ?? '', color: playerColor ?? '' }, { target: peerId },
    ).catch(() => {});
  }

  private onSorry(_peerId: string, reason: unknown): void {
    if (reason === 'version') this.failJoin('you and your friend have different versions. Both press Ctrl + F5');
    else if (reason === 'full') this.failJoin('that room is full (4 players)');
    else this.failJoin('that match is already over');
  }

  private failJoin(message: string): void {
    const { joining } = this;
    if (!joining) return;
    this.joining = null;
    this.dispose();
    joining.reject(new Error(message));
  }

  private onSnapshot(peerId: string, message: SnapMessage): void {
    this.touch(peerId);
    const { t, n } = message ?? {};
    if (!Number.isSafeInteger(t) || !Number.isSafeInteger(n)) return;

    if (n < this.term) {
      // A former host that was away and doesn't know it was replaced
      if (this.sim) void this.snap.send(this.snapshotMessage(), { target: peerId }).catch(() => {});
      return;
    }
    if (n === this.term) {
      // Two players can't both host. Whoever has the smaller ID keeps the match.
      if (this.sim && peerId > this.selfId) return;
      if (!this.sim && this.hostId && peerId !== this.hostId) return;
      if (peerId === this.hostId && t <= this.tick) return; // overtaken by a newer one
    }

    if (this.sim) {
      this.sim = null;
      this.state = new GameRoomState();
    }
    if (!applySnapshot(this.state, message.s)) return;
    this.hostId = peerId;
    this.term = n;
    this.tick = t;
    this.hostHeard = performance.now();
    this.gone.delete(peerId);

    if (this.joining && this.state.players.has(this.selfId)) {
      this.joining.resolve();
      this.joining = null;
    }
    this.onStateChange?.(this.state);
  }

  /** The host is gone: the player who joined earliest carries on */
  private replaceHost(): void {
    this.gone.add(this.hostId);
    const next = Array.from(this.state.players)
      .filter(([id]) => !this.gone.has(id) && (id === this.selfId || this.peers.has(id)))
      .sort(([, a], [, b]) => a.order - b.order)[0]?.[0] ?? this.selfId;

    this.hostHeard = performance.now(); // gives the next one time to start
    if (next !== this.selfId) {
      this.hostId = next;
      this.tick = 0;
      return;
    }
    const leavers = Array.from(this.gone);
    this.term++;
    this.tick = 0;
    this.becomeHost(GameSimulation.takeOver(this.state));
    for (const id of leavers) this.sim!.removePlayer(id);
    this.broadcast();
  }

  // ==================== Plumbing ====================

  private onGone(peerId: string): void {
    this.peers.delete(peerId);
    if (this.sim) this.sim.removePlayer(peerId);
    else if (peerId === this.hostId && this.state.players.has(this.selfId)) this.replaceHost();
  }

  private touch(peerId: string): void {
    const peer = this.peers.get(peerId);
    if (peer) peer.heard = performance.now();
  }

  private sendCommand(command: Command): void {
    if (!this.hostId) return;
    void this.command.send(command, { target: this.hostId }).catch(() => {});
  }

  /** Send on the quick channel, or the reliable way while that isn't open */
  private sendQuick(peerId: string, kind: 's' | 'i', data: unknown): void {
    const peer = this.peers.get(peerId);
    if (!peer) return;
    if (peer.quick?.readyState === 'open') {
      // A backlog means the line is full: skip this one, a newer follows
      if (peer.quick.bufferedAmount < 64000) {
        try {
          peer.quick.send(JSON.stringify({ k: kind, d: data }));
        } catch {
          // Closing right now; onPeerLeave follows
        }
      }
      return;
    }
    const action = kind === 's' ? this.snap : this.input;
    void action.send(data, { target: peerId }).catch(() => {});
  }
}
