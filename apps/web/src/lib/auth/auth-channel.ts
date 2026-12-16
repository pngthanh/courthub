/**
 * Tells the other CourtHub tabs of this browser that the user signed in or out, so a sign-out in
 * one tab signs out every tab at once instead of when their access tokens expire. Only the event
 * is sent, never a token. Browsers without BroadcastChannel simply skip this.
 */

const CHANNEL_NAME = 'courthub:auth';

export type AuthEvent = 'signed-in' | 'signed-out';

function isAuthEvent(value: unknown): value is AuthEvent {
  return value === 'signed-in' || value === 'signed-out';
}

function openChannel(): BroadcastChannel | undefined {
  return typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel(CHANNEL_NAME);
}

export function announceAuthEvent(event: AuthEvent): void {
  const channel = openChannel();
  channel?.postMessage(event);
  channel?.close();
}

/** Calls `listener` for events sent by other tabs. Returns the unsubscribe function. */
export function listenToAuthEvents(listener: (event: AuthEvent) => void): () => void {
  const channel = openChannel();
  if (channel === undefined) {
    return () => undefined;
  }
  channel.onmessage = (message: MessageEvent<unknown>) => {
    if (isAuthEvent(message.data)) {
      listener(message.data);
    }
  };
  return () => {
    channel.close();
  };
}
