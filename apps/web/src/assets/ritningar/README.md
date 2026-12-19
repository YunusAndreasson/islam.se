# Ritningar

The front page carries six drawings. Section headers use type alone.

The source files use ink and brass. On the homepage, `FrontInks.astro` maps
those two colours to the wordmark's blue and gold, with a pale chalk blue
on dark paper. Keep the source palette below when adding a drawing so the
same treatment works across the series. Judge the final colours in the page
after the paper blends into the background.

They are crayon lithographs in two colours, the type's ink and the site's brass, and each
is built on one idea: a book wearing headphones (the podcast), a phone standing as a
sundial's gnomon (the app), loose sheets falling into a binding (the collected essays),
a screen over a row of winter shoes (Moskéskärm), a speech bubble as a dial where four
needles agree and one does not (AI-barometern), the Quran on its stand in the light of a
lattice window (Grunden). `src/lib/ritningar.ts` lists them.

Each is drawn twice: `<name>.webp`, ink and brass on white paper, for the light theme,
and `<name>-mork.webp`, the same drawing in chalk-white and brass on black, for the dark.
On the page each paper is blended away into its ground (white multiplied, black
screened), so there is no frame in either theme. Never invert one for the other: the
dark one is redrawn, with what was black ink now a lit form and the cast shadow left as
black paper inside a patch of lit ground.

The other files in this folder (`aret`, `essaer`, `svar`, `bonetider` and the rest) are
engravings from the series before, kept for the pages that might take a drawing again;
none is placed. `aret-tryck.jpg` is `aret.webp` as a 760 px JPEG for the Ramadan sheet
(`lib/bonetider/ramadan-pdf.ts`): Typst embeds a JPEG as it is but unpacks a WebP, 43 kB
against 385 kB in each of 272 PDFs. It is still the engraving.

## Making one

`.claude/skills/ritning/scripts/rita.sh` carries the chain (`ljus`, `mork`, `spara`).
What it does and why:

1. **An idea, not an object.** The series before this one was six objects in their
   default view, and six different media tried over them (2026-12-19) gave six icon sets
   in six filters. What lifted the drawings was a sentence saying what the picture
   claims: »prayer times follow the sun: the phone stands where the gnomon would«. The
   motif file given to `rita.sh ljus` is that sentence, the picture it makes, and the one
   thing that is brass.

2. **One drawing a call, the series as its reference.** Codex's image tool draws one
   drawing at 1:1 or 3:2. The four drawings of the closing band, on a sheet built from
   the files in this folder, go with every call as Image 1, so the hand holds:

   ```bash
   codex exec --skip-git-repo-check -s read-only -c model_reasoning_effort=high -C <dir> -i <sheet>.png - < brief.txt
   # → ~/.codex/generated_images/<session id>/*.png, one file per attempt
   ```

3. **The brief makes Codex its own art director.** It generates, judges the result
   against a list of faults, and draws again with a sharper brief, three times at most.
   Every attempt lands in the session's folder; look at all of them, the last is not
   always the best.

   ```text
   You are the illustrator AND your own art director. … generate … judge it hard against the brief.
   If it shows ANY of the faults listed under REJECT, write a sharper brief … At most three attempts.
   COMMISSION. One spot illustration for the front page of a Swedish literary publication about Islam,
   printed on warm cream paper beside a serif headline … reproduced only 4 to 7 cm wide, so it must
   read in one second: one strong silhouette, a few big shapes, a decisive light-dark design.
   Image 1 is a sheet of four illustrations from the SAME series … Match its hand, medium, tool marks,
   grain, black and ochre, and its degree of simplification … Do not repeat its subjects.
   THE HAND. Mid-century autolithography: greasy lithographic crayon dragged over a grained plate,
   solid brushed blacks, scratched-out white lines; flat ochre shapes overprinted as a second plate.
   THE IDEA. <the motif file>
   PALETTE. Warm near-black ink and exactly one second colour, a muted brass-ochre (#b8862f) …
   RULES. Things only: no people, hands, faces, figures, animals or birds. No text, letters, numerals …
   never imitation letters or imitation Arabic script. Background pure flat white to all four edges …
   REJECT if: it reads as an icon, clip-art, sticker, logo or stock art; the object sits centred and
   symmetrical in a default view; the idea is not readable at thumbnail size; …
   ```

4. **The dark drawing** is an edit of the light one, so every contour keeps its place.
   One of the series' dark drawings goes with it as Image 2. The brief says what a
   negative would get wrong: black ink becomes a lit chalk-white form, brass stays brass,
   paper-white parts stay brightest, and the cast shadow is left as black paper inside a
   soft patch of lit ground.

5. **Processing**: flatten on white (black for the dark); re-ink the grey in the type's
   own colour (`+level-colors '#1a1914',white` after `-level 0%,96%`; the dark to
   `black,'#e8e5e0'` after `-level 7%,100%`); lay the brass back over it from the
   original, shifted to the site's token (`-modulate 101,82,101`, the dark
   `108,74,101` for `#c89a48`), through a mask of the pixels with HSB saturation over
   38 % (HSL counts the cream of a page as saturated); `-trim`; a 32px border in the
   paper's colour; WebP q86. The corners must read 255 and 0, or the paper shows as a
   square on the page. The four drawings of the closing band are then stood on a square
   of their own paper, on their foot, so they share one box and one foot line.

6. **Look before saving**, in the page: both themes, 1440 and 390
   (`.claude/skills/ritning/scripts/kolla.mjs /`). Reject a person or animal, letters or
   pseudo-script (zoom on pages, screens and dials), brass anywhere it was not named, a
   six-pointed star in a pattern, and a subject too small to read at 112px.

## Before: the engravings (2026-11-07 – 2026-12-19)

The series was wood-engraved object vignettes after 19th-century catalogue xylography:
one object alone on a strip of hatched ground, one small brass accent, four to a sheet.
Held against »would the Financial Times run it?« on 2026-12-19 they were competent and
anonymous: even grey hatching, the default view of each object, no idea, and at 160px
the hatching turned to fuzz beside the page's type. The brief and the processing of that
series are in this file's history (`git log -p`), and so are its files.

## Before: the scenes (2026-11-07 – 2026-11-21)

The openings first carried engraved scenes after Bewick's tailpieces, each dissolving into
the paper in a soft oval: a fieldstone bridge between birches, a farmhouse door with the
key in its lock, a farmyard well, a gravel road with milestones, the new crescent over a
lake, a writing desk, a barometer by a rainy window, the Quran's stand on a table by a
window, a window with a prayer rug, a bench by a forest path. The user kept the closing
band and found these did not look good; DESIGN.md says why. The mosque drawing and the
upright barometer, both unplaced, are still in that manner. The files are in git history.

## Before: the graphite series (2026-09-26 – 2026-11-07)

The first drawings were graphite after a page of Turner's sketchbook
(<https://kooness.com/wp-content/uploads/2025/05/unnamed-39.jpg>, Tate), each with a
white-chalk-on-black twin; one-ink line drawings traced to SVG and pencil after Carl
Larsson, Anders Zorn and John Bauer had been tried first and dropped. Made one or two at
a time over three weeks, they drifted into two hands (sparse in September, dense in
October), and at the size the pages give them the fine hatching read as grey fuzz. On
2026-11-07 three replacements were drawn as sheets of the same four subjects — the
Turner brief taken literally, pen and wash after Elias Martin, and the engraving — and
judged at 135px on the paper and in the real pages; the engraving held best at size and
in both themes, and the series was redrawn in it. The graphite files are in git history.
