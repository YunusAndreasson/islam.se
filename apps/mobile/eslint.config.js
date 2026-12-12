// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');
const globals = require('globals');

const HERMES_V1_MISSING =
  'Missing from the Hermes v1 VM RN 0.88 ships — typechecks and passes jest, crashes on device;';

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', 'android/*', 'ios/*', '.expo/*', 'expo-env.d.ts'],
  },
  // eslint-plugin-react's `version: 'detect'` (eslint-config-expo's default) resolves the
  // file through context.getFilename(), which ESLint 10 removed: every react/* rule then
  // crashes the run. Reading the installed React here is the same answer without that call.
  { settings: { react: { version: require('react/package.json').version } } },

  // CommonJS config/setup files run in Node — give them `__dirname`, `module`,
  // `require`, `process`, etc. so they don't trip `no-undef`.
  {
    files: ['*.js', 'scripts/**/*.js'],
    languageOptions: {
      globals: { ...globals.node },
    },
  },

  // Jest globals for the setup file and test files — without this, `jest`,
  // `describe`, `expect`, etc. trip `no-undef` and turn the whole lint gate red.
  {
    files: ['scripts/**/*.test.js', 'jest.setup.js', '**/*.test.ts', '**/*.test.tsx', 'src/__tests__/**'],
    languageOptions: {
      globals: { ...globals.jest },
    },
  },

  {
    files: ['**/*.test.{ts,tsx,js}', '**/*.spec.{ts,tsx,js}'],
    rules: {
      'no-restricted-globals': [
        'error',
        { name: 'fetch', message: 'Stub network access in tests.' },
        { name: 'XMLHttpRequest', message: 'Stub network access in tests.' },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "ImportDeclaration[source.value=/^(node:)?(https?|timers\\/promises)$/]",
          message: 'Use a network stub or fake timers in tests.',
        },
        {
          selector: "NewExpression[callee.name='Promise'] CallExpression[callee.name='setTimeout'][arguments.1.value>0]",
          message: 'Wait for an observable result or advance fake timers.',
        },
      ],
    },
  },

  // Type-aware bug-catching rules. These need a TypeScript program (a few extra
  // seconds, like `tsc`), so they are scoped to src/ where they earn their keep.
  // The expo config already wires up the @typescript-eslint plugin and parser;
  // we only add the project service + the rules that read type information.
  {
    files: ['src/**/*.ts', 'src/**/*.tsx'],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: __dirname,
      },
    },
    rules: {
      // Stale-closure-from-missing-deps is the #1 silent bug in this effect- and
      // Reanimated-heavy app. Expo ships this as a warning; promote it to an error
      // so a missed dependency blocks the lint gate instead of scrolling past.
      // (Currently clean — the few intentional exceptions carry inline disables.)
      'react-hooks/exhaustive-deps': 'error',
      // The headline win: catch fire-and-forget promises with no rejection path.
      // In this async-heavy app an unhandled rejection silently breaks the UI
      // (e.g. a failed settings hydrate would leave the app stuck loading).
      '@typescript-eslint/no-floating-promises': 'error',
      // Catch promises used where a non-promise is expected — e.g. an async
      // function passed as an onPress handler or used in an `if` condition.
      '@typescript-eslint/no-misused-promises': 'error',
      // `await` on a non-thenable is always a mistake.
      '@typescript-eslint/await-thenable': 'error',
      // Remove dead `as` casts that don't change the type (auto-fixable; can
      // also surface a real type mismatch hiding under the assertion).
      '@typescript-eslint/no-unnecessary-type-assertion': 'error',
      // A new PrayerKey, ThemePreference or NotificationSoundKey must be handled
      // everywhere it is switched on, not silently fall through to a default. The
      // unions here are small and long-lived, which is exactly when a missed arm goes
      // unnoticed — it renders nothing rather than crashing. Kept stricter than open-arabic's
      // `considerDefaultExhaustiveForUnions: true` on purpose: with that option a `default`
      // arm excuses a missing member, which is the fall-through this rule is here to stop.
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      // `a + b` where one side is not a number: in a codebase where nearly every value
      // is an epoch millisecond, a minute offset or a degree, string concatenation
      // where arithmetic was meant produces a plausible-looking wrong answer.
      '@typescript-eslint/restrict-plus-operands': 'error',
      // `.sort()` with no comparator compares STRINGIFIED elements, so [2, 10] sorts to
      // [10, 2]. This app sorts prayer instants, timeline boundaries and place
      // distances; a lexicographic sort of epoch numbers is a silent reordering.
      '@typescript-eslint/require-array-sort-compare': 'error',
      // Catches an object reaching a template literal as "[object Object]". The strings
      // here are user-facing on a lock screen and in a widget, where a botched
      // interpolation ships to the device and is invisible in a unit test that only
      // checks the string is non-empty.
      '@typescript-eslint/no-base-to-string': 'error',
      // Same reason, for the template literal: `${unknown}` or `${object}` renders as
      // "[object Object]" in a lock-screen string or a Sentry title.
      '@typescript-eslint/restrict-template-expressions': 'error',
      // `throw 'text'` and `Promise.reject('text')` reach Sentry with no stack.
      '@typescript-eslint/only-throw-error': 'error',
      '@typescript-eslint/prefer-promise-reject-errors': 'error',
      // `onPress={obj.method}` loses `this`. In tests a mock read off its object trips it
      // too; say so inline there rather than turning the rule off.
      '@typescript-eslint/unbound-method': 'error',
      // `delete arr[i]` leaves a HOLE rather than shortening the array — every later
      // index shifts nowhere and the read comes back undefined. Nearly always splice()
      // was meant.
      '@typescript-eslint/no-array-delete': 'error',
      // A `.catch(e => …)` parameter is `any` by default, which re-opens the hole
      // `useUnknownInCatchVariables` closes for `try`/`catch`.
      '@typescript-eslint/use-unknown-in-catch-callback-variable': 'error',
      // `string | 'fajr'` collapses to `string`: a union that has silently lost its
      // narrowing usually means a type moved and nobody noticed.
      '@typescript-eslint/no-redundant-type-constituents': 'error',
      '@typescript-eslint/no-duplicate-type-constituents': 'error',
      // Off for TypeScript, as typescript-eslint advises: tsc already fails on a member a
      // namespace import does not have, and this rule re-derives the same answer from the
      // package's compiled JS — badly. Expo SDK 58 compiles enums to
      // `export var X = /*#__PURE__*/ function(X){…}({})`, which its export map does not
      // follow, so `Notifications.AndroidImportance` read as missing while tsc (and the
      // runtime) had it.
      'import/namespace': 'off',

      // DELIBERATELY NOT ENABLED — measured on this tree, and both would cost safety:
      //
      // '@typescript-eslint/no-unnecessary-condition' (21 hits). Nearly all of them are
      // defensive checks at the native boundary, which is exactly where this app's types
      // are known to lie: expo-location types `trueHeading` as a plain number when -1 is
      // a real runtime value (src/app/qibla.tsx), the widget layouts re-validate a
      // payload that arrives from UserDefaults as untyped JSON, and
      // notifications.ts's `ADHAN_SOUND_FILE !== null` is a build-time switch whose
      // `string | null` annotation exists so flipping it stays a one-line change. The
      // rule would have each of those deleted to satisfy a type that is not trustworthy.
      //
      // '@typescript-eslint/prefer-nullish-coalescing' (2 hits). In mosques/report.ts the
      // `||` is load-bearing: with noUncheckedIndexedAccess an unknown error code reads
      // as undefined AND an empty message should fall back to the generic text. `??`
      // would let an empty string through as if it were a message.
    },
  },

  // Hermes v1 guard (from open-arabic). TypeScript's ESNext lib types these and Jest runs
  // them on Node, so a call passes both and then throws on device; `toSorted` already
  // shipped that way once in open-arabic. App source only: tests and scripts run on Node.
  // Deliberately absent because Hermes v1 has them: Object.groupBy, the ES2025 Set
  // methods, String#isWellFormed, and structuredClone, which Expo's winter runtime
  // polyfills.
  {
    files: ['src/**/*.ts', 'src/**/*.tsx'],
    ignores: ['**/*.test.ts', '**/*.test.tsx', '**/*.spec.ts', '**/*.spec.tsx', 'src/__tests__/**'],
    rules: {
      'no-restricted-properties': [
        'error',
        // No `object`, so it matches every receiver, `a?.toSorted()` and
        // `const { toSorted } = a` included.
        { property: 'toSorted', message: `${HERMES_V1_MISSING} use [...array].sort().` },
        {
          object: 'Array',
          property: 'fromAsync',
          message: `${HERMES_V1_MISSING} use Promise.all() or a for await...of loop.`,
        },
        {
          object: 'Map',
          property: 'groupBy',
          message: `${HERMES_V1_MISSING} build the Map in a loop (Object.groupBy is fine).`,
        },
        {
          object: 'Promise',
          property: 'try',
          message: `${HERMES_V1_MISSING} use new Promise(resolve => resolve(fn())).`,
        },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'DisposableStack', message: `${HERMES_V1_MISSING} use try/finally.` },
        { name: 'AsyncDisposableStack', message: `${HERMES_V1_MISSING} use try/finally.` },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "VariableDeclaration[kind='using']",
          message: `\`using\`: ${HERMES_V1_MISSING} use try/finally.`,
        },
        {
          selector: "VariableDeclaration[kind='await using']",
          message: `\`await using\`: ${HERMES_V1_MISSING} use try/finally.`,
        },
      ],
    },
  },

  // One door to the haptic engine. lib/haptics holds the written policy for WHEN the app
  // may buzz, the user's "Haptik" gate, and the Android mapping that keeps every cue off
  // the Vibrator (which ignores the system touch-feedback setting). A direct expo-haptics
  // call anywhere else skips all three, and nothing but this rule would notice.
  {
    files: ['src/**/*.ts', 'src/**/*.tsx'],
    ignores: ['src/lib/haptics.ts', 'src/lib/__tests__/haptics.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'react-native',
              importNames: ['Vibration'],
              message: 'Use @/lib/haptics to respect app and system preferences.',
            },
            {
              name: 'expo-haptics',
              message:
                'Import from @/lib/haptics — it owns the policy, the Haptik setting and the platform mapping.',
            },
          ],
        },
      ],
    },
  },
]);
