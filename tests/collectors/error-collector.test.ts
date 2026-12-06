import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EventBus } from '../../src/core/event-bus';
import { ErrorCollector } from '../../src/collectors/error-collector';

describe('ErrorCollector', () => {
  let eventBus: EventBus;
  let collector: ErrorCollector;

  beforeEach(() => {
    eventBus = new EventBus();
    collector = new ErrorCollector(eventBus);
    collector.setup();
  });

  afterEach(() => {
    collector.teardown();
  });

  it('captures errors via window.onerror', () => {
    const captured: unknown[] = [];
    eventBus.on('error:captured', (payload) => captured.push(payload));

    const error = new Error('Test error');
    window.onerror?.('Test error', 'test.js', 1, 5, error);

    expect(captured).toHaveLength(1);
    expect(captured[0]).toMatchObject({
      kind: 'error',
      message: 'Test error',
      filename: 'test.js',
      lineno: 1,
      colno: 5,
    });
  });

  it('captures unhandled promise rejections', () => {
    const captured: unknown[] = [];
    eventBus.on('error:captured', (payload) => captured.push(payload));

    const error = new Error('Rejected!');
    window.dispatchEvent(
      new PromiseRejectionEvent('unhandledrejection', {
        reason: error,
        promise: Promise.resolve(),
      })
    );

    expect(captured).toHaveLength(1);
    expect(captured[0]).toMatchObject({
      kind: 'error',
      message: 'Rejected!',
      name: 'Error',
    });
  });

  it('captures string rejection reasons', () => {
    const captured: unknown[] = [];
    eventBus.on('error:captured', (payload) => captured.push(payload));

    window.dispatchEvent(
      new PromiseRejectionEvent('unhandledrejection', {
        reason: 'string reason',
        promise: Promise.resolve(),
      })
    );

    expect(captured).toHaveLength(1);
    expect(captured[0]).toMatchObject({
      message: 'string reason',
      name: 'UnhandledRejection',
    });
  });

  it('preserves and calls original window.onerror', () => {
    collector.teardown();

    const original = vi.fn();
    window.onerror = original;

    const collector2 = new ErrorCollector(eventBus);
    collector2.setup();

    window.onerror?.('msg', 'file.js', 1, 1, new Error('msg'));

    expect(original).toHaveBeenCalled();
    collector2.teardown();
  });

  it('restores original window.onerror on teardown', () => {
    collector.teardown();

    const original = vi.fn();
    window.onerror = original;

    const collector2 = new ErrorCollector(eventBus);
    collector2.setup();
    collector2.teardown();

    expect(window.onerror).toBe(original);
  });

  it('stores the bare message when the browser prefixes it (Chrome/Firefox "Uncaught …")', () => {
    const captured: any[] = [];
    eventBus.on('error:captured', (payload) => captured.push(payload));

    const error = new TypeError("Cannot read properties of null (reading 'x')");
    window.onerror?.(`Uncaught ${error.name}: ${error.message}`, 'app.js', 3, 7, error);

    expect(captured[0]).toMatchObject({
      name: 'TypeError',
      message: "Cannot read properties of null (reading 'x')",
    });
  });

  it('stores the bare message when the browser prefixes the type (Safari "TypeError: …")', () => {
    const captured: any[] = [];
    eventBus.on('error:captured', (payload) => captured.push(payload));

    const error = new Error('something broke');
    window.onerror?.('Error: something broke', 'app.js', 1, 1, error);

    expect(captured[0]).toMatchObject({ name: 'Error', message: 'something broke' });
  });

  it('splits name and message when no Error object is passed', () => {
    const captured: any[] = [];
    eventBus.on('error:captured', (payload) => captured.push(payload));

    window.onerror?.('Uncaught RangeError: Invalid array length', 'app.js', 1, 1, undefined);
    window.onerror?.('Script error.', '', 0, 0, undefined);
    window.onerror?.('Uncaught boom', 'app.js', 1, 1, 'boom' as unknown as Error);

    expect(captured[0]).toMatchObject({ name: 'RangeError', message: 'Invalid array length' });
    expect(captured[1]).toMatchObject({ message: 'Script error.' });
    expect(captured[1].name).toBeUndefined();
    expect(captured[2]).toMatchObject({ message: 'boom' });
  });
});
