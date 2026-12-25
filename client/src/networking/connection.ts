import type { TurnServerConfig } from 'trystero';

/**
 * trystero 0.27.0 can lose a player for good: a data channel may open before
 * the other side's answer is known, and the library then drops that peer and
 * never retries. This connection holds "open" back until both sides are known.
 */
export function patientConnection(): typeof RTCPeerConnection | undefined {
  const Base = globalThis.RTCPeerConnection;
  if (!Base) return undefined;
  return class extends Base {
    constructor(config?: RTCConfiguration) {
      super(config);
      this.addEventListener('datachannel', ({ channel }) => { holdOpen(this, channel); });
    }
    createDataChannel(label: string, options?: RTCDataChannelInit): RTCDataChannel {
      return holdOpen(this, super.createDataChannel(label, options));
    }
  } as typeof RTCPeerConnection;
}

function holdOpen(connection: RTCPeerConnection, channel: RTCDataChannel): RTCDataChannel {
  let handler: ((event: Event) => unknown) | null = null;
  channel.addEventListener('open', (event) => {
    let waited = 0;
    const tell = (): void => {
      const agreed = connection.localDescription && connection.remoteDescription;
      if (!agreed && waited < 3000 && channel.readyState === 'open') {
        waited += 5;
        setTimeout(tell, 5);
      } else {
        handler?.call(channel, event);
      }
    };
    tell();
  });
  Object.defineProperty(channel, 'onopen', {
    configurable: true,
    get: () => handler,
    set: (next) => { handler = next; },
  });
  return channel;
}

/** A second channel that never waits for lost messages, for constantly replaced data */
export function openQuickChannel(connection: RTCPeerConnection, onMessage: (data: unknown) => void): RTCDataChannel | null {
  try {
    const channel = connection.createDataChannel('quick', {
      negotiated: true, id: 100, ordered: false, maxRetransmits: 0,
    });
    channel.addEventListener('message', ({ data }) => {
      try {
        onMessage(JSON.parse(data));
      } catch {
        // Not ours; ignore
      }
    });
    return channel;
  } catch {
    return null; // the reliable way still works
  }
}

/** The TURN relay from our own site; none (e.g. on localhost) never blocks joining */
export async function fetchRelay(): Promise<TurnServerConfig[]> {
  try {
    const response = await fetch('/api/relay', { signal: AbortSignal.timeout(4000) });
    const { servers } = await response.json();
    return Array.isArray(servers) ? servers : [];
  } catch {
    return [];
  }
}

/**
 * Calls `beat` about 30 times a second, also while the window is hidden:
 * browsers stop animation frames there, but not a worker's timer.
 */
export function startHeartbeat(beat: () => void): () => void {
  try {
    const url = URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 33)'], { type: 'text/javascript' }));
    const worker = new Worker(url);
    worker.onmessage = beat;
    return () => {
      worker.terminate();
      URL.revokeObjectURL(url);
    };
  } catch {
    const timer = setInterval(beat, 33);
    return () => clearInterval(timer);
  }
}
