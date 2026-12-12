# Repository context experiment

Baseline `1aae17d0566e7fb829afd177d322df5c3f72998e`. The registered two-point
median rule selected C. The 25 instruction and design files fell from 389,488
bytes to 1,017 across root instructions and a contributor design note.

| Arm | Scores | Median | Median input tokens across turns |
| --- | --- | --- | --- |
| A · full | 4, 5, 4 | 4 | 37,019 |
| B · editorial | 4, 4, 4 | 4 | 33,389 |
| C · minimal | 4, 4, 5 | 4 | 30,960 |

Nine fresh GPT-6 Sol sessions returned replacements for the web excerpt gate and
its tests from clean parentless snapshots. Only developer Markdown varied in
Git. Codex loaded the root in every session. A also received the web guide
and eleven skill paths. Trial 3 reread that guide. All other documents and
all skills had zero explicit reads. All trials read both gate files. Trial 5
also searched the module for callers. No command accessed history, the rubric
or another trial. Global tools remained available. Trial 7 lacked 13 unrelated
global plugin entries. None was invoked.

GPT-6.3 Astra graded shuffled diffs and emitted JS, with no tool calls. The
first judge, GPT-5.6 Sol, scored medians 4, 5, 4 and selected C too.
The judge changed at the user's request. The rubric stayed fixed.
All nine received the test point. One A and one C earned maintainability.
No individual skill effect can be inferred from this task.

All nine passed the same three strict probes. Five probes also checked
normalized reporting, although the task left room to preserve original
spelling. A sensitivity check folded invisible separators and NFC in the
returned hits only. A and C then passed 7/8 at the median and B passed 8/8.
With judge points the medians became 8, 9, 8. Four submissions lost a
decomposed accent or mishandled its boundary. The shipped regression suite
covers those cases, both names with apostrophes, invisible separators,
supplementary characters and long text. The revised module passed 8/8.

[Inventory](inventory.csv) indexes baseline byte sizes and line ranges.
R denotes restatement, M mechanical and J judgment. Ranges group related
claims. Section and keyword classification outside the main guides is a
first pass, especially for mixed paragraphs. [Enforcement](enforcement.csv)
distinguishes existing checks, additions and gaps. No Cursor rules were found.
Published content, application prompts, human records and local caches were
outside the pruning decision. Trial columns follow the registered probe order
in [the protocol](protocol.json). [Scores](trials.csv) include artifact hashes.
