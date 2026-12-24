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

## The interface

shadcn on Base UI (`components.json`, style `base-nova`), with Tailwind. `src/components/ui/` is
shadcn's own code and is changed as little as possible; `pnpm dlx shadcn add <name>` puts more
there. What the desk adds is in `parts.tsx`: the page frame, list beside detail (`Split`), the
one box for writing (`Write`), the ring that shows how far an essay has come (`StepRing`).

- Colour means something or is not used. Brass is »waits for the owner«, and the five kinds of
  comment have one colour each. Essay text lies on warm paper, everything else is neutral.
- All colours are tokens in `app.css`, written once with `light-dark()`. The theme is the system's.
- Keys: Ctrl K finds anything, J and K walk a list, Y, L and N answer an idea, 1 to 6 pick the
  kind of comment on a selection, Ctrl Enter saves what is being written.
- Nothing that has been written is lost. Every box keeps its words in the browser (`useDraft`)
  until they are saved, and what a press takes away comes with an Undo for ten seconds.
- A press counts once: `useAct` refuses the second while the first is on its way. A refusal is
  told in plain words, never in the machine's (`desk/trouble.ts`).
- A page listens for changes only while it is in front. A browser allows six open lines to one
  address, and with one line for each tab the seventh would hang.

## How it learns

A comment is a *case*: stored word for word, never edited (a trigger in the database refuses).
When an essay is done, a model proposes *rules* from its cases. The owner confirms them.
`lessons.ts` does the rest in code: a rule with a pattern is first tried on old cases, »this
kind« waits for a second essay with the same fault, and no model ever rewrites the list.
Before the owner sees a draft, anything that would stop it from being published is put right
(`hinder.md`), and every rule in force is checked against it. The score that
matters is on the Lessons page: how often something had to be said twice.

## Every essay is written twice

The first draft holds the material and is rarely the essay. Two strangers (`kall.md`, Claude
and Astra) read it without knowing the assignment and say where it lost them, and the author
starts over from that (`omtag.md`), before the pipeline's checks. In the blind trials of
December 2026 nothing else lifted a text as much, neither more checks nor changed passages.

The owner can ask for the same from the reading room: »Write the essay again«. The brief is
then rewritten from the comments first. The reviewers see the brief and never the comments, and
one that still asks for what the owner has refused gets it put back.

## Between the finished draft and the owner

The pipeline's reviewer knows the assignment and forgives too much, so the draft goes on
through this, in `writeEssay`:

1. Two cold readings (`kall.md`), by Claude and Astra, who see only the text. Where both stop
   at the same place something is wrong, whatever their reasons.
2. The last look (`sista.md`) mends that and the reviewer's open list, with the sources open,
   and leaves at most four questions for the owner, shown beside the passage they concern.
3. Every rule in force against every sentence (`regelkontroll.md`).
4. For every other essay a second opening by Astra (`oppning.md`), offered only when its facts
   hold. The owner picks between two without labels before reading on.

A claim that changes after that is checked again (`andrat.md`) and comes back as a question.

## Commands

```bash
pnpm --filter @islam-se/redaktion dev                 # localhost, no password
node src/cli.ts help                                  # import, rules, repeats, backup …
ssh hetzner desk rules                                # what the writers are told, for a session on the laptop

scripts/redaktion/finish.sh                           # whatever is left of the setup, then open the desk
scripts/redaktion/deploy.sh                           # put this checkout on the server
scripts/redaktion/home-ip.sh                          # the home address has changed
scripts/redaktion/home-setup.sh                       # once per laptop: nightly backups home
ssh -t hetzner bash /opt/redaktion/app/scripts/redaktion/set-password.sh
ssh -t hetzner bash /opt/redaktion/app/scripts/redaktion/address.sh
```

`REDAKTION_AHEAD=1` in `/etc/redaktion/worker.env` lets the desk keep six fresh ideas on the
board and angles ready for the best two. Writing always waits for the owner.
