# Swedish forecast delivery

The app always reads the same public files. Matching uses the bundled Swedish
town catalogue and the simplified Natural Earth outline on the phone. The
approximate coastline also admits fixes within 3 km of a Swedish town. This
can include nearby points across a border. No device sends its coordinates,
selection or prayer schedule.

## Deployment and verification

This is an isolated Cloudflare CLI project. The Worker owns only
`islam.se/api/weather/v1/*`. The website and its Pages Functions deploy
separately. No GitHub secrets or R2 bucket are needed. The hourly trigger
runs at minute 06 UTC. Workers KV holds the most recent validated forecast
and immutable grid files. The app drops data older than six hours.

From this directory, install with Node 26 and pnpm 11. Use the local cf
CLI with a Cloudflare login authorized for this zone.

```sh
pnpm --ignore-workspace install --frozen-lockfile
node check.mjs
pnpm --ignore-workspace exec cf auth login
pnpm --ignore-workspace exec cf build
pnpm --ignore-workspace exec cf deploy --prebuilt --dry-run
pnpm --ignore-workspace exec cf deploy --prebuilt
```

Check `https://islam.se/api/weather/v1/sweden` for JSON, compression, ETag
and an up-to-date `created` timestamp. Verify `grid-<id>` on the same path,
a conditional GET (304) and a query string (400). Monitor the scheduled
invocations in Workers and confirm the timestamp advances every hour.
Failed runs leave the previous snapshot in place. The scheduled job needs
a Workers plan supporting 290 external requests per invocation plus retries.

### Manual recovery

Use `node build.mjs /tmp/weather` to validate a new SMHI run locally.
Repeat if the run changes during collection. Upload the matching geometry
first and the snapshot last. Never commit generated data.

```sh
namespace=51352293ccf94b41b8af36361405bebf
for file in /tmp/weather/grid-* /tmp/weather/sweden; do
  hash=$(sha256sum "$file" | cut -c1-32)
  pnpm --ignore-workspace exec cf kv keys put "$(basename "$file")" --namespace-id "$namespace" --file "$file" --metadata "{\"etag\":\"$hash\"}" || exit 1
done
```

## Data

[SMHI SNOW1g v1](https://opendata.smhi.se/metfcst/snow1gv1) under
[CC BY 4.0](https://www.smhi.se/data/om-smhis-data/villkor-for-anvandning).
Every fourth grid point along both axes, filtered to Sweden with a coastal
margin. The server quantizes six fields to bytes in hourly order (see
`encode`). Each field is a base64 string indexed by grid position. The
first interval starts at `start` in Unix milliseconds. The client uses its
end for the first temperature and interpolates later temperatures. The
walk summary selects the higher hourly precipitation probability over
the preceding half hour. These are forecasts and do not measure conditions
at a mosque. The server never uses the weather warnings feed.
