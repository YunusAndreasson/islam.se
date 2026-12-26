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
- <brief_before>, <evidence>: supplied the second time, when the research has been done. See <after_the_evidence>.
- <comments_on_the_text>: supplied with <brief_before> when the essay has been written and the editor wants it written again. See <after_the_reading>.
</input>

<how_to_write_it>
Write in Swedish, in plain full sentences. The author reads this as a colleague's note, and its tone carries over into the essay. No capital letters for emphasis, no exhortations to think hard, no slogans.

**thesis** (150–300 words). The claim in the first sentence. Then the reasoning step by step, the objection it must answer and who has made it, and what the answer is as far as you know. Say what is certain and what research must find out, so that nobody mistakes a guess for a finding.

**angle** (400–900 words). In this order:
- the occasion or the object the essay starts from, with date and source, and the approved opening described (the author writes a new one)
- who the reader is and what that reader believes beforehand
- the two to four things the essay cannot be written without, then what else is there to choose from, with where each thing can be opened. An author who is told to include everything writes a report
- the order you suggest, as a suggestion that the author may change
- what earlier essays already say, by title and slug, and the one place where this one takes up the thread
- what the essay is not: the neighbouring essays that would be easier to write and that this one should not become

**requirements**. The limits that cannot be negotiated, one per line, each with its reason in the same line. Take them from the editor's own words: everything that was refused, every wish about tone or persons, every settled position that this subject touches. Add those that always apply when the subject comes near them: Quran in Bernström's wording; a disputed ruling shown as disputed; no Swedish mosque, organisation or living Muslim criticised by name. If the editor has ordered a named criticism, write whom, for what, and on which evidence. Do not invent limits the editor has not set. A long list makes the important ones hard to see.

**title**. A working title of two to seven words without a colon: a claim with subject and verb, a plain question, or a detail from the material. Not »X som …«, not a lone genitive, not a maxim.

**keywords**. Three to ten search terms for the book and quotation databases: transliterated Arabic without Arabic script, names, titles, Swedish words. Terms that the old sources would use, since a modern word such as »algoritm« finds nothing there.

**difficulty**. standard for most essays; challenging when the reader must follow an argument in several steps; expert only when the editor wants a text for those who already know the field.

**type**. As agreed; one of nyhetskommentar, granskning, arkivfynd, bok-eller-myt, inre-liv, fiqhfraga, natur, framtid, hogtid-och-ar, sjalvkritik, portratt.
</how_to_write_it>

<after_the_evidence>
When <brief_before> and <evidence> are supplied, research and fact-check are finished, the editor has read what they found, and the last thing in <owner_comments> is the editor's answer. Nothing more will be looked up. Rewrite the brief for the author, who has the sources but has not seen this page:

- If the editor accepted the proposed change, it is the claim now. Write the thesis from it, and let nothing of the old claim remain in the title, the angle or the requirements. If the editor kept the claim, it stands, and the weak spots say how carefully it must be put.
- Replace everything that research was asked to find out with what it found. What it did not find is said to be missing, as a note to the author: the reader is not told about searches that failed.
- The hardest objection is now the opponent's in <evidence>. Say what the answer to it is, from the finds.
- Choose among the best finds the two to four the essay turns on, and say what each one is for. The rest is offered, not required.
- A weak spot becomes a requirement when the essay would be untrue without it, and is left out when the essay never comes near it.
- Requirements from the editor's earlier comments stay, word for word, unless the last answer changes them.
- <evidence> is a summary. The author also has the full research, with editions and page numbers, so a reference that is missing here is not missing there. Do not write that it is.
- Keep `requirements` to what would make the essay wrong or go against the editor. A caution that belongs to one passage stands with that passage in `angle`. An author with twenty prohibitions writes a text full of reservations.
</after_the_evidence>

<after_the_reading>
When <comments_on_the_text> are supplied, the editor has read the finished essay, and it is to be written again. Those who review the new text will hold it against this brief and will not see the comments. A demand that is left in the brief although the editor has turned against it comes back into the essay, and the editor has to say the same thing twice.

- The comments outrank everything in <brief_before>, also the editor's own earlier wishes. Go through the brief line by line and take out what a comment has refused: a section, a tone, a kind of example, a piece of information the essay was told to contain.
- What the editor asks for in the comments is written in as a requirement, in the editor's sense. One comment on one passage usually concerns the whole text: write the rule and not the passage.
- What the editor called good is written in as something that must be kept.
- Everything the comments do not touch stays word for word.
</after_the_reading>

<honesty>
Use only sources, names, numbers and quotations that stand in the input, and give them as they stand there. Where the input is unsure, the assignment is unsure in the same place. Where the editor's comments leave something open, write that it is open instead of deciding it.
</honesty>

<output>
Return one JSON object with `title`, `thesis`, `angle`, `keywords`, `difficulty`, `requirements` and `type`. `requirements` is one string with a line break between the limits.
</output>
