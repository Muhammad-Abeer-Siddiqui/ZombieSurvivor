/** Settings for finding and connecting to other players. */
export const NET = {
  /** Keeps this game's rooms apart from every other game using the same relays */
  appId: 'zombie-survivor-2d-abeer',
  /** Raise whenever snapshots or messages change, so mixed versions are told to refresh */
  version: 1,
  /**
   * Public Nostr relays. Browsers only use them to find each other; the game
   * itself never passes through. One that both players reach is enough.
   */
  meetingPoints: [
    'wss://relay.primal.net',
    'wss://relay.nostr.net',
    'wss://relay.snort.social',
    'wss://nostr.data.haus',
    'wss://relay.mostro.network',
    'wss://nostr.azzamo.net',
    'wss://yabu.me',
  ],
  /** Give up joining after this long (ms) */
  joinTimeout: 30000,
  /** A host silent for this long (ms) has left */
  hostTimeout: 4000,
  /** A player silent for this long (ms) has left */
  playerTimeout: 8000,
};
