import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as ghostbug from '../../src/index';

type Api = typeof ghostbug;

const OPTS = { collectors: { performance: false, memory: false } } as const;

/** Load an independent copy of the SDK, like a second bundle on the same page. */
async function loadSecondCopy(): Promise<Api> {
  vi.resetModules();
  return (await import('../../src/index')) as Api;
}

describe('destroy()', () => {
  let originals: {
    error: typeof console.error;
    warn: typeof console.warn;
    onerror: typeof window.onerror;
    fetch: typeof window.fetch;
    open: typeof XMLHttpRequest.prototype.open;
    send: typeof XMLHttpRequest.prototype.send;
  };
  let errorSpy: ReturnType<typeof vi.fn>;
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    originals = {
      error: console.error,
      warn: console.warn,
      onerror: window.onerror,
      fetch: window.fetch,
      open: XMLHttpRequest.prototype.open,
      send: XMLHttpRequest.prototype.send,
    };
    errorSpy = vi.fn();
    fetchSpy = vi.fn().mockResolvedValue(new Response('', { status: 500 }));
    console.error = errorSpy;
    window.onerror = null;
    window.fetch = fetchSpy;
  });

  afterEach(() => {
    ghostbug.destroy();
    console.error = originals.error;
    console.warn = originals.warn;
    window.onerror = originals.onerror;
    window.fetch = originals.fetch;
    XMLHttpRequest.prototype.open = originals.open;
    XMLHttpRequest.prototype.send = originals.send;
  });

  it('restores every patched global to exactly what it was', () => {
    const before = {
      error: console.error,
      warn: console.warn,
      onerror: window.onerror,
      fetch: window.fetch,
      open: XMLHttpRequest.prototype.open,
      send: XMLHttpRequest.prototype.send,
    };

    ghostbug.init(OPTS);
    expect(console.error).not.toBe(before.error);
    expect(window.fetch).not.toBe(before.fetch);
    ghostbug.destroy();

    expect(console.error).toBe(before.error);
    expect(console.warn).toBe(before.warn);
    expect(window.onerror).toBe(before.onerror);
    expect(window.fetch).toBe(before.fetch);
    expect(XMLHttpRequest.prototype.open).toBe(before.open);
    expect(XMLHttpRequest.prototype.send).toBe(before.send);
  });

  it('is idempotent, and safe before init()', () => {
    const userOnError = vi.fn();
    window.onerror = userOnError;

    expect(() => ghostbug.destroy()).not.toThrow();
    ghostbug.init(OPTS);
    ghostbug.destroy();
    ghostbug.destroy();

    expect(window.onerror).toBe(userOnError);
    expect(console.error).toBe(errorSpy);
    expect(window.fetch).toBe(fetchSpy);
  });

  it('leaves handlers installed by other code after init() in place', async () => {
    ghostbug.init(OPTS);

    // Another library wraps the globals after ghostbug
    const ghostbugConsole = console.error;
    const thirdPartyConsole = vi.fn((...args: unknown[]) => ghostbugConsole(...args));
    console.error = thirdPartyConsole;

    const appOnError = vi.fn();
    window.onerror = appOnError;

    const ghostbugFetch = window.fetch;
    const thirdPartyFetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) =>
      ghostbugFetch(input, init)
    );
    window.fetch = thirdPartyFetch;

    ghostbug.destroy();

    expect(console.error).toBe(thirdPartyConsole);
    expect(window.onerror).toBe(appOnError);
    expect(window.fetch).toBe(thirdPartyFetch);

    // The chain still reaches the real implementations, without ghostbug capturing
    console.error('still printed');
    expect(errorSpy).toHaveBeenCalledWith('still printed');
    await window.fetch('http://localhost/x');
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // A later init() captures again through the chain
    ghostbug.init(OPTS);
    console.error('captured again');
    expect(ghostbug.getReports()).toHaveLength(1);
  });

  it('keeps DOM listeners it did not add', () => {
    const clicks = vi.fn();
    const inputs = vi.fn();
    document.addEventListener('click', clicks, true);
    document.addEventListener('input', inputs, true);

    ghostbug.init(OPTS);
    ghostbug.destroy();

    document.body.click();
    document.body.dispatchEvent(new Event('input', { bubbles: true }));
    expect(clicks).toHaveBeenCalledTimes(1);
    expect(inputs).toHaveBeenCalledTimes(1);

    document.removeEventListener('click', clicks, true);
    document.removeEventListener('input', inputs, true);
  });

  it('does not keep recording interactions after destroy()', () => {
    ghostbug.init(OPTS);
    ghostbug.destroy();

    const field = document.createElement('input');
    field.id = 'after-destroy';
    document.body.appendChild(field);
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.remove();

    ghostbug.init(OPTS);
    console.error('boom');
    const crumbs = ghostbug.getReports()[0].breadcrumbs;
    expect(crumbs.some((c) => c.message.includes('after-destroy'))).toBe(false);
  });

  for (const order of ['first-then-second', 'second-then-first'] as const) {
    it(`a second SDK copy survives the other's destroy() (${order})`, async () => {
      const first = ghostbug;
      first.init(OPTS);
      const second = await loadSecondCopy();
      second.init(OPTS);

      const [gone, survivor] = order === 'first-then-second' ? [first, second] : [second, first];
      gone.destroy();

      console.error('console after one destroy');
      window.onerror?.(
        'onerror after one destroy',
        'a.js',
        1,
        1,
        new Error('onerror after one destroy')
      );
      await window.fetch('http://localhost/api/after');

      const xhr = new XMLHttpRequest();
      xhr.open('POST', 'http://localhost/api/xhr');
      expect(() => xhr.abort()).not.toThrow();

      const kinds = survivor
        .getReports()
        .map((r) => r.payload.kind)
        .sort();
      expect(kinds).toEqual(['console', 'error', 'network']);
      expect(() => gone.getReports()).toThrow('[ghostbug] Not initialized');
      expect(errorSpy).toHaveBeenCalledWith('console after one destroy');

      survivor.destroy();
      // Both gone: the originals are reachable and nothing is captured any more
      console.error('after both');
      expect(errorSpy).toHaveBeenLastCalledWith('after both');
      await window.fetch('http://localhost/api/end');
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      if (order === 'second-then-first') {
        // Unwound in reverse order of install: exact originals are back
        expect(console.error).toBe(errorSpy);
        expect(window.fetch).toBe(fetchSpy);
        expect(window.onerror).toBe(null);
        expect(XMLHttpRequest.prototype.open).toBe(originals.open);
      }
    });
  }
});
