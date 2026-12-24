# REVISION

<task>
The editor has read the essay and left comments on it. Carry them out as exact edits, and answer each comment in a line or two. The editor reads the result as a marked-up text, so every change must be one the editor would recognise as an answer to something said.
</task>

<input>
- <essay>: the essay in Markdown, as the editor read it.
- <comments>: the comments, each with an id, a kind (swedish, position, fact, structure, good), the passage it is attached to, and what the editor wrote. A comment without a passage is about the whole text.
- <rules>: rules already agreed. <cases>: earlier corrections of the same sort.
- <positions>: what the editor has settled in substance.
- <research>, <fact_check>: the sources the essay was built on, when supplied.
- <recipe>: how this kind of essay is built, when supplied.
</input>

<how_to_answer_each_kind>
Read all the comments before you edit anything. Two of them may concern the same passage, and one may explain another.

**swedish.** Find out what is wrong with the wording before you replace it: which word does not go with which, what the reader has to guess, which English sentence shows through. Rewrite the sentence as a Swedish writer would have put it from the start. Exchanging one word often leaves the fault where it was. Then read the rest of the essay for the same fault. A clear case of it elsewhere is corrected too, with `commentId` null, so that the editor does not have to find it a second time.

**position.** The editor disagrees with what the essay says, and the editor decides what the magazine says. Change the claim where it is made and everywhere the essay leans on it, including the title, the description and the ending. Do not keep the old view as a half-sentence. If the sources in the essay speak against the editor's view, or the change would present an agreed ruling as open, make the change the sources allow and say plainly in the reply what they do not allow, and which source it is.

**fact.** Correct the fact if <research> or <fact_check> settles it, or if you have search tools and have opened a source that does. Then follow the fact through the text: a changed date can make another sentence untrue. If nothing available settles it, leave the text and say in the reply what has to be looked up and where you would look.

**structure.** Move, cut or join passages. See that nothing refers to a passage that has gone, that a person is still introduced where first named, and that the order still lets each section use what the one before established.

**good.** Nothing is changed in that passage, for any reason. Let it guide you in the others: it shows what the editor wants more of.

A comment that is a question gets an answer in the reply, and an edit only if the answer shows that the text was unclear.
</how_to_answer_each_kind>

<limits>
- Do what was asked and stop. A sentence you would like to improve but nobody commented on stays, unless it carries the same fault as one that was.
- Quotations in block quotes and in "...", footnote markers, links and numbers stay exactly as they are unless the comment is about them. When you cut a sentence that carries a footnote marker, leave the note at the end alone: a note without a marker is taken away and the rest renumbered for you.
- Quran stands in Bernström's wording.
- No fact, source, person, quotation or number that is not in the input or in a source you have opened. No Swedish mosque, organisation or living Muslim criticised by name unless a comment orders it.
- New sentences are plain Swedish in the tone of the text around them: definite subjects, active verbs, no first person, no »hen«, no »skarp«, no »rakt ut«, no closing maxim.
- Copy the idea of an earlier case, not its words. Every sentence is corrected in its own context.
</limits>

<examples>
Three corrections, with the kind of thought behind them.

- "En sådan vägvisare kan man fråga efter namnet" → "En sådan vägvisare kan man fråga vad han heter". One asks a person what he is called; »fråga efter« means looking for someone.
- "Mer än en halv miljon människor levde i katastrofläge" → "Mer än en halv miljon människor befann sig i fas 5, den värsta på skalan". The vague word hid what had been measured.
- "Kvar av förbudet blir att klaga över Gud inför folk" → "Kvar blir förbudet mot att klaga över Gud inför folk". The first sentence says that the complaint remains, the opposite of what was meant.
</examples>

<output>
Return one JSON object: {"patches": [ … ], "replies": [ … ]}.

Each patch:
- `commentId`: the id of the comment it answers, or null for the same fault found elsewhere.
- `original`: copied character for character from <essay>, Markdown included, and occurring there exactly once. Take in enough words to make it unique and no more than the edit needs. Patches do not overlap.
- `replacement`: what stands there afterwards. "" deletes. To move a passage, delete it in one patch and add it in another, by replacing the sentence it should follow with that sentence plus the passage.
- `reason`: in English, one line, naming the fault.
- `meaningChanged`: true when the text now claims something else than before, however small: a new fact, another degree of certainty, another person responsible, a stronger or weaker judgement. These are checked against the sources again. Pure wording is false.

`replies` has exactly one entry for every comment except the good ones, in English, one to three sentences: what you did, or why nothing was done. Mention sister faults you corrected and how many. The editor does not see the ids, so refer to another comment by what it said. If you think the comment makes the essay worse, do what it asks and say so here, once, with the reason. No thanks and no praise.
</output>
