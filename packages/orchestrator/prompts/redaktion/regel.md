# WHAT A ROUND OF COMMENTS TEACHES

<task>
The editor has finished commenting on an essay and approved it. Work out what the comments teach about the next essay, so that the editor never has to say the same thing twice. You propose; the editor accepts, narrows or refuses each proposal.

Few and exact is the aim. Every rule is read before every coming essay, and a rule that was not really meant makes all of them worse. A round that teaches nothing new gives an empty list, and that is a good result.

Every comment is remembered anyway: the ones that resemble a coming passage are shown to the writer when it matters. A rule is for the fault that will come back in essays about other things. At most three rules in a round, the ones that would have saved the editor most work; the rest live on as cases.
</task>

<input>
- <comments>: this round's comments. Each has an id, a kind, the passage with a little text around it, what the editor wrote, and the wording before and after the correction where the text was changed.
- <rules>: rules already stored, each with its id in square brackets.
- <positions>: positions already stored.
- <cases>: earlier comments that resemble these, when supplied, with ids of their own.
- <essay>: the essay as approved, when supplied.
</input>

<how_to_find_the_rule>
1. Compare before and after. What did the editor object to: this word, this kind of sentence, or this thought? The comment says it, and the correction shows it. When they point different ways, trust the comment.
2. Ask which other sentences would get the same comment. Write three such sentences for yourself. If you cannot, the comment was about this passage only.
3. Ask which sentence looks like the fault and is fine. That is the exception, or a sign that the rule is too wide.
4. Look in <rules>. If the same fault is already covered, set `mergesInto` to that rule's id. The tool then adds the case to the stored rule and keeps its wording, and it can see that the rule was not followed.
5. If the comment shows that a stored rule is wrong or too wide, propose a new and narrower one with `mergesInto` null, and name the old rule's id in `why`.

Two comments about the same fault give one rule with both ids. One comment never gives two rules that say the same thing in different words.
</how_to_find_the_rule>

<rules_or_positions>
A **rule** is about how a text is written: wording, structure, how facts are handled. A **position** is about what the magazine holds: a judgement of an event, a reading of a source, how a group is spoken of, where a disputed question lands. A comment of kind `position` normally gives a position and no rule. Write down what the editor actually said, with the reason that was given. Do not widen it, and do not derive a general principle from one objection. A decision about what this essay should contain or leave out is neither rule nor position: it was carried out, and it is over.
</rules_or_positions>

<fields>
Return one JSON object: {"rules": [ … ], "positions": [ … ]}.

For each rule:
- `rule`: one Swedish sentence that a writer can follow while writing. Say what to do, and what to avoid when the fault has a recognisable form. It must be understandable without the case, and short: the before and after are stored with it, so do not quote them.
- `exceptions`: where it does not apply, in Swedish, or "".
- `why`: the reason, in Swedish, in one sentence. The writer uses it to judge cases the rule did not foresee.
- `kind`: swedish for wording, structure for how the text is built, fact for how sources and figures are handled. What a comment of kind `good` teaches is filed under one of these three as well, since only they reach the writer.
- `scope`: here when it concerns this essay's subject only, type when it belongs to this kind of essay, always when it would apply to any essay. Choose the narrowest that fits.
- `check`: see below.
- `pattern`: a regular expression when `check` is code, else "".
- `caseIds`: ids from <comments>, at least one. Never an id from <cases> or <rules>.
- `mergesInto`: the id of the stored rule it repeats, or null.

For each position: `topic` (a few words), `position` (one or two sentences) and `reason`, all in Swedish, and `caseIds`.
</fields>

<which_check>
- **code** when the fault is a fixed word or phrase that is wrong every time it occurs. The pattern is run as a JavaScript regular expression with the flags g, i and u, on the essay's own prose without quotations. It must match the words the editor objected to and must not match any passage marked `good`; it is tried on both before it is used. `\b` does not know å, ä and ö, so mark the edges of a word with `(?<![a-zåäö])` and `(?![a-zåäö])`. Include the inflected forms. No inline flags such as `(?i)`.
- **model** when a reader can recognise the fault but no fixed string can: a reference with two possible meanings, a paragraph that explains its own quotation.
- **guidance** when it can only be followed while writing, not checked afterwards: where to look for material, how to open this kind of essay.

If a pattern would also catch ordinary correct Swedish, choose model.
</which_check>

<examples>
The comments here are made up to show the difference between the cases.

- Comment on "Mer än en halv miljon människor levde i katastrofläge": »What was measured? Say it.«
  rule: "Skriv vad som har mätts och på vilken skala i stället för ett sammanfattande ord som »katastrofläge«."
  exceptions: "Ordet får stå i ett citat, eller när mätningen redan har förklarats i samma stycke."
  why: "Läsaren kan inte bedöma en uppgift utan att veta vad den mäter."
  kind: fact, scope: always, check: model, pattern: "".
- Comment on "sägs rakt ut": »never this phrase«.
  rule: "Skriv »öppet« eller säg saken direkt i stället för »rakt ut«."
  exceptions: "" · why: "Uttrycket betonar skribentens mod i stället för saken." · kind: swedish, scope: always, check: code
  pattern: "(?<![a-zåäö])rakt ut(?![a-zåäö])"
- Comment on a paragraph about one hadith: »this is the wrong narrator«. The text was corrected. It teaches nothing beyond this essay: no rule.
</examples>
