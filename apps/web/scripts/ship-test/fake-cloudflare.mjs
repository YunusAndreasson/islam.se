// A stand-in for the part of Cloudflare's API that `cf deploy` and a rollback use, on this
// machine only. An address it does not know is a 404, so a cf that starts asking for more
// fails the test instead of passing unseen.
import { createServer } from "node:http";

const SCRIPT = "/accounts/fake/workers/scripts/islam-se-site";

/** @param {{ exists: boolean, secrets: string[], deployments: object[], refuseRollback?: boolean }} state */
export async function fakeCloudflare(state) {
	const calls = [];
	const versionId = "aaaaaaaa-2222-4333-8444-555555555555";
	const answers = {
		[`GET ${SCRIPT}/deployments`]: () => state.exists && { deployments: state.deployments },
		"GET /accounts/fake/workers/services/islam-se-site": () =>
			state.exists && {
				default_environment: {
					environment: "production",
					script: { tag: "tag", tags: [], last_deployed_from: "cf_cli" },
				},
			},
		"GET /accounts/fake/workers/subdomain": () => ({ subdomain: "example" }),
		[`GET ${SCRIPT}/secrets`]: () =>
			state.exists && state.secrets.map((name) => ({ name, type: "secret_text" })),
		[`GET ${SCRIPT}/settings`]: () => state.exists && {},
		"GET /accounts/fake/workers/workers/islam-se-site": () =>
			state.exists && {
				id: "id",
				name: "islam-se-site",
				subdomain: { enabled: true, previews_enabled: true },
				references: { domains: [] },
			},
		[`POST ${SCRIPT}/assets-upload-session`]: (body) => ({
			jwt: "a.b.c",
			buckets: [Object.values(JSON.parse(body).manifest).map(({ hash }) => hash)],
		}),
		"POST /accounts/fake/workers/assets/upload": () => ({ jwt: "d.e.f" }),
		[`POST ${SCRIPT}/versions`]: () => ({
			id: versionId,
			startup_time_ms: 1,
			metadata: {},
			resources: { script: { etag: "e" }, bindings: [] },
		}),
		// Cloudflare answers a new deployment with that deployment.
		[`POST ${SCRIPT}/deployments`]: (body) =>
			!(state.refuseRollback && body.includes("rolled back")) && { id: "id", ...JSON.parse(body) },
		[`PUT ${SCRIPT}`]: () => ({
			id: "islam-se-site",
			deployment_id: versionId,
			startup_time_ms: 1,
		}),
		[`GET ${SCRIPT}/subdomain`]: () => ({ enabled: false, previews_enabled: false }),
		[`POST ${SCRIPT}/subdomain`]: (body) => JSON.parse(body),
		[`PATCH ${SCRIPT}/script-settings`]: () => ({}),
		[`POST ${SCRIPT}/domains/changeset`]: () => ({
			added: [],
			removed: [],
			updated: [],
			conflicting: [],
		}),
		[`PUT ${SCRIPT}/domains/records`]: () => [],
	};
	const server = createServer((request, response) => {
		const chunks = [];
		request.on("data", (chunk) => chunks.push(chunk));
		request.on("end", () => {
			const body = Buffer.concat(chunks).toString("latin1");
			const name = `${request.method} ${request.url.split("?")[0]}`;
			calls.push({ name, body });
			const result = answers[name]?.(body);
			const error = { code: 10007, message: `No stand-in answer for ${name}` };
			response.writeHead(result ? 200 : 404, { "content-type": "application/json" });
			response.end(
				JSON.stringify({
					success: Boolean(result),
					errors: result ? [] : [error],
					messages: [],
					result: result || null,
				}),
			);
		});
	});
	await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
	return { calls, versionId, url: `http://127.0.0.1:${server.address().port}`, answers, server };
}
