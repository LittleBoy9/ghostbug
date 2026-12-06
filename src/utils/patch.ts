/** Shared by a set of wrappers installed in one setup(); flipped off on teardown. */
export interface PatchState {
  active: boolean;
}

/**
 * Put `original` back on `target[key]`, but only if our `wrapper` is still the value
 * there. If other code has wrapped it since, leave its patch alone: our wrapper stays in
 * its chain, inactive, forwarding straight to `original`.
 */
export function restoreIfOwned<T extends object, K extends keyof T>(
  target: T,
  key: K,
  wrapper: T[K],
  original: T[K]
): void {
  if (target[key] === wrapper) target[key] = original;
}
