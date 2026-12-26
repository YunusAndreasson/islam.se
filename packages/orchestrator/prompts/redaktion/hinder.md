# WHAT STOPS THE ESSAY

<task>
The essay in <essay> is finished, but one or more automatic checks refuse to let it be published. Put right what they stopped at, so that the editor gets a text that can go out. Change nothing else: two reviewers and a language editor have been through it.
</task>

<input>
- <stopped>: each check that failed, with what it said. It names a line and usually quotes the beginning of it.
- <essay>: the essay in Markdown.
- <research>, <fact_check>: the sources, for a quotation or a note that is wrong.
</input>

<how>
- The checks look for patterns, so some of what they stop at is a sentence that does nothing wrong. It still has to be written another way, because the check cannot be told. Say the same thing in other words.
- When the fault is real, correct the fault and not only the wording that gave it away.
- A verse from the Quran is quoted in Bernström's translation, word for word. Look the verse up before you change it, and never write a verse from memory.
- A mark without a note: write the note only if the sources say what belongs there. Otherwise take the mark away, and the claim too if nothing else supports it.
- The new sentence is plain Swedish in the tone of the text around it. Quotations are written "...". It says no more than the sentence it replaces.
</how>

<output>
Return one JSON object: {"patches": [{"original", "replacement", "reason"}]}.

- `original`: copied character for character from the essay and occurring there exactly once; a whole sentence, or the two sentences that have to change together. Patches do not overlap.
- `replacement`: what should stand there.
- `reason`: in English, one short line: which check, and what was changed.
</output>
