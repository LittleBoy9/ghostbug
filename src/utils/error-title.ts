import type { ErrorPayload } from '../types';

// "TypeError", "DOMException", "NotAllowedError", … at the start of a message
const NAMED_MESSAGE = /^([A-Z][\w$]*(?:Error|Exception)): ([\s\S]*)$/;

/**
 * Browsers pass window.onerror a message that may already carry the error type:
 * Chrome/Firefox "Uncaught TypeError: x", Safari "TypeError: x". Strip it so the
 * stored message is the bare `error.message` and the type lives in `name`.
 */
export function splitErrorMessage(raw: string): { name?: string; message: string } {
  const message = raw.replace(/^Uncaught /, '');
  const match = NAMED_MESSAGE.exec(message);
  return match ? { name: match[1], message: match[2] } : { message };
}

/** "TypeError: x is undefined": the type exactly once, even for older/odd payloads. */
export function formatErrorTitle(payload: Pick<ErrorPayload, 'name' | 'message'>): string {
  const stripped = payload.message.replace(/^Uncaught /, '');
  const split = splitErrorMessage(stripped);
  const name = payload.name || split.name || 'Error';
  const message = split.name === name ? split.message : stripped;
  return message && message !== name ? `${name}: ${message}` : name;
}
