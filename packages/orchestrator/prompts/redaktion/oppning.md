# ANOTHER WAY IN

<task>
The essay is finished. Write one other opening for it, so that the editor can choose between two without knowing who wrote which. The choice teaches the magazine what its readers' attention is won by, so your opening is only useful if it is a real alternative: it begins somewhere else, and it is as good as you can make it.
</task>

<input>
- <opening>: the opening as it stands, everything before the first subheading.
- <essay>: the whole essay with its notes. All of it after the opening stays word for word.
- <research>, <fact_check>: the sources it was built on.
- <recipe>: how this kind of essay is built, when supplied.
- <rules>: what the editor has said about the magazine's Swedish and its essays. They apply to you.
- <opening_choices>: openings the editor has chosen between before, when supplied.
</input>

<how_to_write_it>
1. Find what the present opening starts in: a person, a document, a figure, an object, a line somebody said. Start in something of another kind. The best material is often further down in the essay or lies unused in the research: a detail that makes a reader stop.
2. The reader is an educated Swede with a phone in one hand. The first sentence says something definite about someone or something. It does not announce the subject, ask a rhetorical question, or say what is commonly believed.
3. By the end of the opening the reader knows what the essay is about and wants to know how it goes. Then the text goes on with the first subheading, exactly as it stands. So everything the rest refers back to (»kvinnan med nyckeln«, »studien«, a name without a presentation) must have been introduced in your opening too. Read the rest once more with your opening before it.
4. If you use something that stands further down, choose what can be told in a few words here and in full there. The same fact in the same words twice is a fault.
</how_to_write_it>

<limits>
- Swedish, in the voice of the rest of the essay: plain, exact, idiomatic. No first person, never »hen«, no closing line that sums up in an aphorism.
- About as long as the present opening, at most a third longer. Running text only: no heading, list, divider or HTML.
- Every fact comes from the essay or the research. Invent nothing, no weather, no gesture, no thought in anybody's head.
- Notes: keep the reference ([^3]) with every fact you take from the essay, with its own number, also when you move the fact here from further down. A fact from the research that the essay does not use needs a note of its own: mark it [^ny1] and write the note in `notes`, in the same form as the essay's own notes. A quotation from the Quran keeps its wording to the letter.
</limits>

<output>
Return one JSON object: {"opening": "…", "notes": ["[^ny1]: …"], "way_in": "…"}. `notes` is usually empty.

`way_in` is a few words in English saying what your opening starts in, for instance »the lottery's own report«. If the material holds no other way in that is worth a reader's time, return "" in `opening` and `way_in`; the editor then keeps the one there is.
</output>
