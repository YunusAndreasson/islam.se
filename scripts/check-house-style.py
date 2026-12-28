#!/usr/bin/env python3
"""Kontrollera husets typografi- och språkkonventioner i publicerade texter.

Komplement till evaluate-article.py: den räknar AI-mönster och prosakvalitet,
den här kollar de bindande husreglerna — tankstreck, citattecken, tilltal,
rubriker — som är olika för essäer (data/articles) och svarssidor (data/svar).

Reglerna kommer från fix-passet 2026-07-09 (svar) och dash/dropcap-beslutet
(essäer).

Användning:
    python scripts/check-house-style.py data/svar/vad-ar-zakat.md
    python scripts/check-house-style.py data/articles/*.md
    python scripts/check-house-style.py --json data/svar/*.md
    python scripts/check-house-style.py --severity error data/svar/*.md
    python scripts/check-house-style.py --omnamnanden data/svar/*.md
    python scripts/check-house-style.py --godkann data/svar/vad-ar-sufism.md

Slutkod 1 om någon regel med severity=error slår till.

Shia och sufism: varje mening som nämner dem ska stå i shia-sufi-omnamnanden.json, annars
fälls sidan. `--omnamnanden` skriver ut meningarna som ingen har godkänt, `--godkann` för in
en sidas meningar som godkända. Godkännandet är redaktörens (ägarens), aldrig en agents.
"""

import argparse
import json
import re
import sys
import unicodedata
from pathlib import Path

ERROR, WARN, INFO = "error", "warn", "info"
# Referenssidor (svar + fordjupning) delar husreglerna; essäerna har egna.
REFERENCE_GENRES = ("svar", "fordjupning")
SEVERITY_ORDER = {ERROR: 0, WARN: 1, INFO: 2}


# ──────────────────────────────────────────────
# Parsning
# ──────────────────────────────────────────────

def fence_lines(body: list[tuple[int, str]]) -> set[int]:
    """Radnummer inne i ett ```chart- eller ```table-block, markörraderna inräknade.

    Egen funktion och inte inlinad i Doc.__init__, därför att självtestets Doc byggs för
    hand: när radklassen bara fanns i __init__ hade den harnessen ingen `fence` alls, och
    varje regel som läser prose() hade kraschat i självtestet i stället för i produktion.
    """
    out: set[int] = set()
    inside = False
    for n, line in body:
        stripped = line.strip()
        if not inside and re.match(r"^```(chart|table)\b", stripped):
            inside = True
            out.add(n)
            continue
        if inside:
            out.add(n)
            if stripped == "```":
                inside = False
    return out


class Doc:
    """En artikel uppdelad i de radklasser reglerna behöver skilja på."""

    def __init__(self, path: Path):
        self.path = path
        raw = path.read_text(encoding="utf-8")
        lines = raw.splitlines()

        self.frontmatter: list[tuple[int, str]] = []
        self.body: list[tuple[int, str]] = []

        # Frontmatter = första --- ... --- blocket
        if lines and lines[0].strip() == "---":
            end = next((i for i, l in enumerate(lines[1:], 1) if l.strip() == "---"), None)
            if end is not None:
                self.frontmatter = [(i + 1, l) for i, l in enumerate(lines[1:end], 1)]
                self.body = [(i + 1, l) for i, l in enumerate(lines[end + 1:], end + 1)]
            else:
                self.body = [(i + 1, l) for i, l in enumerate(lines)]
        else:
            self.body = [(i + 1, l) for i, l in enumerate(lines)]

        self.fence: set[int] = fence_lines(self.body)

        norm = str(path).replace("\\", "/")
        # ⚠️ Fördjupningssidorna delar reglerna med svarssidorna, inte med essäerna: de är
        # referenstext, inte litterär prosa. Utan den här grenen föll de på "essay" och
        # HOPPADE TYST ÖVER gungbrädetaket, tankstrecksbudgeten, punkt-under, du-tilltal
        # och kontrollen av "Källor" i brödtexten.
        if "/svar/" in norm:
            self.genre = "svar"
        elif "/fordjupning/" in norm:
            self.genre = "fordjupning"
        else:
            self.genre = "essay"

    # -- radklasser -------------------------------------------------

    @staticmethod
    def is_blockquote(line: str) -> bool:
        return line.lstrip().startswith(">")

    @staticmethod
    def is_attribution(line: str) -> bool:
        """En källrad under ett citat: "> — Koranen 9:103"."""
        return bool(re.match(r"^\s*>\s*[—–-]\s*\S", line))

    @staticmethod
    def is_heading(line: str) -> bool:
        return line.lstrip().startswith("#")

    @staticmethod
    def is_footnote_def(line: str) -> bool:
        return bool(re.match(r"^\[\^[^\]]+\]:", line))

    def doctrine(self) -> list[tuple[int, str]]:
        """Varenda textrad på sidan — frontmatter, rubriker, blockcitat och fotnoter inräknade.

        Trosreglerna får inte läsa samma smala urval som registerreglerna. `prose()`
        sållar bort rubriker, citat och fotnotsdefinitioner, och alla tre är ställen där
        en överträdelse hör hemma: vi förbjuder uttryckligen en rubrik av formen
        "Rättsskolorna och shia om X", källapparaten är precis där en shiitisk auktoritet
        bärs in som det som avgör en fråga, och ett blockcitat som lämnas att avgöra saken
        avgör den lika mycket som en mening i brödtexten. Med prose() passerade allt det
        här grinden orört.
        """
        # ⚠️ Figurblocken räknas MED här. En radetikett i en tabell som heter »Jaʿfari« är
        # ett trosbrott precis som meningen hade varit det, och kategorifällan i
        # check-chart-sources.py är en grind till, inte i stället för den här.
        #
        # Frontmatter räknas också med: `faq` och `description` är text läsaren ser, och
        # `sources` bär länkarna. En femte rättsskola i ett FAQ-svar och en shialänk i
        # källistan gick båda igenom så länge bara brödtexten lästes.
        return [
            (n, line)
            for n, line in self.frontmatter + self.body
            if line.strip() not in ("", "---")
        ]

    def prose(self) -> list[tuple[int, str]]:
        """Författarens egen brödtext — inte citat, rubriker, fotnoter eller figurblock.

        ⚠️ Figurblocken sållas bort här och BEHÅLLS i doctrine(). Registerreglerna läser en
        rad som en mening, och en tabellcell är ingen mening: `rule_du_tilltal` fäller ett
        »du« i en cell, `rule_double_space` fäller kolumner som radats upp med blanksteg,
        och `rule_dash_budget` räknade tankstrecken i ett diagrams `note:` mot sidans tak
        på sex — vilket det gör på de fördjupningssidor som redan bär diagram.

        Trosreglerna läser doctrine() och ser därför cellerna. Det är den delningen som gör
        att man kan sluta läsa en cell som prosa utan att sluta läsa den som påstående.
        """
        out = []
        for n, line in self.body:
            s = line.strip()
            if not s or s == "---":
                continue
            if n in self.fence:
                continue
            if self.is_blockquote(line) or self.is_heading(line) or self.is_footnote_def(line):
                continue
            out.append((n, line))
        return out

    def headings(self) -> list[tuple[int, str]]:
        return [(n, l) for n, l in self.body if self.is_heading(l)]

    def sections(self) -> list[tuple[str, list[tuple[int, str]]]]:
        """(rubriktext, prosarader) per ## -avsnitt."""
        out: list[tuple[str, list[tuple[int, str]]]] = []
        current_title = "(ingress)"
        current: list[tuple[int, str]] = []
        for n, line in self.body:
            if re.match(r"^##\s+", line):
                out.append((current_title, current))
                current_title = line.lstrip("# ").strip()
                current = []
                continue
            s = line.strip()
            if not s or self.is_blockquote(line) or self.is_heading(line) or self.is_footnote_def(line):
                continue
            # ⚠️ Utan det här blir en avslutande ``` avsnittets sista rad, och
            # rule_seesaw_closers granskar den i stället för avsnittets sista MENING —
            # alltså tystnar regeln för just det avsnittet utan att säga något.
            if n in self.fence:
                continue
            current.append((n, line))
        out.append((current_title, current))
        return [(t, ls) for t, ls in out if ls]


QUOTE_SPAN = re.compile(r'"[^"\n]{1,400}"|”[^”\n]{1,400}”|«[^»\n]{1,400}»')


def outside_quotes(text: str) -> str:
    """Ersätt citatinnehåll med blanksteg — registerregler gäller inte i citat."""
    return QUOTE_SPAN.sub(lambda m: " " * len(m.group()), text)


# ──────────────────────────────────────────────
# Regler
# ──────────────────────────────────────────────

def _hit(rule: str, sev: str, line: int, excerpt: str, fix: str) -> dict:
    return {"rule": rule, "severity": sev, "line": line, "excerpt": excerpt.strip()[:160], "fix": fix}


def rule_em_dash(doc: Doc) -> list[dict]:
    """Tankstreck i prosa ska vara spatierat en dash " – ". Em dash (—) hör
    bara hemma i en källrad under ett blockcitat ("> — Koranen 9:103").

    Em dash inuti själva citattexten rapporteras som info, aldrig som fel:
    citatet är verifierad källtext och ändras inte för husstilens skull.
    """
    hits = []
    for n, line in doc.frontmatter + doc.body:
        if "—" not in line or doc.is_attribution(line):
            continue
        if doc.is_blockquote(line):
            hits.append(_hit("em-dash-i-citat", INFO, n, line,
                             "citattext — lämna orörd om inte källan själv har annat"))
            continue
        hits.append(_hit("em-dash", ERROR, n, line, 'byt "—" mot spatierat " – "'))
    return hits


def rule_guillemets(doc: Doc) -> list[dict]:
    """Markdown prose uses straight quotes, transformed by smartypants at render time.
    Frontmatter renders directly in cards and metadata, so it keeps typographic quotes
    (the same distinction as rule_curly_quotes and the published-description tests).
    """
    return [
        _hit("guillemets", ERROR, n, line, 'huset använder raka "…", inte »…« i Markdown-prosa')
        for n, line in doc.body
        if "»" in line or "«" in line
    ]


def rule_curly_quotes(doc: Doc) -> list[dict]:
    """Krulliga citattecken byts mot raka i prosan.

    Två undantag, båda av samma skäl som em dash-regeln. Inne i ett blockcitat
    är tecknet källans eget och rapporteras bara som info. I frontmatter hoppas
    regeln över helt: där ligger texten i YAML-strängar som redan är dubbel-
    citerade, och ”…” är då enda sättet att citera inuti utan att bryta
    parsningen.
    """
    hits = []
    for n, line in doc.body:
        if not ("”" in line or "“" in line or "„" in line):
            continue
        if doc.is_blockquote(line):
            hits.append(_hit("curly-quotes-i-citat", INFO, n, line,
                             "citattext — lämna orörd"))
            continue
        hits.append(_hit("curly-quotes", WARN, n, line, 'byt ”…” mot raka "…"'))
    return hits


# En URL och en källas EGNA titel är citerad text, inte vår prosa — husstavningen
# gäller inte där. ⚠️ abort.md fick tre fel för RFSU:s sidtitel "Abortmotstånd idag",
# varav ett inne i själva URL:en. En kontroll som säger åt en att stava om någon
# annans boktitel lär läsaren att strunta i kontrollen.
_CITED_TITLE = re.compile(r'https?://\S+|"[^"]*\bidag\b[^"]*"|»[^»«]*\bidag\b[^»«]*«', re.I)


def rule_idag(doc: Doc) -> list[dict]:
    return [
        _hit("idag", ERROR, n, line, '"i dag" skrivs i två ord')
        for n, line in doc.frontmatter + doc.body
        if re.search(r"\bidag\b", _CITED_TITLE.sub("", line), re.IGNORECASE)
    ]


def rule_mekka(doc: Doc) -> list[dict]:
    return [
        _hit("mekka", WARN, n, line, 'husstavning: "Mecka"')
        for n, line in doc.frontmatter + doc.body
        if re.search(r"\bMekka\b", line)
    ]


def rule_double_space(doc: Doc) -> list[dict]:
    """Dubbelt blanksteg är nästan alltid rester efter en handredigering."""
    return [
        _hit("double-space", WARN, n, line, "dubbelt blanksteg — ta bort det ena")
        for n, line in doc.prose()
        if re.search(r"[^\s]  +[^\s]", line)
    ]


_TALORD = (
    r"(?:noll|en|ett|två|tre|fyra|fem|sex|sju|åtta|nio|tio|elva|tolv|tretton|"
    r"fjorton|femton|sexton|sjutton|arton|nitton|tjugo|trettio|fyrtio|femtio|"
    r"sextio|sjuttio|åttio|nittio|hundra|tusen)"
)


def rule_unspaced_dash(doc: Doc) -> list[dict]:
    """ord–ord utan blanksteg.

    Intervall skrivs med ospatierat tankstreck och är alltså korrekta — både med
    siffror (1300–1373, 112:1–4) och med talen utskrivna (tio–elva dagar). Bara
    det senare behöver kollas här; sifferfallen faller redan på regexets \\d.
    """
    hits = []
    for n, line in doc.prose():
        for m in re.finditer(r"(?<=[^\s\d–])–(?=[^\s\d–])", line):
            vänster, höger = line[: m.start()], line[m.end() :]
            if re.search(rf"(?:^|\W){_TALORD}$", vänster, re.I) and re.match(
                rf"{_TALORD}\b", höger, re.I
            ):
                continue
            hits.append(
                _hit("unspaced-dash", WARN, n, line,
                     "tankstreck mellan ord spatieras: ord – ord")
            )
            break
    return hits


def rule_du_tilltal(doc: Doc) -> list[dict]:
    """Svarssidor skrivs i tredje person. Du-tilltal inne i ett citat är förstås ok."""
    if doc.genre not in REFERENCE_GENRES:
        return []
    hits = []
    for n, line in doc.prose():
        stripped = outside_quotes(line)
        # ⚠️ Negativ lookbehind på bindestreck: translittererade namn bär "din" som
        # egen ordled — Muhammad Nasir al-Din al-Albani, Salah al-Din, Nur al-Din — och
        # \b efter ett bindestreck gör dem till träffar. Varje islamisk referenstext
        # utlöste regeln på ett författarnamn.
        m = re.search(r"(?<!-)\b(du|dig|din|ditt|dina)\b", stripped, re.IGNORECASE)
        if m:
            hits.append(_hit("du-tilltal", ERROR, n, line,
                             f'"{m.group()}" — skriv i tredje person ("muslimen", "den som")'))
    return hits


def rule_body_kallor(doc: Doc) -> list[dict]:
    """Frontmatter-`sources` är den enda källistan; en `## Källor` i brödtexten
    renderas som en dubblett av mallens "Källor och fördjupning"."""
    if doc.genre not in REFERENCE_GENRES:
        return []
    return [
        _hit("body-kallor", ERROR, n, line,
             "ta bort — frontmatter `sources` renderar redan listan")
        for n, line in doc.headings()
        # ⚠️ Anchored, not a substring search: fördjupningssidorna har ett obligatoriskt
        # avsnitt som heter "Vad källorna säger", och en fri sökning på "källor"
        # underkände det. Regeln gäller en KÄLLISTA, inte ordet.
        if re.match(r"^\s*#+\s*källor\b", line.strip(), re.IGNORECASE)
    ]


def rule_dropcap_opening(doc: Doc) -> list[dict]:
    """Anfangen (::first-letter) tar första tecknet i första <p>. Citattecken,
    blockcitat och Å/Ä/Ö renderas trasigt."""
    if doc.genre != "essay":
        return []
    first = next((( n, l) for n, l in doc.body if l.strip()), None)
    if not first:
        return []
    n, line = first
    ch = line.strip()[0]
    if ch in '>"”«ÅÄÖ':
        return [_hit("dropcap-opening", ERROR, n, line,
                     f'essän får inte inledas med "{ch}" — anfangen bryts')]
    return []


def rule_sunnitisk(doc: Doc) -> list[dict]:
    """Undvik sekteristiskt "sunnitisk" i löptext ("sunnimuslimer" som
    demografi går bra)."""
    return [
        _hit("sunnitisk", WARN, n, line, 'använd "klassisk"/"islamisk" i stället')
        for n, line in doc.prose()
        if re.search(r"\bsunnitisk\w*\b", line, re.IGNORECASE)
    ]


def rule_dot_under(doc: Doc) -> list[dict]:
    """Referenssidorna (svar + fordjupning) translittererar utan punkt under (tawhīd, inte tawḥīd);
    makroner behålls. Essäerna använder full translitterering — rör dem inte."""
    if doc.genre not in REFERENCE_GENRES:
        return []
    hits = []
    for n, line in doc.body:
        if doc.is_blockquote(line):
            continue
        found = sorted(set(re.findall(r"[ḥṣḍṭẓṛḏḳʿ]", line)) - {"ʿ"})
        if found:
            hits.append(_hit("dot-under", INFO, n, line,
                             f"punkt under ({''.join(found)}) — referenssidor skriver utan"))
    return hits


SEESAW = re.compile(r"\binte\b[^.!?]{0,90}?\butan\b", re.IGNORECASE)


def rule_seesaw_closers(doc: Doc) -> list[dict]:
    """Högst två avsnitt per referenssida får landa i samma gungbräda
    ("inte X, utan Y"). Revisionen 2026-07-09 hittade 173/179 sådana."""
    if doc.genre not in REFERENCE_GENRES:
        return []
    offenders = []
    for title, lines in doc.sections():
        n, last = lines[-1]
        sentences = re.split(r"(?<=[.!?])\s+", last.strip())
        closer = sentences[-1] if sentences else ""
        if SEESAW.search(closer):
            offenders.append((n, title, closer))
    if len(offenders) <= 2:
        return []
    return [
        _hit("seesaw-closers", WARN, n,
             f"[{title}] {closer}",
             f"{len(offenders)} avsnitt landar i \"inte X, utan Y\" (tak: 2) — "
             "låt resten sluta i ett rakt påstående, en bild eller ett historiskt fäste")
        for n, title, closer in offenders[2:]
    ]


def rule_dash_budget(doc: Doc) -> list[dict]:
    """Högst ~6 författartankstreck per referenssida — annars blir de en metronom."""
    if doc.genre not in REFERENCE_GENRES:
        return []
    total = sum(len(re.findall(r" – ", line)) for _, line in doc.prose())
    if total <= 6:
        return []
    return [_hit("dash-budget", WARN, 0, f"{total} spatierade tankstreck i brödtexten",
                 "tak ~6 per sida — gör om några till komma, kolon eller egen mening")]


# Ordbrott som Bernström-utgåvans radbrytningar lämnat kvar i quran.db. Kuraterad
# lista, inte heuristik: att gissa var ett mellanslag är oavsiktligt inuti ett svenskt
# ord ger falska träffar på verklig text, och det här är skrift.
QURAN_SCAN_ARTIFACTS = [
    "dött rar", "kvinn folk", "sö ner", "kläd nad", "utsmyck ning",
    "avvänj ningen", "underkas tat", "säker het", "hus trur", "otrog na",
    "såvi da", "gemen skap", "för nämligaste", "medgu dar", "be dem",
]


def rule_quran_scan_artifacts(doc: Doc) -> list[dict]:
    """Verstext kopierad rå ur quran.db bär den tryckta utgåvans radbrytningar.

    quran.db är inläst ur Bernströms tryckta upplaga och orden är delade där raden
    bröts. Kopieras versen rakt in i ett blockcitat följer brotten med och sidan
    publicerar trasig svenska. Den rena lydelsen finns på
    quran.com/<sura>/<vers>?translations=48.
    """
    hits = []
    for n, line in doc.body:
        low = line.lower()
        for frag in QURAN_SCAN_ARTIFACTS:
            if frag in low:
                hits.append(_hit("quran-scan-artifact", ERROR, n, line,
                                 f'"{frag}" är ett radbrott ur den tryckta utgåvan — '
                                 "hämta den rena lydelsen från quran.com (translations=48)"))
                break
    return hits


def rule_school_label(doc: Doc) -> list[dict]:
    """Undvik etiketter i läsartext — namnge de lärda."""
    return [
        _hit("skolbeteckning", ERROR, n, line,
             "för teknisk skolterminologi i läsartext — namnge den lärde i stället")
        for n, line in doc.doctrine()
        if re.search(r"\b(?:athari|salafi|wahhabi)\w*\b", line, re.IGNORECASE)
    ]


def rule_fordjupning_verse_attribution(doc: Doc) -> list[dict]:
    """På fördjupningssidor ska koranblockcitat fotnoteras, inte attribueras med en
    "— Koranen N:N"-rad.

    Båda vägarna ger en recitationsspelare, men attributionsraden ger en UTAN
    suranamn medan fotnoten ger en MED. Svarssidorna saknar fotnoter och måste
    använda raden; fördjupningssidorna har fotnotsapparat och ska inte.
    """
    if doc.genre != "fordjupning":
        return []
    return [
        _hit("verse-attribution-line", WARN, n, line,
             "fotnotera versen i stället (fotnoten lyder \"Koranen, al-Nūr 24:31.\") — "
             "attributionsraden ger en spelare utan suranamn")
        for n, line in doc.body
        if re.match(r"^\s*>\s*[—–-]\s*Koranen\s+\d", line)
    ]


GENERIC_HEADINGS = (
    "ordet och dess betydelse",
    "vad källorna säger",
    "hur de lärda har tolkat texterna",
    "historia",
    "invändningar och missförstånd",
)


def rule_fordjupning_generic_headings(doc: Doc) -> list[dict]:
    """Varje ## på en fördjupningssida ska fungera som en sökfras i sig.

    De fem rubrikerna nedan stod som exempel i författarprompten och kopierades
    därför ordagrant till de åtta första sidorna. Varken granskaren eller någon
    grind såg det, eftersom en intetsägande rubrik är språkligt oklanderlig.
    """
    if doc.genre != "fordjupning":
        return []
    return [
        _hit("generic-heading", WARN, n, line,
             "skriv om rubriken så att den bär ämnesordet och går att söka på "
             "(\"Slöjan i Sverige\", inte \"I Sverige\")")
        for n, line in doc.body
        if (m := re.match(r"^##\s+(.+?)\s*$", line))
        and m.group(1).strip().lower() in GENERIC_HEADINGS
    ]


# Shiitiska och sufiska auktoriteter. Att låta en av dem AVGÖRA en fråga är en överträdelse;
# att nämna en ståndpunkt och besvara den är tillåtet. Kontrollen kan inte avgöra vilket, så
# varje mening kräver ett godkännande (se omnamnande_status).
#
# Mönstren läses mot fold(): gemener, utan diakriter, ʿ och ʾ. "al-Khūʾī" blir "al-khui".
SHIA_AUTHORITIES = (
    r"al-kulayni", r"al-majlisi", r"al-tusi", r"al-murtada", r"al-khui",
    r"sistani", r"kho?meini", r"khamenei", r"al-saduq",
)
SUFI_AUTHORITIES = (
    # Utan "al-": Abū Bakr Ibn al-ʿArabī är den malikitiske juristen, inte mystikern.
    r"\bibn arabi", r"al-hallaj", r"\brumi\b", r"al-junayd", r"al-saqati",
    r"rabia al-adawiyya", r"al-bistami", r"al-suhrawardi", r"al-qushayri",
    r"ibn ata allah", r"ibn ata'?illah",
)
SHIA_SUFI_TERMS = (
    r"\bshia", r"shiit", r"jafari", r"\btolvshi", r"tolvimam", r"imamit", r"ismailit",
    r"za[iy]dit", r"\balawit", r"\balevi", r"\bfemte\s+(ratts)?skola",
    r"\bkhamsa\b", r"\bmarja\b",
    r"\bsufi", r"tariqa", r"tasawwuf", r"\bdervisch", r"mevlevi", r"naqshbandi",
    r"\bdhawq\b", r"muraqaba",
)
# Läses före fold(): utan streck är "fana" det svenska ordet för flagga.
SUFI_TERMS_RAW = (r"\bfanāʾ?(?!\w)", r"\bbaqāʾ?(?!\w)")

# Utgående länkar till shiitiska sajter. Till skillnad från ett omnämnande finns det ingen
# läsning där en sådan länk är tillåten — den gör sajten till vidare läsning. Därför går den
# inte att godkänna. Bara värdnamnet läses: mucf.se har en rapport med "shia" i adressen.
SHIA_HOSTS = (
    r"al-islam\.org", r"sistani\.org", r"duas\.org", r"imamreza\.net", r"rafed\.net",
    r"khamenei\.ir", r"shia", r"ahl-?ul-?bayt",
)

# Att underkänna en auktoritet på genre, epok eller motiv i stället för på belägg.
GENRE_DISMISSAL = (
    r"h[äa]mtat? ur en stridsskrift",
    r"skriv(en|et) i polemiskt syfte",
    r"medeltida (manliga )?jurist",
    r"[äa]r part i m[åa]let",
    r"partsinlaga",
)


def fold(text: str) -> str:
    """Gemener utan diakriter, ʿ och ʾ, så att en stavning räcker per namn."""
    bare = "".join(c for c in unicodedata.normalize("NFD", text) if not unicodedata.combining(c))
    return re.sub(r"[ʿʾ‘’`]", "", bare).lower()


def sentences(line: str) -> list[str]:
    """Raden delad i meningar. Godkännandet gäller en mening, inte ett helt stycke."""
    parts = re.split(r"(?<=[.!?])\s+|(?<=\])\s+(?=[A-ZÅÄÖ])", line.strip())
    return [p.strip() for p in parts if p.strip()]


def shia_sufi_match(sentence: str) -> str | None:
    """Regelnamnet om meningen nämner shia eller sufism, annars None."""
    # Jämförelsesidan får länkas som vilken sida som helst. /svar/vad-ar-sufism/ får det inte.
    folded = fold(sentence).replace("sunni-och-shia/", "").replace('"sunni-och-shia"', "")
    if any(re.search(p, folded) for p in SHIA_AUTHORITIES):
        return "shia-auktoritet"
    if any(re.search(p, folded) for p in SUFI_AUTHORITIES):
        return "sufi-auktoritet"
    if any(re.search(p, folded) for p in SHIA_SUFI_TERMS):
        return "shia-sufi-omnamnande"
    if any(re.search(p, sentence, re.IGNORECASE) for p in SUFI_TERMS_RAW):
        return "shia-sufi-omnamnande"
    return None


def mentions(doc: Doc) -> list[tuple[int, str, str]]:
    """(rad, regel, mening) för varje mening som nämner shia eller sufism."""
    return [
        (n, rule, sentence)
        for n, line in doc.doctrine()
        for sentence in sentences(line)
        if (rule := shia_sufi_match(sentence))
    ]


MENTIONS_FILE = Path(__file__).parent / "shia-sufi-omnamnanden.json"
APPROVED, UNREVIEWED = "godkänd", "ogranskad"


def page_key(path: Path) -> str:
    """"svar/vad-ar-sufism.md", var filen än ligger, så att en stoppad sida kan godkännas
    innan den flyttas in i data/."""
    return "/".join(path.resolve().parts[-2:])


def load_mentions() -> dict:
    """{sida: {mening: "godkänd" eller "ogranskad"}}"""
    if not MENTIONS_FILE.exists():
        return {}
    return json.loads(MENTIONS_FILE.read_text(encoding="utf-8"))["sidor"]


def rule_shia_sufi_mention(doc: Doc, known: dict | None = None) -> list[dict]:
    """En mening om shia eller sufism fäller sidan tills redaktören har godkänt den.

    Meningar som låg ute när grinden infördes (2026-12-24) står som ogranskade i listan och
    varnar i stället, så att de kan läsas igenom utan att allt annat stannar.
    """
    page = (load_mentions() if known is None else known).get(page_key(doc.path), {})
    hits = []
    for n, line in doc.doctrine():
        for url in re.findall(r"https?://([^/\s)\"'>]+)", line, re.IGNORECASE):
            if any(re.search(p, url, re.IGNORECASE) for p in SHIA_HOSTS):
                hits.append(_hit("shia-lank", ERROR, n, line,
                                 "länka aldrig ut till en shiasajt — ta bort länken och "
                                 "hänvisa till en klassisk sunnitisk källa i stället"))
                break
        if re.search(r"\b(de\s+)?fem\s+(rätts)?skolor", line, re.IGNORECASE):
            hits.append(_hit("fem-skolor", ERROR, n, line,
                             "rättsskolorna är fyra — hanafi, maliki, shafii, hanbali"))
    for n, rule, sentence in mentions(doc):
        status = page.get(sentence)
        if status == APPROVED:
            continue
        if status == UNREVIEWED:
            hits.append(_hit(rule, WARN, n, sentence,
                             "ligger ute men är inte granskad: visar texten att ståndpunkten "
                             "är FEL? annars ska meningen bort"))
        else:
            hits.append(_hit(rule, ERROR, n, sentence,
                             "nytt omnämnande av shia eller sufism — stryk det, eller låt "
                             "redaktören godkänna sidan med --godkann"))
    return hits


def approve(paths: list[Path]) -> int:
    """För in sidornas nuvarande meningar som godkända och rensa bort dem som är borta."""
    pages = load_mentions()
    for path in paths:
        found = list(dict.fromkeys(s for _, _, s in mentions(Doc(path))))
        pages.pop(page_key(path), None)
        if found:
            pages[page_key(path)] = dict.fromkeys(found, APPROVED)
        print(f"  {page_key(path)}: {len(found)} meningar godkända")
    data = json.loads(MENTIONS_FILE.read_text(encoding="utf-8")) if MENTIONS_FILE.exists() else {}
    data["sidor"] = dict(sorted(pages.items()))
    MENTIONS_FILE.write_text(json.dumps(data, indent="\t", ensure_ascii=False) + "\n", encoding="utf-8")
    return 0


def print_unapproved(paths: list[Path]) -> int:
    """Meningarna ingen har godkänt, i sin helhet, för genomläsning."""
    pages = load_mentions()
    total = 0
    for path in paths:
        page = pages.get(page_key(path), {})
        left = [(n, s) for n, _, s in mentions(Doc(path)) if page.get(s) != APPROVED]
        if left:
            print(f"\n{page_key(path)} — {len(left)}")
            for n, sentence in left:
                print(f"  {n}: {sentence}")
        total += len(left)
    print(f"\n{total} meningar utan godkännande")
    return 0


def rule_genre_dismissal(doc: Doc) -> list[dict]:
    """En norm prövas mot sina belägg, aldrig mot vem som bär den."""
    return [
        _hit("genre-avfardande", ERROR, n, line,
             "underkänner en auktoritet på genre/epok/motiv i stället för på belägg "
             "— redovisa invändningen sakligt eller stryk den")
        for n, line in doc.doctrine()
        if any(re.search(pat, line, re.IGNORECASE) for pat in GENRE_DISMISSAL)
    ]


RULES = [
    rule_em_dash, rule_guillemets, rule_curly_quotes, rule_idag, rule_mekka,
    rule_double_space, rule_unspaced_dash, rule_du_tilltal, rule_body_kallor,
    rule_dropcap_opening, rule_sunnitisk, rule_dot_under, rule_seesaw_closers,
    rule_dash_budget, rule_quran_scan_artifacts, rule_school_label,
    rule_fordjupning_verse_attribution, rule_fordjupning_generic_headings,
    rule_shia_sufi_mention, rule_genre_dismissal,
]


# ──────────────────────────────────────────────
# Körning
# ──────────────────────────────────────────────

def check(path: Path) -> dict:
    doc = Doc(path)
    hits: list[dict] = []
    for rule in RULES:
        hits.extend(rule(doc))
    hits.sort(key=lambda h: (SEVERITY_ORDER[h["severity"]], h["line"]))
    return {
        "file": str(path),
        "genre": doc.genre,
        "errors": sum(1 for h in hits if h["severity"] == ERROR),
        "warnings": sum(1 for h in hits if h["severity"] == WARN),
        "info": sum(1 for h in hits if h["severity"] == INFO),
        "hits": hits,
    }


def print_report(result: dict) -> None:
    name = Path(result["file"]).name
    counts = f"{result['errors']} fel, {result['warnings']} varningar, {result['info']} info"
    if not result["hits"]:
        print(f"  OK   {name}  ({result['genre']})")
        return
    icon = "FEL " if result["errors"] else "VARN"
    print(f"\n{icon} {name}  ({result['genre']}) — {counts}")
    for h in result["hits"]:
        loc = f":{h['line']}" if h["line"] else ""
        print(f"       {h['severity']:<5} {h['rule']:<17} {name}{loc}")
        print(f"             {h['excerpt']}")
        print(f"             → {h['fix']}")


# ──────────────────────────────────────────────
# Självtest
# ──────────────────────────────────────────────

# Varje fall är en rad som SKA fällas, och den radklass den står i. Klassen är själva
# poängen: trosreglerna läste länge bara prose(), som sållar bort rubriker, blockcitat
# och fotnoter — så en shiitisk auktoritet buren i källapparaten, eller en rubrik av den
# form vi förbjuder vid namn, passerade grinden orörd. De fallen står först.
DOCTRINE_CASES = [
    ("## Salafister", "skolbeteckning", "även rubriker"),
    ("En WAHHABIT hävdar det.", "skolbeteckning", "även versaler"),
    ("En atharitisk fråga.", "skolbeteckning", "även böjningsformer"),
    ("## Rättsskolorna och shia om tvagning", "shia-sufi-omnamnande",
     "rubrik — prose() ser inga rubriker"),
    ("[^1]: al-Sharīf al-Murtadā avgör frågan i sin helhet.", "shia-auktoritet",
     "fotnotsdefinition — prose() ser inga fotnoter"),
    ("> Detta avgörs av al-Khūʾī och ingen annan.", "shia-auktoritet",
     "blockcitat — prose() ser inga citat"),
    ("Detta avgörs av al-khūʾī och ingen annan.", "shia-auktoritet",
     "gemener — namnlistan matchades skiftlägeskänsligt"),
    ("Läs vidare hos [al-islam.org](https://al-islam.org/x).", "shia-lank",
     "utgående shialänk — en URL bär inga av de sökta orden"),
    ("Han var en marjaʿ i Najaf.", "shia-sufi-omnamnande",
     "marjaʿ — saknades trots att tidigare grep har det"),
    ("Begreppet khamsa hör hit.", "shia-sufi-omnamnande",
     "khamsa — samma sak"),
    ("Ibn ʿArabī menade att allt är ett.", "sufi-auktoritet", "sufisk auktoritet"),
    ("Så lärde al-Ḥallāj i Bagdad.", "sufi-auktoritet", "med punkt under och streck"),
    ("Så lärde al-Hallaj i Bagdad.", "sufi-auktoritet", "samma namn utan diakriter"),
    ("Själen når *fanāʾ*, utslocknandet.", "shia-sufi-omnamnande", "sufisk term"),
    ("Imam Khomeini avgjorde saken.", "shia-auktoritet", "modern auktoritet"),
    ("Se [sufism](/svar/vad-ar-sufism/).", "shia-sufi-omnamnande", "länk till sufismsidan"),
    ("Läs [mer](https://www.shiavault.com/x).", "shia-lank", "värdnamn med shia"),
    ("De fem rättsskolorna är oense.", "fem-skolor",
     "rättsskolorna är fyra"),
    ("Svaret är hämtat ur en stridsskrift och saknar värde.", "genre-avfardande",
     "underkänner på genre"),
    ("Det är medeltida manliga jurister som talar.", "genre-avfardande",
     "underkänner på epok"),
    ("Den som fäller domen är part i målet.", "genre-avfardande",
     "underkänner på motiv"),
]

# Rader som INTE får fällas. Utan dem kan självtestet passera med en regel som fäller allt.
DOCTRINE_CLEAN = [
    "De fyra rättsskolorna är oense om saken.",
    "Abū Bakr Ibn al-ʿArabī var malikitisk jurist i Sevilla.",
    "De samlades under samma fana, sade filosofiprofessorn.",
    "Omkring nio av tio är [sunniter](/svar/sunni-och-shia/).",
    "Ibn Taymiyya svarar att Zayd var med vid den sista genomgången.",
    "Salah al-Din grundade dynastin.",
]



# ──────────────────────────────────────────────
# Radklassen för figurblock, i båda riktningarna
#
# Delningen är hela poängen: doctrine() SER cellerna (en radetikett som heter »Jaʿfari« är
# ett trosbrott), prose() gör det INTE (en cell är ingen mening, och registerreglerna
# fällde tidigare tankstreck i ett diagrams `note:` mot sidans budget).
# ──────────────────────────────────────────────

FENCE_DOC = [
    "Brödtext före.",
    "",
    "```table",
    "source: Ibn Rushd, 1198",
    "columns: Rättsskola | Hållning",
    "note: Skillnaden gäller bevisläget – inte trosbekännelsen.",
    "data:",
    "  Hanafi: Tillåtet    med två blanksteg",
    "```",
    "",
    "Brödtext efter.",
]

SHIA_IN_CELL = [
    "Brödtext.",
    "",
    "```table",
    "source: X, 2025",
    "columns: Rättsskola | Hållning",
    "data:",
    "  Jaʿfari: Tillåtet",
    "```",
]


def _fence_class_cases() -> list[tuple[bool, str]]:
    """(ok, beskrivning) för radklassen."""
    out = []

    doc = _self_test_doc(FENCE_DOC)
    prose_text = " ".join(l for _, l in doc.prose())
    out.append((
        "Hanafi" not in prose_text,
        "prose() läser inte en tabellcell som en mening",
    ))
    out.append((
        "Brödtext före." in prose_text and "Brödtext efter." in prose_text,
        "prose() behåller brödtexten runt figuren",
    ))
    out.append((
        not rule_double_space(doc),
        "kolumner uppradade med blanksteg fäller inte dubbel-blanksteg",
    ))
    out.append((
        not rule_dash_budget(doc),
        "tankstreck i en figurs note: äter inte sidans tankstrecksbudget",
    ))

    doctrine_text = " ".join(l for _, l in doc.doctrine())
    out.append((
        "Hanafi" in doctrine_text,
        "doctrine() ser cellerna — trosreglerna får inte tystna i en tabell",
    ))

    shia = _self_test_doc(SHIA_IN_CELL)
    out.append((
        any(h["rule"] in ("shia-sufi-omnamnande", "shia-lank") for h in rule_shia_sufi_mention(shia)),
        "en shiitisk radetikett fälls fortfarande",
    ))
    return out


def _self_test_doc(lines: list[str]) -> Doc:
    """En Doc över textrader, utan att röra disken."""
    doc = Doc.__new__(Doc)
    doc.path = Path("data/fordjupning/sjalvtest.md")
    doc.frontmatter = []
    doc.body = [(i + 1, l) for i, l in enumerate(lines)]
    doc.fence = fence_lines(doc.body)
    doc.genre = "fordjupning"
    return doc


def _mention_gate_cases() -> list[tuple[bool, str]]:
    """(ok, beskrivning) för godkännandet, och för att frontmatter läses."""
    text = "Shiiter ber vid tre tillfällen."
    doc = _self_test_doc([text + " Andra ber vid fem."])

    def severities(page: dict, d: Doc = doc) -> list[str]:
        return [h["severity"] for h in rule_shia_sufi_mention(d, {page_key(d.path): page})]

    front = _self_test_doc(["Brödtext."])
    front.frontmatter = [
        (4, '    a: "De fem rättsskolorna är oense."'),
        (6, '    url: "https://www.al-islam.org/x"'),
        (8, '  - "vad-ar-sufism"'),
    ]
    legit = _self_test_doc(["Brödtext."])
    legit.frontmatter = [(6, '    url: "https://www.mucf.se/publikationer/shia-muslimer"')]
    return [
        (severities({}) == [ERROR], "ett nytt omnämnande fäller"),
        (severities({text: UNREVIEWED}) == [WARN], "ett ogranskat varnar"),
        (severities({text: APPROVED}) == [], "ett godkänt är tyst"),
        (severities({text + ".": APPROVED}) == [ERROR], "en ändrad mening måste godkännas på nytt"),
        ({h["rule"] for h in rule_shia_sufi_mention(front, {})}
         == {"fem-skolor", "shia-lank", "shia-sufi-omnamnande"},
         "FAQ, källänk och related i frontmatter läses"),
        (not any(h["rule"] == "shia-lank" for h in rule_shia_sufi_mention(legit, {})),
         "myndighetens rapport om shiamuslimer är ingen shialänk"),
    ]


def self_test() -> int:
    """Kör trosgrindarna mot kända fall. Inga filer, inget nät."""
    print("Självtest av check-house-style\n")

    # ⚠️ Metagrind. Om doctrine() någonsin slutar returnera rader blir varje regel tyst
    # och testet nedan skulle rapportera idel OK utan att ha läst någonting alls.
    probe = _self_test_doc(["## Rubrik", "", "Brödtext.", "> Citat.", "[^1]: Fotnot."])
    if len(probe.doctrine()) != 4:
        print(f"ABORT: doctrine() gav {len(probe.doctrine())} rader, väntade 4 — kontrollen är trasig")
        return 2

    failures = 0
    for line, rule, why in DOCTRINE_CASES:
        doc = _self_test_doc([line])
        rules = rule_shia_sufi_mention(doc) + rule_genre_dismissal(doc) + rule_school_label(doc)
        ok = any(h["rule"] == rule for h in rules)
        failures += 0 if ok else 1
        print(f"  {'OK ' if ok else 'FEL'} {rule:20s} {why}")
        if not ok:
            print(f"      fick {[h['rule'] for h in rules]} för: {line[:60]}")

    for line in DOCTRINE_CLEAN:
        doc = _self_test_doc([line])
        rules = rule_shia_sufi_mention(doc) + rule_genre_dismissal(doc) + rule_school_label(doc)
        ok = not rules
        failures += 0 if ok else 1
        print(f"  {'OK ' if ok else 'FEL'} {'(ska passera)':20s} {line[:50]}")
        if not ok:
            print(f"      fälldes av {[h['rule'] for h in rules]}")

    # Byggs EN gång: räknades tidigare med ett andra anrop, vilket körde varje regel igen
    # och lät rapporten och summan komma från olika körningar.
    fence_cases = _fence_class_cases()
    for ok, why in fence_cases:
        failures += 0 if ok else 1
        print(f"  {'OK ' if ok else 'FEL'} {'(radklass figur)':20s} {why}")

    quote_doc = _self_test_doc(['Vanlig brödtext.'])
    quote_doc.frontmatter = [(2, 'description: "Han sade »nej«."')]
    quote_cases = [
        (not rule_guillemets(quote_doc), "frontmatter behåller typografiska citattecken"),
        (bool(rule_guillemets(_self_test_doc(['Han sade »nej«.']))),
         "guillemets i Markdown-prosa fälls fortfarande"),
        (not rule_guillemets(_self_test_doc(['Han sade \"nej\".'])),
         "raka citattecken i Markdown-prosa passerar"),
    ]
    for ok, why in quote_cases:
        failures += 0 if ok else 1
        print(f"  {'OK ' if ok else 'FEL'} {'(citattecken)':20s} {why}")

    gate_cases = _mention_gate_cases()
    for ok, why in gate_cases:
        failures += 0 if ok else 1
        print(f"  {'OK ' if ok else 'FEL'} {'(omnämnandegrind)':20s} {why}")

    total = (len(DOCTRINE_CASES) + len(DOCTRINE_CLEAN) + len(fence_cases) + len(quote_cases)
             + len(gate_cases))
    print()
    if failures:
        print(f"⛔ {failures} av {total} fall fel — rätta innan du litar på kontrollen")
        return 1
    print(f"✅ {total} av {total} fall rätt")
    return 0


def main() -> int:
    if len(sys.argv) > 1 and sys.argv[1] == "--self-test":
        return self_test()

    parser = argparse.ArgumentParser(description="Husstilskontroll för islam.se-texter")
    parser.add_argument("files", nargs="+", help="Markdownfiler att kontrollera")
    parser.add_argument("--json", action="store_true", help="JSON i stället för text")
    parser.add_argument("--omnamnanden", action="store_true",
                        help="Skriv ut meningarna om shia och sufism som ingen har godkänt")
    parser.add_argument("--godkann", action="store_true",
                        help="Godkänn sidornas meningar om shia och sufism (redaktörens beslut)")
    parser.add_argument("--severity", choices=[ERROR, WARN, INFO], default=INFO,
                        help="Lägsta allvarsgrad som rapporteras (standard: info)")
    args = parser.parse_args()

    if args.godkann or args.omnamnanden:
        paths = [Path(f) for f in args.files]
        if missing := [str(p) for p in paths if not p.exists()]:
            print(f"Hittar inte: {', '.join(missing)}", file=sys.stderr)
            return 2
        return approve(paths) if args.godkann else print_unapproved(paths)

    floor = SEVERITY_ORDER[args.severity]
    results = []
    for filepath in args.files:
        path = Path(filepath)
        if not path.exists():
            print(f"Hittar inte: {filepath}", file=sys.stderr)
            continue
        result = check(path)
        result["hits"] = [h for h in result["hits"] if SEVERITY_ORDER[h["severity"]] <= floor]
        results.append(result)

    if args.json:
        print(json.dumps(results, indent=2, ensure_ascii=False))
    else:
        for result in results:
            print_report(result)
        if len(results) > 1:
            e = sum(r["errors"] for r in results)
            w = sum(r["warnings"] for r in results)
            i = sum(r["info"] for r in results)
            clean = sum(1 for r in results if not r["hits"])
            print(f"\n{'=' * 60}")
            print(f"  {len(results)} filer — {clean} rena, {e} fel, {w} varningar, {i} info")
            print(f"{'=' * 60}")

    return 1 if any(r["errors"] for r in results) else 0


if __name__ == "__main__":
    sys.exit(main())
