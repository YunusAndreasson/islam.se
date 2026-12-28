# Briefing: Bönetiderna i Kiruna under polarnatten och räkningen bakom dem

Sammanställd 18 december 2026. Alla tider är islam.se:s egna bönetider, framräknade med samma
kod som visar dem på webbplatsen (`computePrayerTimes` i `apps/web/src/lib/bonetider/prayer-times.ts`,
som bygger på biblioteket adhan 4.4) och med webbplatsens standardinställningar. De arabiska
uppgifterna är kontrollerade mot korpusen (`data/books.db`), Korantexten är Bernströms ur
`data/quran.db`. Statusmarkeringar:

- **BEKRÄFTAD**: framräknad med webbplatsens kod, eller belagd i korpusen/en angiven primärkälla.
- **DELVIS**: belagd i en källa; använd försiktigt.
- **KONTROLLERA**: inte bekräftad; får inte stå som faktum förrän forskningen hittat en källa.
- **ANVÄND INTE**: medvetet utesluten.

---

## 1. Inställningarna (BEKRÄFTAD)

islam.se räknar som standard med:

- **Metod:** Muslim World League (MWL): fajr när solen står 18° under horisonten, ʿishāʾ vid 17°.
  Metoden lägger till 1 minut på ẓuhr.
- **ʿAṣr:** shāfiʿī-regeln (skuggan lika lång som föremålet, utöver middagsskuggan). Ḥanafī-regeln
  (dubbel längd) går att välja.
- **Höga breddgrader:** »auto«, som i adhan blir *sjundedelen av natten* (SeventhOfTheNight) för
  varje plats norr om 48° N, alltså hela Sverige.
- **Polarcirkeln:** *Aqrab al-Balad*, »närmaste ort«.
- **Avrundning** till närmaste minut.

Sol- och tidsberäkningen följer Jean Meeus, *Astronomical Algorithms* (adhan anger det själv).
Soluppgång och solnedgång räknas vid −0,833°: solskivans halva diameter plus ljusets brytning i
luften, mot en plan horisont.

## 2. Kiruna den 21 december 2026, vintersolståndet (BEKRÄFTAD)

Koordinater: 67,8558° N, 20,2253° Ö.

| | Fajr | Soluppgång | Ẓuhr | ʿAṣr | Maghrib | ʿIshāʾ |
|---|---|---|---|---|---|---|
| Kiruna 21 dec | 08.01 | 11.23 | 11.38 | 11.41 | 11.52 | 15.13 |
| Stockholm 21 dec | 06.10 | 08.43 | 11.47 | 12.42 | 14.48 | 17.21 |

(Kiruna den 18 december: fajr 07.54, soluppgång 11.14, ẓuhr 11.37, ʿaṣr 11.41, maghrib 11.57,
ʿishāʾ 15.17. Stockholms tider den 21 december är desamma som i essän »Vintern är den troendes
vår«, maghrib 14.48.)

### 2.1 Polarnatten

- Enligt samma beräkning (−0,833°, plan horisont, stadens koordinater) går solen inte upp i Kiruna
  från den **10 december till den 31 december 2026**, 22 dygn. Den första soluppgången är den
  1 januari 2027. (BEKRÄFTAD som beräkning.)
- SMHI skrev 2022 att solen gick ned för sista gången i Kiruna stad den 10 december det året.
  (DELVIS: SMHI-bloggen 30 nov 2022, »Dags för mörker igen längst i norr«.)
- ANVÄND INTE: »omkring 27 dygn« (fotnot 1 i »Hur ber man maghrib när solen aldrig går ned?«).
  Det stämmer inte med beräkningen; ange antingen 22 dygn enligt islam.se:s beräkning eller
  inget antal. Berg, dalgångar och var i staden man står ändrar dagen; säg det hellre än att
  ange en exakt siffra som gäller överallt.

### 2.2 Ẓuhr: solens högsta punkt (BEKRÄFTAD)

- Ẓuhr är tiden när solen passerar meridianen (*zawāl*), plus MWL:s minut.
- Kiruna ligger 5,2 längdgrader öster om tidszonens meridian (15° Ö). Det gör medelsolens
  middag 20,9 minuter tidigare än 12.00, alltså omkring 11.39. Tidsekvationen (jordbanans
  ellips och axelns lutning) flyttar den sanna middagen ytterligare omkring 2 minuter tidigare
  vid solståndet: passagen sker 11.37.08. Med MWL:s minut och avrundning blir ẓuhr **11.38**.
- Vid middagen den 21 december står solens mitt **1,29° under horisonten** i Kiruna (geometriskt:
  90° − 67,86° − 23,44° = −1,29°). Solen syns inte, men ẓuhr kan ändå räknas: meridianpassagen
  beror bara på längdgraden och datumet, inte på om solen syns.

### 2.3 Soluppgång och maghrib: den lånade dagen (Aqrab al-Balad) (BEKRÄFTAD)

- Den vanliga formeln är timvinkelns ekvation:
  cos H = (sin h − sin φ · sin δ) / (cos φ · cos δ), med h = −0,833°, φ = breddgraden och
  δ = solens deklination (−23,44° vid solståndet). H är tiden från middagen till solnedgången,
  räknad i grader (15° per timme).
- I Kiruna blir högerledet större än 1 under polarnatten. Ekvationen har då ingen lösning: det
  finns ingen soluppgång att räkna.
- adhan löser det med Aqrab al-Balad: programmet flyttar sig **0,5° söderut i taget** (omkring
  55 km) tills soluppgång och solnedgång finns både i dag och i morgon, och lånar den platsens
  tider. Den 21 december räcker det första steget: **67,36° N**, alltså en punkt omkring 55 km
  söder om Kiruna på samma längdgrad. Där går solen (enligt −0,833°-regeln) upp 11.22.37 och ned
  11.51.37: en dag på **29 minuter**.
- Även på den lånade breddgraden står solens mitt under horisonten vid middagen (−0,79°). Att
  solen räknas som uppe beror på att −0,833° inkluderar ljusbrytningen och solskivans övre kant.
- Avrundat: soluppgång **11.23**, maghrib **11.52**.
- I adhan börjar sökningen bara norr om 65° (konstanten UNSAFE_LATITUDE = 65).

### 2.4 Fajr och ʿishāʾ: sjundedelen av natten (BEKRÄFTAD)

- Med vinkelmetoden räknas fajr när solen står 18° under horisonten före soluppgången, ʿishāʾ vid
  17° efter solnedgången. På den lånade breddgraden den 21 december ger vinklarna fajr **06.15**
  och ʿishāʾ **16.48**.
- Sjundedelsregeln: natten räknas från maghrib i dag till soluppgången i morgon. 11.51.37 →
  11.22.37 nästa dag = **23 timmar 31 minuter**. En sjundedel = **3 timmar 21,6 minuter**.
  - Fajr kan aldrig komma tidigare än soluppgången minus en sjundedel: 11.22.37 − 3.21.36 =
    **08.01**.
  - ʿIshāʾ kan aldrig komma senare än maghrib plus en sjundedel: 11.51.37 + 3.21.36 = **15.13**.
- **Regeln är ett golv, inte en reserv:** adhan räknar både vinkeltiden och sjundedelstiden och
  väljer den senare fajr och den tidigare ʿishāʾ. I Kiruna i dag flyttar golvet fajr 1 timme
  46 minuter senare och ʿishāʾ 1 timme 35 minuter tidigare än vinklarna skulle ge.
- I Stockholm den 21 december: vinkeln ger fajr 06.02, golvet 06.10, så **golvet bestämmer fajr
  (06.10)**. För ʿishāʾ ger vinkeln 17.21.29 och golvet 17.21.49: **vinkeln bestämmer ʿishāʾ,
  med 20 sekunders marginal**.
- Mätt dagligen över 2025 med samma inställningar: i Stockholm bestämde 18°-vinkeln fajr **inte
  en enda dag**; golvet låg alltid senare. I Malmö bestämde vinkeln fajr 110 dagar
  (1 nov–21 feb), i Göteborg 66. (BEKRÄFTAD, intern mätning 2026-09-18,
  `sun-day-curve.test.ts`.)
- **Påpeka inte** att webbplatsens Kiruna-sida säger något annat. Den beskriver Fajr och ʿIshāʾ
  i polarområdet som beräknade med Aqrab al-Balad. Det är redaktionens sak att rätta; essän
  beskriver vad räkningen faktiskt gör.

### 2.5 ʿAṣr: skuggregeln och varför den inte bär i Kiruna (BEKRÄFTAD)

- Skuggregeln (shāfiʿī): ʿaṣr börjar när ett föremåls skugga är lika lång som föremålet plus
  skuggan det kastade vid middagen. I formel: skuggans längd = 1 + tan|φ − δ|; solens höjd vid
  ʿaṣr = arccot(1 + tan|φ − δ|). Sedan ger timvinkelns ekvation tiden.
- I Kiruna den 21 december finns ingen middagssol och alltså ingen middagsskugga att mäta. Formeln
  ger ändå ett svar: på den lånade breddgraden 11.43.55, sex minuter efter ẓuhr. Den 9 januari
  2026 gav adhan ʿaṣr **04.28**, före ẓuhr (11.47). Under 2026 placerade adhan ʿaṣr före ẓuhr eller
  efter maghrib på **834 platsdagar** norr om 65° N, i november–januari.
- islam.se rättar det sedan november 2026: när middagssolen står under 1° räknar sidan ʿaṣr på
  samma sätt som polarnatten, från närmaste breddgrad söderut där middagssolen står minst 3° över
  horisonten och tiderna ligger i rätt ordning. Den tar över **ʿaṣrs andel av eftermiddagen**
  (sträckan ẓuhr → maghrib) och lägger den på Kirunas egen eftermiddag. Resultatet den 21 december:
  **11.41**, tre minuter efter ẓuhr och elva före maghrib.
- Säg rakt att detta är en uppskattning, inte en mätning. Den är vald så att ʿaṣr alltid hamnar
  mellan ẓuhr och maghrib.

### 2.6 Sammanfattning: vilken regel bestämmer vilken tid i Kiruna den 21 december

| Tid | Bestäms av | Mätning eller överenskommelse |
|---|---|---|
| Ẓuhr 11.38 | meridianpassagen | astronomi, mätbar även när solen inte syns |
| Soluppgång 11.23, maghrib 11.52 | lånad breddgrad 55 km söderut | överenskommelse (Aqrab al-Balad) |
| Fajr 08.01, ʿishāʾ 15.13 | en sjundedel av den lånade natten | överenskommelse (golvregel) |
| ʿAṣr 11.41 | ʿaṣrs andel av eftermiddagen längre söderut | uppskattning |

Bara en av sex tider är ren astronomi den dagen.

## 3. Den islamiska grunden

### 3.1 Koranen (BEKRÄFTAD, Bernström, citera ordagrant med hakparenteser)

- **4:103**: »Bönen är alla troendes plikt, knuten till bestämda tider.«
  (*kitāban mawqūtā*.)
- **17:78**: »FÖRRÄTTA bönen [Muhammad, från den stund] då solen [efter att ha passerat zenit]
  börjar sjunka till dess att nattmörkret faller på, och [förrätta] gryningsbönen med läsning [av
  Koranen]; läsningen i daggryningen sker inför vittnen.« Tiderna är definierade av solen.
- **55:5**: »Solen och månen [löper på Hans bud] i bestämda banor;« Arabiska: *ash-shamsu
  wa-l-qamaru bi-ḥusbān*, »enligt beräkning«. Ordet *ḥusbān* hör till samma rot som *ḥisāb*,
  räkning. Essäns gångjärn: banorna är beräknade, och därför går de att räkna med även när
  solen inte syns.
- 36:40: »Solen skall inte skynda ifatt månen, och natten hinner inte upp dagen; var och en rör
  sig nämligen i sin [fastställda] bana.« (Valfri.)

### 3.2 Jibrīls två dagar (BEKRÄFTAD i korpusen; graderingen KONTROLLERA)

- Ibn ʿAbbās återger att Profeten ﷺ sade: »Jibrīl ledde mig i bön vid Huset två gånger.« Första
  dagen: ẓuhr när skuggan var som en sandalrem, ʿaṣr när varje tings skugga var lika lång som det
  självt, maghrib när solen gått ned och den fastande bröt fastan, ʿishāʾ när *shafaq*
  (aftonrodnaden) försvunnit, fajr när gryningen bröt fram och maten blev förbjuden för den
  fastande. Andra dagen: varje bön vid sin sena gräns, ʿaṣr när skuggan var dubbelt så lång.
  Hadithen avslutas med att tiden ligger mellan dessa två.
  - at-Tirmidhī, *Sunan*, nr 149 (utg. 1:277–279). Arabiska: »أمني جبريل عند البيت مرتين، فصلى
    الظهر في الأولى منهما حين كان الفيء مثل الشراك، ثم صلى العصر حين كان كل شيء مثل ظله، ثم صلى
    المغرب حين وجبت الشمس وأفطر الصائم، ثم صلى العشاء حين غاب الشفق، ثم صلى الفجر حين برق الفجر،
    وحرم الطعام على الصائم …«
  - an-Nawawī, *al-Majmūʿ sharḥ al-Muhadhdhab* 3:20–21, kallar hadithen »en grund för tiderna«
    (*aṣl fī l-mawāqīt*) och anger ʿaṣrs början som när varje tings skugga är lika lång som det,
    »utöver den skugga personen har vid zawāl«. Det är formeln i 2.5: 1 + middagsskuggan.
  - Ibn Qudāma, *al-Mughnī* 1:269, med Ibn al-Mundhirs uppgift att de lärda är eniga om att
    ẓuhrs tid börjar när solen passerat zenit.
  - KONTROLLERA at-Tirmidhīs egen gradering (han kallar den troligen *ḥasan*) och att hadithen
    finns hos Abū Dāwūd (nr 393) innan någon av dem anges.
- Varje tid i hadithen är något man ser: en skugga, en solnedgång, en rodnad som försvinner, ett
  ljus som bryter fram. Gradtalen (18°, 17°) är senare tiders översättning av de iakttagelserna
  till astronomi. Säg det, men utan att påstå att de är fel.

### 3.3 Dagen som är lång som ett år (BEKRÄFTAD, redan utlagd i en tidigare essä)

- Muslim, *Kitāb al-fitan*, nr 2937, an-Nawwās ibn Samʿān: om Dajjāls dagar, en lång som ett år.
  Följeslagarna frågade om en dags bön räcker där; Profeten ﷺ svarade: »Nej, uppskatta dess
  mått« (*uqdurū lahu qadrahu*).
- Den här hadithen är utlagd i »Hur ber man maghrib när solen aldrig går ned?«
  (/nar-natten-inte-faller/). Citera den en gång och för argumentet vidare: den essän visade
  *att* tiderna ska räknas fram; den här visar *hur* räkningen faktiskt görs, och var i den en
  mätning slutar och en överenskommelse börjar.

### 3.4 De lärdas hållning vid höga breddgrader

- Redan behandlat i »Hur ber man maghrib …«: Muslim World Leagues fiqhråd (zonerna 45–48°,
  48–66°, norr om 66°), AMJA och ECFR. **Återge inte den genomgången.** En mening och en länk.
- KONTROLLERA före användning: det saudiska lärdomsrådets (Hayʾat kibār al-ʿulamāʾ) beslut nr 61
  (1398 h) om länder där dag och natt inte urskiljs, och vad det säger om att räkna efter
  närmaste land. Används bara om forskningen hittar texten.

### 3.5 Tidmätarna (KONTROLLERA allt)

- Moskéernas tidmätare, *muwaqqit*, och vetenskapen om tiderna, *ʿilm al-mīqāt*: från 1200-talet
  hade stora moskéer anställda astronomer som räknade fram bönetiderna med sfärisk trigonometri.
  Ibn ash-Shāṭir (d. omkring 1375) var muwaqqit vid Umayyadmoskén i Damaskus. Shams ad-Dīn
  al-Khalīlī sammanställde i Damaskus på 1300-talet tabeller för bönetiderna. Huvudkälla:
  David A. King, *In Synchrony with the Heavens* (Brill 2004–2005). Används bara om forskningen
  bekräftar uppgifterna med sida; annars utelämnas avsnittet. Påstå inte att någon av dem räknade
  på svenska breddgrader.

## 4. Tidigare essäer att bygga vidare på (med länk, högst en mening var)

- »Hur ber man maghrib när solen aldrig går ned?« (/nar-natten-inte-faller/): Kiruna under
  midnattssolen och hadithen om dagen som ett år. Den här essän är dess vinterhalva och dess
  räkning.
- »Vintern är den troendes vår« (/vintern-ar-den-troendes-var/): Ibn Taymiyya om att natten är
  längre ju längre norrut landet ligger. Samma solstånd, Stockholms tider.
- Metodsidan /bonetider/metod/ och Kiruna-sidan /bonetider/kiruna/ får länkas som referens.

## 5. ANVÄND INTE

- Påhittade personer, repliker eller en imam i Kiruna. Det finns ingen källa om bönen i någon
  moské i Kiruna; nämn ingen.
- Andra tider än tabellerna ovan. Inga tider ur andra appar eller moskéers tabeller.
- Kirunas stadsflytt, gruvan, samiska förhållanden, turism, norrsken: inte ämnet.
