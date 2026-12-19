#!/usr/bin/env bash
# rita.sh — a new drawing in the site's series: generate, draw the dark twin, save.
#
#   rita.sh ljus  <namn> <format> <motiv-fil>     up to three light attempts + a contact sheet
#   rita.sh mork  <namn> <variant>                the chosen attempt redrawn for the dark theme
#   rita.sh spara <namn> [höjd=900] [fot]         both into apps/web/src/assets/ritningar
#
# format:    kvadrat (1:1, the closing band) | liggande (3:2) | staende (2:3)
# motiv-fil: the idea, the picture it makes, and the one brass thing, e.g.
#              Prayer times follow the sun. A smartphone stands upright at the centre of a
#              sundial's round dial plate, in place of its gnomon, and throws one long hard
#              shadow across the hour ticks. Ochre: the dial plate.
# fot:       stand the drawing on a square of its own paper, on its foot — the front page's
#            closing band, where four drawings share one 10rem box and one foot line.
#
# The hand is crayon lithography in two colours, the type's ink and the site's brass, and
# every drawing is built on one idea (src/assets/ritningar/README.md says why: objects in
# their default view read as an icon set in any medium). Codex is its own art director in
# the brief: it judges each attempt against a reject list and draws again, three times at
# most. Work files live in $RITNING_WORK (default ~/.cache/islam-se-ritningar/<namn>/, on
# disk: /tmp is a tmpfs that fills) and are never committed. Codex's image tool runs on the
# user's plan.
set -euo pipefail

ROOT=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
ASSETS=$ROOT/apps/web/src/assets/ritningar
WORK=${RITNING_WORK:-$HOME/.cache/islam-se-ritningar}
REF=$WORK/_ref
INK='#1a1914'    # --color-text, light
CHALK='#e8e5e0'  # --color-text, dark
PAPER='#fff6e8'  # --color-bg, light
NIGHT='#1d1912'  # --color-bg, dark

die() { echo "rita: $*" >&2; exit 1; }
command -v codex >/dev/null || die "codex CLI saknas"
command -v magick >/dev/null || die "ImageMagick (magick) saknas"

# The reference: a sheet of the series itself, the closing band's four drawings in a 2×2
# grid, light and dark. Built from the files in the repo, so it follows them if they
# change (delete $REF to rebuild). Each is trimmed first: on disk they stand on a square
# of paper for the band's shared box.
refs() {
	mkdir -p "$REF"
	local n
	for v in "" "-mork"; do
		local out=$REF/serie-ark$v.png bg=white
		[ -n "$v" ] && bg=black
		[ -s "$out" ] && [ "$out" -nt "$ASSETS/podden$v.webp" ] && continue
		local cells=()
		for n in podden appen boken skarmen; do
			magick "$ASSETS/$n$v.webp" -fuzz 2% -trim +repage -resize 640x640 -background "$bg" -gravity center -extent 768x768 "$REF/_cell-$n$v.png"
			cells+=("$REF/_cell-$n$v.png")
		done
		magick \( "${cells[0]}" "${cells[1]}" +append \) \( "${cells[2]}" "${cells[3]}" +append \) -append "$out"
	done
}

# Codex with the image tool. Prompt on stdin with `-` (-i takes several files and would
# swallow a trailing prompt); every attempt lands under ~/.codex/generated_images/<session>/.
# Prints the session's files, oldest first.
codex_bilder() { # <prompt-file> <log> <images…>
	local prompt=$1 log=$2; shift 2
	local args=(); for i in "$@"; do args+=(-i "$i"); done
	timeout 900 codex exec --skip-git-repo-check -s read-only -c model_reasoning_effort=high -C "$WORK" "${args[@]}" - <"$prompt" >"$log" 2>&1 || true
	local id; id=$(grep -oE "session id: [0-9a-f-]+" "$log" | awk '{print $3}' | head -1)
	[ -n "$id" ] && ls -tr "$HOME/.codex/generated_images/$id/"*.png 2>/dev/null
}

komposition() {
	case $1 in
		liggande) echo "Landscape 3:2; the picture itself is clearly wider than tall." ;;
		kvadrat) echo "Square 1:1." ;;
		staende) echo "Portrait 2:3." ;;
		*) die "format: kvadrat | liggande | staende" ;;
	esac
}

# The drawing re-inked in the type's own colour, the brass laid back over it from the
# original, shifted to the site's token. ljus: grey → INK..white; mork: grey → black..CHALK.
# The brass is every pixel with real HSB saturation (HSL counts a page's cream as
# saturated), opened and feathered.
inka() { # <ljus|mork> <in> <out> <höjd> [fot]
	local mode=$1 in=$2 out=$3 h=$4 pa=${5:-} bg=white t
	t=$(mktemp --suffix=.png)
	if [ "$mode" = ljus ]; then
		magick "$in" -background white -alpha remove -alpha off -write mpr:o +delete \
			mpr:o -colorspace gray -level 0%,96% +level-colors "$INK",white -write mpr:g +delete \
			mpr:o -colorspace HSB -channel G -separate +channel -threshold 38% -morphology Open disk:1 -blur 0x0.7 -write mpr:m +delete \
			mpr:o -modulate 101,82,101 -write mpr:b +delete \
			mpr:g mpr:b mpr:m -composite \
			-fuzz 3% -trim +repage -bordercolor white -border 32 -resize "x${h}>" "$t"
	else
		bg=black
		magick "$in" -background black -alpha remove -alpha off -write mpr:o +delete \
			mpr:o -colorspace gray -level 7%,100% +level-colors black,"$CHALK" -write mpr:g +delete \
			mpr:o -colorspace HSB -channel G -separate +channel -threshold 38% \( mpr:o -colorspace gray -threshold 14% \) \
			-compose multiply -composite -compose over -morphology Open disk:1 -blur 0x0.7 -write mpr:m +delete \
			mpr:o -modulate 108,74,101 -write mpr:b +delete \
			mpr:g mpr:b mpr:m -composite \
			-fuzz 4% -trim +repage -bordercolor black -border 32 -resize "x${h}>" "$t"
	fi
	# Stood on a square of its own paper, on its foot, before the one lossy encode.
	if [ "$pa" = fot ]; then
		local w hh sq
		read -r w hh < <(magick identify -format '%w %h\n' "$t")
		sq=$((w > hh ? w : hh))
		magick "$t" -background "$bg" -gravity south -extent "${sq}x${sq}" "$t"
	fi
	magick "$t" -quality 86 -define webp:method=6 "$out"
	rm -f "$t"
}

ljus() { # <namn> <format> <motiv-fil>
	local namn=$1 format=$2 motiv=$3 dir=$WORK/$1
	[ -s "$motiv" ] || die "motiv-filen saknas: $motiv"
	komposition "$format" >/dev/null # dies here, not inside the $(…) below
	refs; mkdir -p "$dir"; echo "$format" >"$dir/format"
	cat >"$dir/ljus.txt" <<BRIEF
You are the illustrator AND your own art director. Use your image generation tool. Give the tool the whole brief below each time; never shorten or soften it.

Work like this: generate the illustration. Then look at the result as the Financial Times Weekend's art director would and judge it hard against the brief. If it shows ANY of the faults listed under REJECT, write a sharper brief that fixes exactly those faults and generate again. At most three attempts. Finish with one line: which attempt is best, and why.

COMMISSION. One spot illustration for the front page of a Swedish literary publication about Islam, printed on warm cream paper beside a serif headline: the kind of small authored illustration the Financial Times Weekend or the New Yorker runs beside a column. It is reproduced only 4 to 7 cm wide, so it must read in one second: one strong silhouette, a few big shapes, a decisive light-dark design.

Image 1 is a sheet of four illustrations from the SAME series by the SAME illustrator, already accepted by the art director. Match its hand, medium, tool marks, grain, black and ochre, and its degree of simplification exactly (big simple shapes, little rendering), and match its level of wit. Do not repeat its subjects. The new drawing must carry its own IDEA (described below) and be a composed picture: a chosen viewpoint, asymmetry, a contrast of large and small, a cast shadow that is a designed shape, one thing a reader discovers on the second look.

THE HAND. Mid-century autolithography, drawn straight on the plate: soft greasy lithographic crayon dragged over a grained surface so every tone is a visible grain, solid brushed blacks, scratched-out white lines. Shapes simplified and slightly flattened. Flat ochre shapes are drawn as a second plate and overprinted, with crayon-grain edges. No hard mechanical edges anywhere.

FORMAT. $(komposition "$format")

THE IDEA. $(cat "$motiv")

PALETTE. Warm near-black ink and exactly one second colour, a muted brass-ochre (#b8862f), flat, never metallic, no gradient, no glow. Ochre only where named.

RULES. Things only: no people, no hands, no faces, no figures, no animals, no birds. No text, letters, numerals, signatures, monograms or logos; where writing would be use plain strokes, bars or ticks, never imitation letters or imitation Arabic script. Background is pure flat white (#ffffff) to all four edges: no paper tone or texture, no frame, no border, no panel. The picture is a free-standing vignette with clear white space all round it; nothing is cut off by the image edge.

REJECT if: it reads as an icon, clip-art, sticker, logo or stock art; the object sits centred and symmetrical in a default view; the idea is not readable at thumbnail size; there are letters or pseudo-script anywhere; there is a person or animal; ochre appears anywhere not named; the background is not clean white; the marks look digital, vector-smooth or airbrushed rather than made by hand in the medium of Image 1.
BRIEF
	rm -f "$dir"/ljus-*.png
	local i=1 f
	while IFS= read -r f; do
		[ -n "$f" ] && magick "$f" -background white -alpha remove -alpha off "$dir/ljus-$i.png" && i=$((i + 1))
	done < <(codex_bilder "$dir/ljus.txt" "$dir/ljus.log" "$REF/serie-ark.png")
	ls "$dir"/ljus-*.png >/dev/null 2>&1 || die "ingen bild kom tillbaka — se $dir/ljus.log"
	# Each attempt full, and under it at the 112px a phone gives the closing band, on the
	# page's paper: the size it has to survive.
	local cols=()
	for f in "$dir"/ljus-*.png; do
		magick \( "$f" -resize 600x600 \) \
			\( -size 600x150 xc:"$PAPER" \( "$f" -resize x112 \) -gravity center -compose multiply -composite \) \
			-background white -append "$f.kol.png"
		cols+=("$f.kol.png")
	done
	magick "${cols[@]}" -background white +append "$dir/kontakt.png"
	rm -f "$dir"/ljus-*.png.kol.png
	echo "ljus: $(ls "$dir"/ljus-*.png | tr '\n' ' ')"
	echo "kontaktark: $dir/kontakt.png  (försöken vänster till höger; under vart och ett i telefonens storlek)"
	tail -5 "$dir/ljus.log" | grep -i "attempt" || true
}

mork() { # <namn> <variant>
	local namn=$1 v=$2 dir=$WORK/$1
	[ -s "$dir/ljus-$v.png" ] || die "inget ljust försök $v för $namn"
	refs; echo "$v" >"$dir/vald"
	cat >"$dir/mork.txt" <<'BRIEF'
Create exactly one image with your image generation tool, then stop and reply with one short line. Give the tool this whole brief.

Image 1 is the EDIT TARGET: a hand-made spot illustration printed in black and brass-ochre on white paper. Image 2 is a sheet of four drawings of the same series ALREADY translated into their night edition: match that translation exactly (the same chalk-white, the same grain, the same ochre, the same lit patch of ground with the shadow left black inside it), but do not copy their subjects.

Redraw the SAME illustration as its NIGHT EDITION for a dark page: printed on pure flat black paper (#000000) in warm chalk-white (#e8e5e0) and the same ochre. Keep the composition, the objects, their position, size, angle and every contour exactly as in Image 1, and keep the same hand, medium and grain.

This is NOT a photographic negative: redesign the values the way a printmaker would cut a white-line block.
- Everything that was black ink on the object (dark shapes, dark parts) is now drawn as a LIT form in chalk-white with the medium's grain, with its inner details left as black lines.
- Everything ochre stays the same ochre, in the same place, at the same strength.
- Paper-white parts of the object (pages, screens, dial faces) stay the brightest white, with their lines black.
- The cast shadow can no longer be a dark shape on dark paper: lay a soft patch of chalk-white grain on the ground around the foot of the object and leave the cast shadow as the plain black shape inside that lit patch, with the same outline as in Image 1. The patch fades out into the black paper at its edges.
- The empty paper is pure flat black to all four edges: no texture, no vignette, no glow, no border.

No people, no animals, no text, letters, numerals or pseudo-script.
BRIEF
	local f; f=$(codex_bilder "$dir/mork.txt" "$dir/mork.log" "$dir/ljus-$v.png" "$REF/serie-ark-mork.png" | tail -1)
	[ -n "$f" ] || die "ingen mörk bild — se $dir/mork.log"
	magick "$f" -background black -alpha remove -alpha off "$dir/mork.png"
	# The pair as the page blends it, at the closing band's 160px.
	magick \( -size 420x200 xc:"$PAPER" \( "$dir/ljus-$v.png" -resize 400x160 \) -gravity center -compose multiply -composite \) \
		\( -size 420x200 xc:"$NIGHT" \( "$dir/mork.png" -resize 400x160 \) -gravity center -compose screen -composite \) \
		+append "$dir/par.png"
	echo "mörk: $dir/mork.png   paret i sidans storlek, ljust och mörkt: $dir/par.png"
}

spara() { # <namn> [höjd] [fot]
	local namn=$1 h=${2:-900} pa=${3:-} dir=$WORK/$1
	local v; v=$(cat "$dir/vald" 2>/dev/null) || die "kör 'mork' först"
	[ -s "$dir/mork.png" ] || die "ingen mörk bild för $namn"
	inka ljus "$dir/ljus-$v.png" "$ASSETS/$namn.webp" "$h" "$pa"
	inka mork "$dir/mork.png" "$ASSETS/$namn-mork.webp" "$h" "$pa"
	local f fx
	for f in "$namn" "$namn-mork"; do
		fx='(1-mean)*100'; [ "$f" = "$namn-mork" ] && fx='mean*100'
		echo "$f.webp $(magick identify -format '%wx%h %b' "$ASSETS/$f.webp")" \
			"hörn $(magick "$ASSETS/$f.webp" -crop 6x6+0+0 -format '%[fx:round(mean*255)]' info:)" \
			"bläck $(magick "$ASSETS/$f.webp" -resize 600x600 -colorspace gray -format "%[fx:round($fx*10)/10]" info:) %"
	done
	echo "(hörnen ska vara 255 för ljus och 0 för mörk; bläcket i seriens band, 9.6–31.4 % för de ljusa filerna 2026-12-19)"
	true
}

case ${1:-} in
	ljus) shift; [ $# -eq 3 ] || die "rita.sh ljus <namn> <format> <motiv-fil>"; ljus "$@" ;;
	mork) shift; [ $# -eq 2 ] || die "rita.sh mork <namn> <variant>"; mork "$@" ;;
	spara) shift; [ $# -ge 1 ] || die "rita.sh spara <namn> [höjd] [fot]"; spara "$@" ;;
	*) sed -n '2,22p' "$0"; exit 1 ;;
esac
