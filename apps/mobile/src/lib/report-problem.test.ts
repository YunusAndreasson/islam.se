import { afterEach, expect, it, jest } from '@jest/globals';
import * as Sentry from '@sentry/react-native';

import { reportProblem } from './report-problem';
import { setReporting } from './reporting';

afterEach(() => { setReporting('diagnostics', false); });

it('reports a fixed text once, and only for a reader who sends crash reports', () => {
  const capture = jest.spyOn(Sentry, 'captureException').mockImplementation(() => '');
  reportProblem('Reminders: a test');
  expect(capture).not.toHaveBeenCalled();
  setReporting('diagnostics', true);
  reportProblem('Reminders: a test');
  reportProblem('Reminders: a test');
  expect(capture.mock.calls).toEqual([[new Error('Reminders: a test')]]);
});
