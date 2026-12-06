import type { Collector, ErrorPayload } from '../types';
import type { EventBus } from '../core/event-bus';
import { splitErrorMessage } from '../utils/error-title';
import { restoreIfOwned, type PatchState } from '../utils/patch';

export class ErrorCollector implements Collector {
  readonly name = 'error';
  private state: PatchState | null = null;
  private restoreOnError: (() => void) | null = null;
  private rejectionHandler: ((e: PromiseRejectionEvent) => void) | null = null;

  constructor(private eventBus: EventBus) {}

  setup(): void {
    if (this.state) return;
    const state: PatchState = { active: true };
    this.state = state;
    const eventBus = this.eventBus;
    const originalOnError = window.onerror;

    const wrapper: OnErrorEventHandlerNonNull = (message, source, lineno, colno, error) => {
      if (state.active) {
        // The message argument may already read "Uncaught TypeError: …" (Chrome/Firefox)
        // or "TypeError: …" (Safari); prefer the Error's own fields so the type isn't doubled.
        const split = splitErrorMessage(String(message));
        // `error` can be anything that was thrown (string, plain object, null)
        const err: Partial<Error> =
          typeof error === 'object' && error !== null ? (error as Partial<Error>) : {};
        const payload: ErrorPayload = {
          kind: 'error',
          message: (typeof err.message === 'string' && err.message) || split.message,
          stack: typeof err.stack === 'string' ? err.stack : undefined,
          filename: source ?? undefined,
          lineno: lineno ?? undefined,
          colno: colno ?? undefined,
          name: (typeof err.name === 'string' && err.name) || split.name,
        };
        eventBus.emit('error:captured', payload);
      }

      if (originalOnError) {
        return (originalOnError as (...args: unknown[]) => unknown).call(
          window,
          message,
          source,
          lineno,
          colno,
          error
        );
      }
      return false;
    };

    window.onerror = wrapper;
    this.restoreOnError = () => restoreIfOwned(window, 'onerror', wrapper, originalOnError);

    this.rejectionHandler = (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      const payload: ErrorPayload = {
        kind: 'error',
        message: reason instanceof Error ? reason.message : String(reason),
        stack: reason instanceof Error ? reason.stack : undefined,
        name: reason instanceof Error ? reason.name : 'UnhandledRejection',
      };

      eventBus.emit('error:captured', payload);
    };

    window.addEventListener('unhandledrejection', this.rejectionHandler);
  }

  teardown(): void {
    if (!this.state) return;
    this.state.active = false;
    this.state = null;

    this.restoreOnError?.();
    this.restoreOnError = null;

    if (this.rejectionHandler) {
      window.removeEventListener('unhandledrejection', this.rejectionHandler);
      this.rejectionHandler = null;
    }
  }
}
