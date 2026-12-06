import type { Collector } from '../types';
import type { EventBus } from '../core/event-bus';

export class InteractionCollector implements Collector {
  readonly name = 'interactions';
  private handlers: {
    target: EventTarget;
    event: string;
    handler: EventListener;
    capture: boolean;
  }[] = [];
  // Identifies the element across keystrokes so ReportManager can merge them
  private inputIds = new WeakMap<EventTarget, number>();
  private nextInputId = 0;
  private scrollTimer: ReturnType<typeof setTimeout> | null = null;
  private resizeTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private eventBus: EventBus) {}

  setup(): void {
    if (this.handlers.length > 0) return;
    this.addHandler(window, 'scroll', this.onScroll.bind(this), { passive: true, capture: true });
    this.addHandler(document, 'input', this.onInput.bind(this), true);
    this.addHandler(document, 'change', this.onChange.bind(this), true);
    this.addHandler(window, 'popstate', this.onPopState.bind(this));
    this.addHandler(window, 'hashchange', this.onHashChange.bind(this));
    this.addHandler(document, 'visibilitychange', this.onVisibilityChange.bind(this));
    this.addHandler(window, 'resize', this.onResize.bind(this), { passive: true });
  }

  private addHandler(
    target: EventTarget,
    event: string,
    handler: EventListener,
    options?: boolean | AddEventListenerOptions
  ): void {
    target.addEventListener(event, handler, options);
    // removeEventListener only matches a listener registered with the same capture flag
    const capture = typeof options === 'boolean' ? options : !!options?.capture;
    this.handlers.push({ target, event, handler, capture });
  }

  private onScroll(): void {
    if (this.scrollTimer) clearTimeout(this.scrollTimer);
    this.scrollTimer = setTimeout(() => {
      this.eventBus.emit('breadcrumb:added', {
        category: 'interaction',
        message: 'Scrolled',
        data: { x: window.scrollX, y: window.scrollY },
      });
    }, 300);
  }

  private onInput(e: Event): void {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    const tag = target.tagName.toLowerCase();
    const id = target.id ? `#${target.id}` : '';
    const type = (target as HTMLInputElement).type
      ? `[type="${(target as HTMLInputElement).type}"]`
      : '';
    let inputId = this.inputIds.get(target);
    if (inputId === undefined) {
      inputId = ++this.nextInputId;
      this.inputIds.set(target, inputId);
    }
    // Never the value: only tag, id and type (a password field reads [type="password"]).
    // Consecutive keystrokes on the same element share a coalesceKey, so they become one
    // breadcrumb (with a count) instead of filling the trail.
    this.eventBus.emit('breadcrumb:added', {
      category: 'interaction',
      message: `Input on ${tag}${id}${type}`,
      coalesceKey: `input:${inputId}`,
    });
  }

  private onChange(e: Event): void {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    const tag = target.tagName.toLowerCase();
    const id = target.id ? `#${target.id}` : '';
    this.eventBus.emit('breadcrumb:added', {
      category: 'interaction',
      message: `Change on ${tag}${id}`,
    });
  }

  private onPopState(): void {
    this.eventBus.emit('breadcrumb:added', {
      category: 'navigation',
      message: `Navigated to ${window.location.href}`,
    });
  }

  private onHashChange(): void {
    this.eventBus.emit('breadcrumb:added', {
      category: 'navigation',
      message: `Hash changed to ${window.location.hash}`,
    });
  }

  private onVisibilityChange(): void {
    this.eventBus.emit('breadcrumb:added', {
      category: 'visibility',
      message: document.hidden ? 'Tab hidden' : 'Tab visible',
    });
  }

  private onResize(): void {
    if (this.resizeTimer) clearTimeout(this.resizeTimer);
    this.resizeTimer = setTimeout(() => {
      this.eventBus.emit('breadcrumb:added', {
        category: 'interaction',
        message: 'Window resized',
        data: { width: window.innerWidth, height: window.innerHeight },
      });
    }, 300);
  }

  teardown(): void {
    if (this.scrollTimer) clearTimeout(this.scrollTimer);
    if (this.resizeTimer) clearTimeout(this.resizeTimer);
    this.scrollTimer = null;
    this.resizeTimer = null;
    this.handlers.forEach(({ target, event, handler, capture }) => {
      target.removeEventListener(event, handler, capture);
    });
    this.handlers = [];
  }
}
