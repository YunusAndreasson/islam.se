# Redaktionen

The essay desk: ideas, angles, evidence, writing, comments, cover, publishing, and what was
learned. One owner, one private address, one worker that does the writing.

## How it hangs together

| Part | Where | Runs as |
|---|---|---|
| Pages and buttons | `src/routes`, `src/components`, `server.mjs` | `redaktion-web` |
| What a press does | `src/desk/actions.ts` (rules and states), `src/server/desk.ts` (the calls) | |
| The work | `src/worker/steps.ts`, one function per job kind | `redaktion` |
| Prompts | `packages/orchestrator/prompts/redaktion/`, recipes in `recept/` | |
| Publishing | `scripts/redaktion/publish.py`, started by systemd when a request appears | root |
| Database | `/opt/redaktion/data/redaktion.db` | both users |

**The repository is public and the database is not.** Comments, drafts, rejected ideas and
settled positions live in the database only. `src/private.test.ts` fails if any of it turns
up in a tracked file.

**The user that runs the models can't publish.** It reads web pages, so it could be talked
into something. Only the web user can write a publish request, only a press in the browser
makes it do so, and the script behind it can add one essay and its picture and nothing else.

## How it learns

A comment is a *case*: stored word for word, never edited (a trigger in the database refuses).
When an essay is done, a model proposes *rules* from its cases. The owner confirms them.
`lessons.ts` does the rest in code: a rule with a pattern is first tried on old cases, »this
kind« waits for a second essay with the same fault, and no model ever rewrites the list.
Before the owner sees a draft, every rule in force is checked against it. The score that
matters is on the Lessons page: how often something had to be said twice.

## Commands

```bash
pnpm --filter @islam-se/redaktion dev                 # localhost, no password
node src/cli.ts help                                  # import, rules, repeats, backup …
ssh hetzner desk rules                                # what the writers are told, for a session on the laptop

scripts/redaktion/deploy.sh                           # put this checkout on the server
scripts/redaktion/home-ip.sh                          # the home address has changed
scripts/redaktion/home-setup.sh                       # once per laptop: nightly backups home
ssh -t hetzner bash /opt/redaktion/app/scripts/redaktion/set-password.sh
ssh -t hetzner bash /opt/redaktion/app/scripts/redaktion/address.sh
```

`REDAKTION_AHEAD=1` in `/etc/redaktion/worker.env` lets the desk keep six fresh ideas on the
board and angles ready for the best two. Writing always waits for the owner.
