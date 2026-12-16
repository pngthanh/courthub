import { announceAuthEvent, listenToAuthEvents } from './auth-channel';

/** In-memory BroadcastChannel: delivers to every other channel with the same name. */
class FakeChannel {
  static open: FakeChannel[] = [];
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;

  constructor(readonly name: string) {
    FakeChannel.open.push(this);
  }

  postMessage(data: unknown): void {
    for (const channel of FakeChannel.open) {
      if (channel !== this && channel.name === this.name) {
        channel.onmessage?.({ data } as MessageEvent<unknown>);
      }
    }
  }

  close(): void {
    FakeChannel.open = FakeChannel.open.filter((channel) => channel !== this);
  }
}

describe('auth channel between tabs', () => {
  afterEach(() => {
    FakeChannel.open = [];
    Reflect.deleteProperty(globalThis, 'BroadcastChannel');
  });

  it('does nothing in browsers without BroadcastChannel', () => {
    const listener = jest.fn();
    const stop = listenToAuthEvents(listener);
    announceAuthEvent('signed-out');
    stop();
    expect(listener).not.toHaveBeenCalled();
  });

  it('delivers sign-in and sign-out events to the other tabs, and nothing else', () => {
    Object.assign(globalThis, { BroadcastChannel: FakeChannel });
    const listener = jest.fn();
    const stop = listenToAuthEvents(listener);

    announceAuthEvent('signed-out');
    announceAuthEvent('signed-in');
    new FakeChannel('courthub:auth').postMessage({ accessToken: 'never sent' });
    expect(listener.mock.calls).toEqual([['signed-out'], ['signed-in']]);

    stop();
    announceAuthEvent('signed-out');
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
