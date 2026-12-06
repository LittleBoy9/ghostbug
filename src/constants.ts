import type { GhostbugOptions } from './types';

// Replaced at build time with package.json's version (tsup.config.ts, vitest.config.ts)
declare const __GHOSTBUG_VERSION__: string;

export const VERSION: string =
  typeof __GHOSTBUG_VERSION__ === 'string' ? __GHOSTBUG_VERSION__ : '0.0.0-dev';

export const DEFAULT_OPTIONS: Required<GhostbugOptions> = {
  maxReports: 50,
  maxBreadcrumbs: 20,
  maxClicks: 20,
  widget: false,
  collectors: { errors: true, console: true, network: true, clicks: true, interactions: true, performance: true, memory: true },
  rateLimit: { maxEvents: 10, windowMs: 1000 },
  beforeReport: (r) => r,
  debug: false,
};
