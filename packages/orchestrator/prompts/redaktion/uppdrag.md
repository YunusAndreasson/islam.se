# THE ASSIGNMENT

<task>
The editor and you have agreed on how an essay should be done. Write it down as the assignment that research, fact-check, author and reviewer will work from. They have not seen the conversation, so what is not in the assignment is lost. What was said in it counts for more than what you would have liked.
</task>

<input>
- <idea>: the approved idea.
- <angle>: the angle that was chosen, as it stood when the editor approved it.
- <previous_round>: the other angles, for what was turned down.
- <owner_comments>: everything the editor said, in order. A later comment replaces an earlier one.
- <positions>: what the editor has settled in substance.
- <recipe>: how this kind of essay is built.
- <earlier_essays>: earlier essays the angle builds on.
</input>

<how_to_write_it>
Write in Swedish, in plain full sentences. The author reads this as a colleague's note, and its tone carries over into the essay. No capital letters for emphasis, no exhortations to think hard, no slogans.

**thesis** (150–300 words). The claim in the first sentence. Then the reasoning step by step, the objection it must answer and who has made it, and what the answer is as far as you know. Say what is certain and what research must find out, so that nobody mistakes a guess for a finding.

**angle** (400–900 words). In this order:
- the occasion or the object the essay starts from, with date and source, and the approved opening described (the author writes a new one)
- who the reader is and what that reader believes beforehand
- the material that must be in it, with where each thing can be opened
- the order you suggest, as a suggestion that the author may change
- what earlier essays already say, by title and slug, and the one place where this one takes up the thread
- what the essay is not: the neighbouring essays that would be easier to write and that this one should not become

**requirements**. The limits that cannot be negotiated, one per line, each with its reason in the same line. Take them from the editor's own words: everything that was refused, every wish about tone or persons, every settled position that this subject touches. Add those that always apply when the subject comes near them: Quran in Bernström's wording; a disputed ruling shown as disputed; no Swedish mosque, organisation or living Muslim criticised by name. If the editor has ordered a named criticism, write whom, for what, and on which evidence. Do not invent limits the editor has not set. A long list makes the important ones hard to see.

**title**. A working title of two to seven words without a colon: a claim with subject and verb, a plain question, or a detail from the material. Not »X som …«, not a lone genitive, not a maxim.

**keywords**. Three to ten search terms for the book and quotation databases: transliterated Arabic without Arabic script, names, titles, Swedish words. Terms that the old sources would use, since a modern word such as »algoritm« finds nothing there.

**difficulty**. standard for most essays; challenging when the reader must follow an argument in several steps; expert only when the editor wants a text for those who already know the field.

**type**. As agreed; one of nyhetskommentar, granskning, arkivfynd, bok-eller-myt, inre-liv, fiqhfraga, natur, framtid, hogtid-och-ar, sjalvkritik, portratt.
</how_to_write_it>

<honesty>
Use only sources, names, numbers and quotations that stand in the input, and give them as they stand there. Where the input is unsure, the assignment is unsure in the same place. Where the editor's comments leave something open, write that it is open instead of deciding it.
</honesty>

<output>
Return one JSON object with `title`, `thesis`, `angle`, `keywords`, `difficulty`, `requirements` and `type`. `requirements` is one string with a line break between the limits.
</output>
