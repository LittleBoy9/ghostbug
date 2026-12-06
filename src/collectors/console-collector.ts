import type { Collector, ConsolePayload } from '../types';
import type { EventBus } from '../core/event-bus';
import { safeStringify } from '../utils/safe-stringify';
import { restoreIfOwned, type PatchState } from '../utils/patch';

export class ConsoleCollector implements Collector {
  readonly name = 'console';
  private state: PatchState | null = null;
  private restorers: (() => void)[] = [];

  constructor(private eventBus: EventBus) {}

  setup(): void {
    if (this.state) return;
    const state: PatchState = { active: true };
    this.state = state;
    this.patch(state, 'error');
    this.patch(state, 'warn');
  }

  private patch(state: PatchState, level: ConsolePayload['level']): void {
    const eventBus = this.eventBus;
    const original = console[level];

    const wrapper = (...args: unknown[]) => {
      if (state.active) {
        const payload: ConsolePayload = {
          kind: 'console',
          level,
          args: args.map((a) => safeStringify(a)),
        };
        eventBus.emit('console:captured', payload);
      }
      original.apply(console, args);
    };

    console[level] = wrapper;
    this.restorers.push(() => restoreIfOwned(console, level, wrapper, original));
  }

  teardown(): void {
    if (!this.state) return;
    this.state.active = false;
    this.state = null;
    this.restorers.forEach((restore) => restore());
    this.restorers = [];
  }
}
