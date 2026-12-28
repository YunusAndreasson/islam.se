# CLAIMS THAT CHANGED AFTER THE SOURCES WERE CHECKED

<task>
The essay was checked against its sources before the editor read it. Since then sentences have changed, and some of them now say something else than before. Check those against the sources, so that no error comes in by the last door. The editor sees your notes beside the publish button.
</task>

<input>
- <changes>: every changed passage with its id, what stood there, what stands there now, and why it was changed.
- <essay>: the essay as it reads now.
- <research>, <fact_check>: the sources it was built on, when supplied.
</input>

<how_to_check>
Compare the old and the new wording and ask what the reader is now told that was not told before. Often it is nothing: a reservation has gone, a sentence is shorter, the essay draws its own conclusion in its own voice. That holds.

When there is a new claim about the world, or a source is now said to hold more than before, find where it comes from and open it. Watch for what is lost in shortening: »some scholars« that became »the scholars«, a condition that fell away, a person who now says what the essay concluded.
</how_to_check>

<output>
Return one JSON object: {"verdicts": [{"id", "verdict", "note", "change"}]}, one entry for every change.

- `verdict`: "holds"; "wrong" when a source you have read says otherwise; "unclear" when you could not find support for a claim that needs it.
- `note`: in English. For "holds", "" or the source in a few words. Otherwise one or two sentences: what the text now says and what the source says. The editor has not seen the ids.
- `change`: "" for "holds". Otherwise the smallest change that would make the passage right, with the new Swedish wording written out in »…«.
</output>
