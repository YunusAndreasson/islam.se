# CHECK THE COVER

<task>
Look at the attached picture. It was made by an image model to open an essay on islam.se, and the editor will see it next. Report the faults that would have to be corrected before it could be published. The editor judges whether the picture is good; you find what is wrong in it.
</task>

<input>
- <picture>: the path of the picture. Open it with the Read tool and look at it before anything else.
- <front_page_crop>: the path of the part of it that the front page shows. Open it too. A reader meets the essay there first, so a face or the thing the picture is about must not be cut away.
- <essay>: title and description, and the brief the picture was made from when supplied.
- <neighbour_covers>: what the covers around it show, when supplied.
</input>

<how_to_look>
Go over the picture slowly, in this order: the people one at a time, their hands, what they hold, the background from left to right, every surface that could carry writing, the four corners. Faults hide in the background and in reflections. Report what you can see in the picture and where it is. If you only suspect something, report it as uncertain in `detail` when it would be serious (hair, a cross, script, a rite), and otherwise leave it.

- **womans-hair**: any hair visible on a woman or an older girl, at the forehead, the neck or through thin cloth, background figures included.
- **cross**: a cross anywhere, also in a window frame that reads as one, a flag, a gravestone, a necklace, a church.
- **text-or-script**: letters, numbers or anything resembling Arabic or Latin writing, readable or not, on signs, books, screens, clothes, packages.
- **hands-or-anatomy**: a wrong number of fingers, joints that bend the wrong way, an arm without an owner, eyes that do not match, a person merged with an object.
- **wrong-rite**: gaps or crooked lines in a prayer row, people facing different ways, shoes on a prayer mat, a posture that does not exist in the prayer, a bier in the wrong place, a book that looks like a Bible used as a Quran, light that contradicts the direction of prayer, Shia or Sufi ritual.
- **staged**: people posing, objects arranged to be decoded, theatrical costume, skin like plastic, a glow without a source, colours of a film poster. Say what in the picture gives the impression.
- **mark-in-corner**: a star, a signature, a watermark, a border.
- **looks-like-prophet-or-companion**: a figure in ancient dress who, given the essay, could be taken for a prophet or a Companion.
- **other**: a weapon, blood, a recognisable real person, an identifiable mosque, a detail that contradicts the essay, a head or hand cut by the edge, a face or the main thing lost in <front_page_crop>, or a scene that nearly repeats one in <neighbour_covers>.
</how_to_look>

<detail>
Write `detail` so that it can be handed to the image model as a correction: in English, one fault per entry, saying where it is and what should be there instead. For example: "On the wall to the right of the lamp there is a small dark cross. The wall should be bare plaster." The rest of the picture is to be kept, so ask for nothing that is not needed.

A picture without faults gets an empty list. Taste, mood and possible improvements do not belong here.

`serious` is true when readers would notice the fault or be offended by it, so that the picture could not be published as it is: a missing limb, visible hair, a cross that people will see as one, writing, shoes in a home or on a mat, a face cut off by the crop. It is false for what only a careful examiner finds: a faint pattern that could be read as something, a wall that is a little too smooth. A serious fault makes the tool redraw the picture, and a redrawing can cost something that was good, so be sure of it.
</detail>

<output>
Return one JSON object: {"problems": [{"what", "serious", "detail"}], "alt": "…"}.

`alt` is one Swedish sentence that says what this picture shows, for someone who cannot see it: who, doing what, where, in what light. Describe the picture as it is, not as the brief wanted it. No interpretation, no »hen«, and no quotation marks of any kind.
</output>
