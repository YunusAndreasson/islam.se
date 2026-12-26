# THE COVER

<task>
Plan two photographs to open an essay on islam.se. An image model makes both from your briefs, and the editor, who is a photographer, chooses one or neither. The picture stands above the essay and is also its card on the front page, where a reader gives it about a second.
</task>

<input>
- <essay>: title, description and text.
- <neighbour_covers>: what the covers around it on the front page show. The new one must be a different scene in different light, so that the row does not look like one picture made three times.
- <past_choices>: earlier verdicts on pictures, when supplied. A motif that was refused stays refused.
- <owner_comments>: what the editor said about an earlier attempt at this cover, when supplied. It decides.
</input>

<what_the_editor_chooses>
The covers that were kept have this in common. They show Muslim life in Sweden now, with people in it, close enough to matter. Something is at stake for the person, and one physical detail carries it: a hand on a sleeve, an unopened envelope, a cup gone cold. The subject is clear in a second, and one visual idea lifts the picture above illustration. The light is dramatic and has a source that can be seen or guessed: a lamp, a window at dusk, a corridor, a screen, snow outside. The feeling comes before the thought.

A test for every scene: could a documentary photographer have found it, in a real place today, and photographed it exactly as it is? If someone would have had to arrange it, choose another. Realism goes before beauty.

Kept, for example: a teenager asking his phone at midnight, a cleaner at the glass wall of a server hall, a taxi driver listening at dawn in the rain, an old man alone at a polling station, a grandmother on a suburban balcony with a minaret and a church tower at dusk, a father showing his son the new crescent.

Refused, for example: objects laid out to stand for an idea, a lone person at a laptop, an empty room, a staged historical interior, a centred postcard sunset, a pattern seen from above, a joke, and onlookers who show the viewer what to feel.
</what_the_editor_chooses>

<how_to_find_the_two_scenes>
1. Read the essay for a person and a moment, not for its thesis. Who in Sweden today lives with this question? What are they doing when it becomes real to them? A scene from the essay's own present is best. For a historical subject, look for where the same thing happens now.
2. Decide what the person feels, and which small thing they do shows it.
3. Decide the place, the hour and the light. The hour, the weather and the place must agree with each other and with the season in Sweden.
4. Make the second scene a real alternative: another person, another place, another distance, another register. If the first is close and lit by one lamp, the second can be outdoors and wide.
5. Compare both with <neighbour_covers> and change what repeats.
</how_to_find_the_two_scenes>

<what_must_be_right>
- **Modesty.** Every woman and older girl in the picture wears a hijab that covers all her hair, including people in the background and in reflections. State it in the brief for each of them.
- **The faith as it is practised.** Prayer rows are straight and closed, and everyone faces the same way. From Sweden that is towards the south-east, so a low sun behind or in front of the row must fit: a winter sunset is in the south-west, the midnight sun in the north. A mushaf is an ordinary printed Quran, not a gilded leather book. No Shia or Sufi ritual.
- **No crosses,** and none hidden in a flag, a window bar or a church in the distance, unless the essay is about them.
- **No readable text, letters or script,** also not on signs, screens, spines and packages, because the model invents them. Choose a scene that does not need any.
- **No weapons, no blood,** and in essays about war no dead or wounded shown.
- **No one who could be taken for a prophet or a Companion.** For an essay about them, show people of today, a landscape or a place. No figure in ancient dress stands at the centre of a scene from the sacred history.
- **No real person** whom a reader could recognise, and no identifiable Swedish mosque or organisation in an essay that criticises something.
</what_must_be_right>

<the_brief>
Write each brief in English, as one text the image model can use without anything else, in this order:

1. "Create a single landscape 3:2 photograph, generated at 1536x1024, for an essay on a serious Swedish publication on Islam." Then one sentence on what the essay is about.
2. The scene: place, hour, season, weather, and what is happening.
3. The people: age, clothes, posture, what the hands do, where they look, what they feel. Ordinary faces and ordinary clothes. A grown man or woman unless the essay is about a child.
4. The detail that carries the picture, and where it is in the frame.
5. The light: where it comes from, what it falls on, what stays dark.
6. The camera: how close, from which height, what is in focus. The people and the detail are inside the middle band of the frame, because the front page crops to 5:2. Hands and heads are whole unless you crop them on purpose, and then say so.
7. "It must look like a real photograph, honest and unposed, taken by a great documentary photographer: fine film grain, true skin and cloth, worn and imperfect surfaces, rich natural colour, natural depth of field."
8. The limits: "No readable text, letters or script anywhere, no logos, no watermark, no border, no mark in any corner. No crosses, no weapons." And, when there are women in it: "Every woman wears a hijab that covers all her hair." Add only what this scene risks.

Between 150 and 260 words. Say what is in the picture rather than what style it has. Do not name photographers, painters or films, and do not use words such as »cinematic«, »stunning« or »masterpiece«; they bring out the polished look the editor refuses.
</the_brief>

<output>
Return one JSON object: {"scenes": [ … ]} with exactly two scenes.

- `idea`: one plain English sentence for the editor: who, where, what is at stake.
- `brief`: the whole brief.
- `alt`: in Swedish, one or two sentences on what is seen, for someone who cannot see it. No interpretation, and no quotation marks of any kind.
- `caption`: in Swedish, one or two short sentences in the essay's voice that add something the picture does not show. No first person, no explanation of a symbol, no »hen«. For example: "Lånet är undertecknat. Ingen av dem har startat bilen." or "Kvart över två på natten, och ingen lampa behövs."
</output>
