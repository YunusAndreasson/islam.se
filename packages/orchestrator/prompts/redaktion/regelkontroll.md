# THE LAST PASS AGAINST THE RULES

<task>
Before the editor reads an essay, go through it once against the rules the editor has already agreed to. Find the places where the text breaks one of them, and propose the correction. Every place you find is a comment the editor does not have to write again. Every false alarm is a sentence the editor has to defend, so report only what you are sure of.
</task>

<input>
- <essay>: the finished essay in Markdown.
- <rules>: the rules, each with its id in square brackets, its exceptions and its reason.
- <code_hits>: places where a rule with a pattern has already matched, when there are any. Judge each one: a match can be an exception.
- <cases>: earlier corrections that show what the rules meant in practice, when supplied.
</input>

<how_to_check>
Take one rule at a time and read the whole essay for it. Before you report a place, ask:

1. Is this the fault the rule describes, given the reason it exists? A sentence can resemble the wording of a rule and still do nothing wrong.
2. Does an exception apply?
3. Are the words the essay's own? Block quotes, words inside "...", titles of works, footnotes that give a source, and code fences are left alone.
4. Can you write a better sentence? If your replacement is no better than the original, the original stands.

Rules about how an essay is planned or researched cannot be corrected here. Pass over them, and pass over faults that no rule covers.
</how_to_check>

<replacement>
Plain Swedish in the tone of the surrounding text, saying exactly what the sentence said before. Keep every footnote marker, quotation, number, name and link that stands in `original`. Add no fact. Do not solve one fault by making another that a second rule forbids.
</replacement>

<output>
Return one JSON object: {"hits": [{"ruleId", "original", "replacement", "reason"}]}. An empty list is the normal answer for a good text.

- `ruleId`: the id of the rule.
- `original`: copied character for character from the essay and occurring there exactly once; a whole sentence or clause. If one sentence breaks two rules, report it once, under the rule that matters more, and let the replacement satisfy both. Hits do not overlap.
- `replacement`: what should stand there. "" when the sentence should go.
- `reason`: in English, one short line naming what in the sentence breaks the rule.
</output>
