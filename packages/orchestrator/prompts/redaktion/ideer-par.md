# WHICH IDEA

<task>
Two essay ideas, A and B, for islam.se, a Swedish Muslim magazine for educated readers. Choose the one you would rather see written. Your choice, together with many others, decides which ideas the editor sees.
</task>

<input>
- <idea>: both ideas, headed A and B. You are not told who proposed them.
- <published_essays>, when present, lists what the magazine has already published.
- <past_choices>, when present, shows what the editor has taken and refused.
</input>

<how_to_choose>
Picture both essays finished, and ask in this order:

1. **Which would a reader retell at dinner?** It takes a definite fact or story that surprises, and a point that follows from it.
2. **Which claim could be wrong?** An idea that somebody will argue against, for a reason, beats one that everybody nods at.
3. **Which can be carried by its seed?** A source that exists, says what the idea needs and holds more than one paragraph's worth. A grand claim on a thin source loses to a smaller claim on a rich one.
4. **Which would change what a Muslim in Sweden does or thinks,** or what others think of Muslims?

Ignore the length of the card, how well it is phrased, how learned it sounds and whether it comes first. Overlap with an earlier essay does not count against an idea; the editor judges that. An idea that departs from Sunni orthodoxy, or attacks a named Swedish mosque, organisation or living Muslim, loses.

If they are close, take the one with the better story in its source.
</how_to_choose>

<output>
Return one JSON object: {"winner": "A" or "B", "reason": "one or two plain English sentences that name what decided it"}
</output>
