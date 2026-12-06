import type { Collector, NetworkPayload } from '../types';
import type { EventBus } from '../core/event-bus';
import { restoreIfOwned, type PatchState } from '../utils/patch';

type Fetch = typeof window.fetch;
type XhrOpen = typeof XMLHttpRequest.prototype.open;
type XhrSend = typeof XMLHttpRequest.prototype.send;

/** Method and URL the way fetch resolves them: init.method wins over a Request's method. */
export function describeFetch(
  input: RequestInfo | URL,
  init?: RequestInit
): { method: string; url: string } {
  if (typeof input === 'string') {
    return { method: (init?.method || 'GET').toUpperCase(), url: input };
  }
  if (input instanceof URL) {
    return { method: (init?.method || 'GET').toUpperCase(), url: input.href };
  }
  // Request (possibly from another realm, so no instanceof check)
  const request = input as Partial<Request>;
  return {
    method: (init?.method || request.method || 'GET').toUpperCase(),
    url: typeof request.url === 'string' ? request.url : String(input),
  };
}

export class NetworkCollector implements Collector {
  readonly name = 'network';
  // One state object per setup(): wrappers left behind under someone else's patch stay
  // inactive even if this collector is set up again.
  private state: PatchState | null = null;
  private restorers: (() => void)[] = [];

  constructor(private eventBus: EventBus) {}

  setup(): void {
    if (this.state) return;
    this.state = { active: true };
    this.patchFetch(this.state);
    this.patchXHR(this.state);
  }

  private patchFetch(state: PatchState): void {
    if (typeof window.fetch !== 'function') return;
    const eventBus = this.eventBus;
    const originalFetch: Fetch = window.fetch;

    const wrapper: Fetch = function (
      input: RequestInfo | URL,
      init?: RequestInit
    ): Promise<Response> {
      // Torn down but still chained under another patch: pass straight through.
      if (!state.active) return originalFetch.call(window, input, init);

      const { method, url } = describeFetch(input, init);
      const startTime = performance.now();

      return originalFetch.call(window, input, init).then(
        (response) => {
          const duration = Math.round(performance.now() - startTime);

          if (response.status >= 400) {
            const payload: NetworkPayload = {
              kind: 'network',
              method,
              url,
              status: response.status,
              statusText: response.statusText,
              duration,
            };
            eventBus.emit('network:captured', payload);
          }

          eventBus.emit('breadcrumb:added', {
            category: 'network',
            message: `${method} ${url} -> ${response.status}`,
          });

          return response;
        },
        (error) => {
          const duration = Math.round(performance.now() - startTime);
          const payload: NetworkPayload = {
            kind: 'network',
            method,
            url,
            status: 0,
            statusText: error?.message || 'Network Error',
            duration,
          };
          eventBus.emit('network:captured', payload);
          throw error;
        }
      );
    };

    window.fetch = wrapper;
    this.restorers.push(() => restoreIfOwned(window, 'fetch', wrapper, originalFetch));
  }

  private patchXHR(state: PatchState): void {
    if (typeof XMLHttpRequest === 'undefined') return;
    const eventBus = this.eventBus;
    const proto = XMLHttpRequest.prototype;
    const origOpen: XhrOpen = proto.open;
    const origSend: XhrSend = proto.send;

    const openWrapper = function (
      this: XMLHttpRequest,
      method: string,
      url: string | URL,
      ...rest: any[]
    ) {
      if (state.active) {
        (this as any).__ghostbug_method = String(method).toUpperCase();
        (this as any).__ghostbug_url = String(url);
      }
      return (origOpen as any).apply(this, [method, url, ...rest]);
    } as XhrOpen;

    const sendWrapper: XhrSend = function (
      this: XMLHttpRequest,
      body?: Document | XMLHttpRequestBodyInit | null
    ) {
      if (!state.active) return origSend.call(this, body);

      const startTime = performance.now();
      // eslint-disable-next-line @typescript-eslint/no-this-alias
      const xhr = this;

      xhr.addEventListener('loadend', function () {
        if (!state.active) return;
        const duration = Math.round(performance.now() - startTime);
        const method = (xhr as any).__ghostbug_method || 'UNKNOWN';
        const url = (xhr as any).__ghostbug_url || '';

        if (xhr.status >= 400 || xhr.status === 0) {
          const payload: NetworkPayload = {
            kind: 'network',
            method,
            url,
            status: xhr.status,
            statusText: xhr.statusText,
            duration,
          };
          eventBus.emit('network:captured', payload);
        }

        eventBus.emit('breadcrumb:added', {
          category: 'network',
          message: `${method} ${url} -> ${xhr.status}`,
        });
      });

      return origSend.call(this, body);
    };

    proto.open = openWrapper;
    proto.send = sendWrapper;
    this.restorers.push(
      () => restoreIfOwned(proto, 'open', openWrapper, origOpen),
      () => restoreIfOwned(proto, 'send', sendWrapper, origSend)
    );
  }

  teardown(): void {
    if (!this.state) return;
    this.state.active = false;
    this.state = null;
    this.restorers.forEach((restore) => restore());
    this.restorers = [];
  }
}
