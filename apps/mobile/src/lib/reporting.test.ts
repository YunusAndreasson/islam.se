import { beforeEach, expect, it, jest } from '@jest/globals';

let mockSaved: string | null;
let mockFail = false;
jest.mock('expo-sqlite/kv-store', () => ({
  getItemSync: () => mockSaved,
  setItemSync: (_key: string, value: string) => {
    if (mockFail) throw new Error('disk full');
    mockSaved = value;
  },
}));
jest.mock('expo-constants', () => ({ expoConfig: { extra: { sentryDsn: 'test-dsn' } } }));
const mockInit = jest.fn();
const mockClose = jest.fn(async () => {});
jest.mock('@sentry/react-native', () => ({
  init: mockInit, close: mockClose,
  getCurrentScope: () => ({ clearBreadcrumbs: jest.fn() }),
  turboModuleContextIntegration: () => ({ name: 'turbo' }),
  breadcrumbsIntegration: () => ({ name: 'breadcrumbs' }),
}));

function launch() {
  let api!: typeof import('./reporting');
  jest.isolateModules(() => {
    api = jest.requireActual('./reporting');
    jest.requireActual('./sentry');
  });
  return api;
}

beforeEach(() => {
  mockSaved = null;
  mockFail = false;
  jest.clearAllMocks();
});

it.each([null, 'invalid', '{"usageSince":true,"diagnostics":"false"}'])('defaults to no reporting for %s', value => {
  mockSaved = value;
  expect(launch().reporting()).toEqual({ usageSince: null, diagnostics: false });
  expect(mockInit).not.toHaveBeenCalled();
});

it('persists independent choices and closes crash reporting when withdrawn', () => {
  const globals = globalThis as unknown as { __DEV__: boolean };
  const dev = globals.__DEV__;
  globals.__DEV__ = false;
  try {
    const app = launch();
    expect(mockInit).not.toHaveBeenCalled();
    app.setReporting('usage', true);
    expect(mockInit).not.toHaveBeenCalled();
    app.setReporting('diagnostics', true);
    expect(mockInit).toHaveBeenCalledTimes(1);
    const restarted = launch();
    expect(mockInit).toHaveBeenCalledTimes(2);
    expect(restarted.reporting()).toEqual(app.reporting());
    restarted.setReporting('diagnostics', false);
    expect(mockClose).toHaveBeenCalledTimes(1);
    expect(launch().reporting()).toEqual({ usageSince: app.reporting().usageSince, diagnostics: false });
  } finally { globals.__DEV__ = dev; }
});

it('fails closed on a write failure and still honors withdrawal in memory', () => {
  const app = launch();
  app.setReporting('usage', true);
  expect(app.reporting().usageSince).toBeGreaterThan(0);
  mockFail = true;
  expect(app.setReporting('diagnostics', true)).toBe(false);
  expect(app.setReporting('usage', false)).toBe(false);
  expect(app.reporting()).toEqual({ usageSince: null, diagnostics: false });
});
