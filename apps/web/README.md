# islam.se web

Static Astro website, served by a Cloudflare Worker (`workers/site`) that adds
Markdown negotiation, news rendering, byte ranges and reader corrections. Publishing content lives in `../../data`.

## Local setup

Use Node 26 (the CI runtime) and the pnpm version declared in the repository-root
`package.json`. From this directory:

```sh
pnpm -w install --frozen-lockfile
pnpm dev:bg
pnpm dev:status
```

The dev server reports its URL; do not assume a fixed port. `pnpm dev:logs` shows
logs and `pnpm dev:stop` stops it. Local databases are optional for the website:
the build preserves committed library figures when the databases are absent.
Astro's server has no Worker in front of it. To see a build as Cloudflare serves
it, with a local database for the correction forms, run this in `workers/site`:

```sh
cp .dev.vars.example .dev.vars    # test values; never commit real ones
pnpm exec cf d1 migrations apply e1c0c473-1167-4986-ac36-4136d4b86493 --local --dir ../../migrations
pnpm exec cf dev
```

## Quality checks

```sh
pnpm lint                    # web formatting and lint
pnpm check                   # Astro + strict TypeScript, including checked edge JS
pnpm test                    # web tests, no live services required
pnpm knip                    # unused web files, exports and dependencies
pnpm check:edge              # test ship.mjs on this machine; bundle both Workers
pnpm build:fast              # sampled city pages for iteration
pnpm -w verify               # full workspace gate, full build and page budgets
```

Run `pnpm -w verify` before finishing a change. It includes the web unused-code
and edge bundling checks. CI runs the same command on
pull requests and pushes to master. The mobile app has its own isolated workflow.
The root Knip configuration declares the Workers and maintenance scripts as
entry points; update it when adding an independently invoked script.
Do not ignore a finding simply to make the check pass.

Tests should exercise observable behavior through public functions, with local
request objects and service doubles. Keep external calls and sleeps out of tests.
Runtime validation is still needed for JSON from users and upstream services even
when the consuming code is typed.

## Performance tools

`pnpm bench` compares a build with the committed benchmark baseline. Playwright is
a declared development dependency. Install its browser explicitly before use:

```sh
pnpm exec playwright install chromium
pnpm bench --quick
```

The benchmark also needs Lighthouse on PATH (or `BENCH_LIGHTHOUSE`) and Chromium
via `CHROME_PATH`. See `scripts/bench/bench.mjs` for options and measurement caveats.
Font subsetting uses `uvx`; the full website build requires Typst (CI pins
0.15.1); audio tools use ffmpeg.
These are external CLI prerequisites, not npm dependencies.

## Deployment

Only `pnpm -w ship` publishes the site. A sampled build must never be published:
each publish replaces the whole site. CI verifies and builds; it does not
publish. The server does, every night, with
`../../scripts/deploy-bonetider-daily.sh`.

Both end in `scripts/ship.mjs`. It

1. refuses a `workers/site/cloudflare.config.ts` with another Worker, another
   domain, a route or anything else it does not know;
2. runs the publish dry, where it cannot reach Cloudflare;
3. uploads what has changed since the last version;
4. compares the served site with `dist/`: pages, redirects, 404s, caching,
   Markdown, byte ranges, news and the two correction forms;
5. puts the version before it back if something is wrong.

`node scripts/ship.mjs --dry-run` does all but the upload, against Cloudflare's
server on this machine. `--check` compares islam.se with `dist/` and changes
nothing.

The Worker is a package of its own because `cf` runs `astro build` in any folder
whose `package.json` names Astro. Its secrets, `IP_SALT` and `TURNSTILE_SECRET`,
are set from there with `cf workers secrets update`. Migrations of the
production database are applied by hand, with the command above without
`--local`, before a publish that needs them.

To go back by hand, pick a version from `pnpm exec cf workers deployments list
--worker islam-se-site` and send it all the traffic:

```sh
pnpm exec cf workers deployments create --worker islam-se-site \
  --body '{"strategy":"percentage","versions":[{"version_id":"<ID>","percentage":100}]}'
```
