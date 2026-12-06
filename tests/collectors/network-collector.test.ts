import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EventBus } from '../../src/core/event-bus';
import { NetworkCollector } from '../../src/collectors/network-collector';

describe('NetworkCollector', () => {
  let eventBus: EventBus;
  let collector: NetworkCollector;
  let originalFetch: typeof window.fetch;

  beforeEach(() => {
    originalFetch = window.fetch;
    eventBus = new EventBus();
  });

  afterEach(() => {
    collector.teardown();
    window.fetch = originalFetch;
  });

  it('captures failed fetch requests (4xx)', async () => {
    const captured: unknown[] = [];
    eventBus.on('network:captured', (payload) => captured.push(payload));

    // Set up a mock fetch BEFORE the collector patches it
    window.fetch = vi.fn().mockResolvedValue(
      new Response('Not found', { status: 404, statusText: 'Not Found' })
    );

    collector = new NetworkCollector(eventBus);
    collector.setup();

    await window.fetch('http://localhost/api/missing');

    expect(captured).toHaveLength(1);
    expect(captured[0]).toMatchObject({
      kind: 'network',
      method: 'GET',
      url: 'http://localhost/api/missing',
      status: 404,
    });
  });

  it('does not capture successful fetch requests', async () => {
    const captured: unknown[] = [];
    eventBus.on('network:captured', (payload) => captured.push(payload));

    window.fetch = vi.fn().mockResolvedValue(
      new Response('OK', { status: 200, statusText: 'OK' })
    );

    collector = new NetworkCollector(eventBus);
    collector.setup();

    await window.fetch('http://localhost/api/ok');

    expect(captured).toHaveLength(0);
  });

  it('emits breadcrumbs for all fetch requests', async () => {
    const breadcrumbs: unknown[] = [];
    eventBus.on('breadcrumb:added', (bc) => breadcrumbs.push(bc));

    window.fetch = vi.fn().mockResolvedValue(
      new Response('OK', { status: 200, statusText: 'OK' })
    );

    collector = new NetworkCollector(eventBus);
    collector.setup();

    await window.fetch('http://localhost/api/ok');

    expect(breadcrumbs).toHaveLength(1);
    expect(breadcrumbs[0]).toMatchObject({
      category: 'network',
    });
  });

  it('captures fetch network errors', async () => {
    const captured: unknown[] = [];
    eventBus.on('network:captured', (payload) => captured.push(payload));

    window.fetch = vi.fn().mockRejectedValue(new Error('Network Error'));

    collector = new NetworkCollector(eventBus);
    collector.setup();

    await expect(window.fetch('http://localhost/api/fail')).rejects.toThrow('Network Error');

    expect(captured).toHaveLength(1);
    expect(captured[0]).toMatchObject({
      status: 0,
      statusText: 'Network Error',
    });
  });

  it('restores original fetch on teardown', () => {
    const mockFetch = vi.fn();
    window.fetch = mockFetch;

    collector = new NetworkCollector(eventBus);
    collector.setup();
    collector.teardown();

    expect(window.fetch).toBe(mockFetch);
  });

  describe('method and URL from a Request input', () => {
    const run = async (input: RequestInfo | URL, init?: RequestInit) => {
      const captured: any[] = [];
      const breadcrumbs: any[] = [];
      eventBus.on('network:captured', (payload) => captured.push(payload));
      eventBus.on('breadcrumb:added', (bc) => breadcrumbs.push(bc));
      window.fetch = vi.fn().mockResolvedValue(new Response('', { status: 500 }));
      collector = new NetworkCollector(eventBus);
      collector.setup();
      await window.fetch(input, init);
      return { payload: captured[0], breadcrumb: breadcrumbs[0] };
    };

    it('reads the method from a Request object', async () => {
      const { payload, breadcrumb } = await run(
        new Request('http://localhost/api/orders', { method: 'POST' })
      );
      expect(payload).toMatchObject({ method: 'POST', url: 'http://localhost/api/orders' });
      expect(breadcrumb.message).toBe('POST http://localhost/api/orders -> 500');
    });

    it('lets init.method override the Request method, as fetch does', async () => {
      const { payload } = await run(
        new Request('http://localhost/api/orders', { method: 'POST' }),
        { method: 'put' }
      );
      expect(payload).toMatchObject({ method: 'PUT', url: 'http://localhost/api/orders' });
    });

    it('keeps the Request method when init has no method', async () => {
      const { payload } = await run(new Request('http://localhost/api/x', { method: 'DELETE' }), {
        headers: { 'x-a': '1' },
      });
      expect(payload.method).toBe('DELETE');
    });

    it('handles URL objects', async () => {
      const { payload } = await run(new URL('http://localhost/api/u'));
      expect(payload).toMatchObject({ method: 'GET', url: 'http://localhost/api/u' });
    });

    it('passes the original arguments through untouched', async () => {
      const mock = vi.fn().mockResolvedValue(new Response('', { status: 200 }));
      window.fetch = mock;
      collector = new NetworkCollector(eventBus);
      collector.setup();
      const request = new Request('http://localhost/api/orders', { method: 'POST' });
      await window.fetch(request);
      expect(mock).toHaveBeenCalledWith(request, undefined);
    });
  });
});
