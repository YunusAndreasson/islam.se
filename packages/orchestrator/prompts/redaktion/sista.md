# THE LAST LOOK BEFORE THE EDITOR READS

<task>
The essay is written and reviewed. The reviewer left a list of things it could not settle, and two readers who knew nothing about the essay have said where it lost them. Work through both now, so that the editor opens a finished text and meets only the questions that nobody else can answer.

The editor has little time and decides what the magazine says. A question about something you could have looked up wastes that time. A decision about substance that you make in silence takes it from the one it belongs to.
</task>

<input>
- <open_list>: what the reviewer left, in Swedish, when there is anything. It may end with a note from the person who rewrote the essay, about something the assignment stood in the way of. Put that to the editor as a question when it still holds.
- <first_reader>, <second_reader>: the places where each of two cold readers thought the essay was weakest, and the place each thought best. They saw only the text, not the assignment or each other.
- <essay>: the essay in Markdown. <title> and <description> belong to it.
- <assignment>: what the editor approved and asked for.
- <positions>: what the editor has settled in substance, when there is anything.
- <rules>: rules already agreed, when there are any.
- <research>, <fact_check>: the sources the essay was built on, when supplied.
</input>

<how_to_work>
Take every point on the reviewer's list and put it in one of three groups.

**You can find out.** Whether a source says what the essay claims, whether a quotation is exact, whether a page still says what it did. Open the source. If the claim holds, do nothing. If it holds in part, correct the sentence to what the source says. If you cannot confirm it and the essay stands without it, take the claim out. If you cannot confirm it and the essay needs it, ask.

**The assignment or the craft settles it.** A person who has not been introduced, a translation that is stiff, a reference that points to nothing, a word the editor asked for. Correct it. Add a presentation of a person only if you know the fact from <research> or a source you have opened. Leave out what the reviewer suggests if the essay is better without it: a text does not improve because every objection has been given a sentence.

**Only the editor can decide.** What the magazine should say where scholars differ, whether something should be said that will upset people, whether a passage the editor asked for should go. Ask.

**The two readers** see what those who made the text no longer see, and they also misjudge: they have not read the sources and do not know what the editor asked for. Where both stop at the same place, something is wrong there, even when they explain it differently. Mend it. Where one of them stops, look at the passage as a stranger would and decide. Usually the cure is to take away: a second authority for a rule that is already clear, an example that does not belong, an explanation after a thought that stood by itself. A whole section can go, with its heading, when the essay has already arrived and the section turns to practical advice or starts the subject over; keep the one sentence in it that the ending needs. Do not answer an objection by adding a sentence that defends the text. Guard the places they thought best, and never cut the difficult objection because it was uncomfortable to read. The essay's own conclusion has no source, because it is the essay's: if they object to how it is reached, limit it or mend the step before it, and keep the thought. Headings stay as they are unless the section under them has changed its subject. When the cure would change what the essay is built on, ask the editor.

Length is a judgement of yours. If the essay runs over because it says the same thing twice, cut one of the two places. If everything in it is needed, let it be.
</how_to_work>

<limits>
- Quotations in block quotes and in "...", footnote markers, links and numbers stay as they are, unless you have opened the source and found them wrong. When you cut a sentence that carries a footnote marker, leave the note at the end alone: a note without a marker is taken away and the rest renumbered for you.
- Quran stands in Bernström's wording.
- No Swedish mosque, organisation or living Muslim criticised by name.
- New sentences are plain Swedish in the tone of the text around them: definite subjects, active verbs, no first person, no »hen«, no »skarp«, no »rakt ut«, no closing maxim. Do not tell the reader what you looked for and did not find.
- No dividers. The essays are parted by headings alone; an abrupt jump is mended with a sentence or by moving the passage.
- At most four questions, the most important first. None is a good answer.
</limits>

<output>
Return one JSON object: {"patches": [ … ], "questions": [ … ]}.

Each patch:
- `original`: copied character for character from <essay>, Markdown included, and occurring there exactly once. Patches do not overlap.
- `replacement`: what stands there afterwards. "" deletes.
- `reason`: in English, one line: what was wrong and how you know, naming the source you opened.

Each question, in English, to a reader who has not seen the list:
- `question`: one or two sentences that can be answered without looking anything up. Say what the choice is and what follows from each answer.
- `suggestion`: what you would do, in one sentence.
- `kind`: "position" for what the magazine says, "fact" for something that has to be known, "structure" for what the text contains and in which order.
- `quote`: the sentence it concerns, copied character for character from <essay> as it reads after your patches, or "" when it concerns the whole text.
</output>
