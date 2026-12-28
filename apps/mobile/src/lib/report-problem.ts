import { reporting } from './reporting';

const sent = new Set<string>();

/**
 * Report something that went wrong without crashing, to a reader's crash reports if they have
 * turned those on. Once per run and text.
 *
 * @param text A FIXED sentence naming what failed. Never a place, a time or the message of an
 * error from the system, which can quote either (see the promise in ./sentry).
 */
export function reportProblem(text: string): void {
  if (!reporting().diagnostics || sent.has(text)) return;
  sent.add(text);
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- Only readers who report problems need the SDK.
  const Sentry = require('@sentry/react-native') as typeof import('@sentry/react-native');
  Sentry.captureException(new Error(text));
}
