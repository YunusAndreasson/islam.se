// What Metro is told to leave out of the app's bundle. Nothing else would notice it coming
// back: the app runs the same, some 150 kB of bytecode heavier on every launch.
const { expect, it } = require('@jest/globals');
const { execFileSync } = require('node:child_process');
const { join } = require('node:path');

// Asked of the real config in a process of its own: loaded here, Metro and everything under it
// would first be compiled by Jest.
const ASK = `
  const { resolver } = require('./metro.config.js');
  const context = {
    originModulePath: '/node_modules/@sentry/browser/build/npm/esm/prod/index.js',
    resolveRequest: () => ({ type: 'sourceFile' }),
  };
  const asked = ['@sentry/replay', '@sentry/replay-canvas', '@sentry/feedback', './feedbackSync.js', './feedbackAsync.js', '@sentry/core'];
  const answers = ['ios', 'android'].map((platform) => asked.map((name) => resolver.resolveRequest(context, name, platform).type));
  process.stdout.write(JSON.stringify(answers));
`;

it('leaves Sentry’s browser-only code out of both apps, and its core in', () => {
  const answers = JSON.parse(execFileSync(process.execPath, ['-e', ASK], {
    cwd: join(__dirname, '..'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
  }));
  // The two feedback wrappers build their integration as they load: with the package gone they
  // would crash the app at launch if they were still in.
  const expected = [...Array(5).fill('empty'), 'sourceFile'];
  expect(answers).toEqual([expected, expected]);
}, 60_000);
