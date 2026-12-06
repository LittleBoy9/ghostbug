import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { InteractionCollector } from '../../src/collectors/interaction-collector';
import { EventBus } from '../../src/core/event-bus';

describe('InteractionCollector', () => {
  let eventBus: EventBus;
  let collector: InteractionCollector;

  beforeEach(() => {
    vi.useFakeTimers();
    eventBus = new EventBus();
    collector = new InteractionCollector(eventBus);
    collector.setup();
  });

  afterEach(() => {
    collector.teardown();
    vi.useRealTimers();
  });

  it('emits breadcrumb on popstate', () => {
    const events: unknown[] = [];
    eventBus.on('breadcrumb:added', (data) => events.push(data));

    window.dispatchEvent(new Event('popstate'));

    expect(events.length).toBe(1);
    expect(events[0]).toMatchObject({
      category: 'navigation',
      message: expect.stringContaining('Navigated to'),
    });
  });

  it('emits breadcrumb on hashchange', () => {
    const events: unknown[] = [];
    eventBus.on('breadcrumb:added', (data) => events.push(data));

    window.dispatchEvent(new HashChangeEvent('hashchange'));

    expect(events.length).toBe(1);
    expect(events[0]).toMatchObject({
      category: 'navigation',
      message: expect.stringContaining('Hash changed to'),
    });
  });

  it('emits breadcrumb on visibilitychange', () => {
    const events: unknown[] = [];
    eventBus.on('breadcrumb:added', (data) => events.push(data));

    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));

    expect(events[0]).toMatchObject({
      category: 'visibility',
      message: 'Tab hidden',
    });

    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));

    expect(events[1]).toMatchObject({
      category: 'visibility',
      message: 'Tab visible',
    });
  });

  it('emits breadcrumb on input without capturing value', () => {
    const events: unknown[] = [];
    eventBus.on('breadcrumb:added', (data) => events.push(data));

    const input = document.createElement('input');
    input.type = 'text';
    input.id = 'email';
    document.body.appendChild(input);

    input.dispatchEvent(new Event('input', { bubbles: true }));

    expect(events.length).toBe(1);
    expect(events[0]).toMatchObject({
      category: 'interaction',
      message: 'Input on input#email[type="text"]',
    });
    // Ensure value is never captured
    expect(JSON.stringify(events[0])).not.toContain('value');

    document.body.removeChild(input);
  });

  it('emits breadcrumb on change', () => {
    const events: unknown[] = [];
    eventBus.on('breadcrumb:added', (data) => events.push(data));

    const select = document.createElement('select');
    select.id = 'role';
    document.body.appendChild(select);

    select.dispatchEvent(new Event('change', { bubbles: true }));

    expect(events.length).toBe(1);
    expect(events[0]).toMatchObject({
      category: 'interaction',
      message: 'Change on select#role',
    });

    document.body.removeChild(select);
  });

  it('emits debounced breadcrumb for scroll', () => {
    const events: unknown[] = [];
    eventBus.on('breadcrumb:added', (data) => events.push(data));

    window.dispatchEvent(new Event('scroll'));
    window.dispatchEvent(new Event('scroll'));
    window.dispatchEvent(new Event('scroll'));

    expect(events.length).toBe(0);

    vi.advanceTimersByTime(300);

    expect(events.length).toBe(1);
    expect(events[0]).toMatchObject({
      category: 'interaction',
      message: 'Scrolled',
    });
  });

  it('emits debounced breadcrumb for resize', () => {
    const events: unknown[] = [];
    eventBus.on('breadcrumb:added', (data) => events.push(data));

    window.dispatchEvent(new Event('resize'));

    expect(events.length).toBe(0);

    vi.advanceTimersByTime(300);

    expect(events.length).toBe(1);
    expect(events[0]).toMatchObject({
      category: 'interaction',
      message: 'Window resized',
    });
  });

  it('removes all event listeners on teardown', () => {
    const events: unknown[] = [];
    eventBus.on('breadcrumb:added', (data) => events.push(data));

    collector.teardown();

    window.dispatchEvent(new Event('popstate'));
    document.dispatchEvent(new Event('visibilitychange'));

    expect(events.length).toBe(0);
  });

  it('removes capture-phase listeners (input, change, scroll) on teardown', () => {
    const events: unknown[] = [];
    eventBus.on('breadcrumb:added', (data) => events.push(data));

    collector.teardown();

    const input = document.createElement('input');
    document.body.appendChild(input);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    window.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(300);

    expect(events).toHaveLength(0);
    document.body.removeChild(input);
  });

  it('teardown is idempotent and leaves listeners it did not add alone', () => {
    const own = vi.fn();
    document.addEventListener('input', own, true);

    collector.teardown();
    collector.teardown();

    document.body.dispatchEvent(new Event('input', { bubbles: true }));
    expect(own).toHaveBeenCalledTimes(1);
    document.removeEventListener('input', own, true);
  });

  it('tags input breadcrumbs with a per-element coalesce key', () => {
    const events: any[] = [];
    eventBus.on('breadcrumb:added', (data) => events.push(data));

    const a = document.createElement('input');
    const b = document.createElement('input');
    document.body.append(a, b);

    a.dispatchEvent(new Event('input', { bubbles: true }));
    a.dispatchEvent(new Event('input', { bubbles: true }));
    b.dispatchEvent(new Event('input', { bubbles: true }));

    expect(events[0].coalesceKey).toBeTruthy();
    expect(events[1].coalesceKey).toBe(events[0].coalesceKey);
    // Same selector text, different element: must not merge
    expect(events[2].message).toBe(events[0].message);
    expect(events[2].coalesceKey).not.toBe(events[0].coalesceKey);

    a.remove();
    b.remove();
  });

  it('never records the typed value of a password field', () => {
    const events: unknown[] = [];
    eventBus.on('breadcrumb:added', (data) => events.push(data));

    const input = document.createElement('input');
    input.type = 'password';
    input.id = 'pw';
    input.setAttribute('value', 'hunter2-attr');
    document.body.appendChild(input);

    input.value = 'hunter2';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));

    expect(events).toHaveLength(2);
    expect(JSON.stringify(events)).not.toContain('hunter2');
    expect(events[0]).toMatchObject({ message: 'Input on input#pw[type="password"]' });

    input.remove();
  });
});
