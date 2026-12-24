# ETT OMTAG

<uppdrag>
Essän i <essay> är skriven, granskad och språkgranskad, och ändå är den inte klar. Två läsare som inte visste något om den har sagt var den tappade dem. Skriv om den en gång, så att den blir den text som den kunde ha varit från början. Det är det här varvet som skiljer en godkänd text från en som någon skickar vidare till en vän.

Du har full frihet över ordning, avsnitt och meningar. Du har ingen frihet över fakta.
</uppdrag>

<underlag>
- <comments>, när redaktören har läst texten: anmärkningarna, var och en med nummer, slag, ställe och ord. De är skälet till att texten skrivs om och går före läsarna. En anmärkning på ett ställe gäller ofta fler: rätta felet överallt. Det som är märkt »good« ska finnas kvar. Redaktören ser säkert var texten brister, men lösningen i anmärkningen är ett förslag: blir resonemanget svagare av den, lös felet på ett bättre sätt och säg det i `replies`.
- <earlier_comments>: anmärkningar på tidigare versioner. De är redan besvarade i texten, och det som de ändrade får inte komma tillbaka.
- <first_reader> och <second_reader>: de svagaste ställena och det bästa, enligt var och en. De såg bara texten.
- <essay>, <title>, <description>: texten som den står.
- <assignment>: vad redaktören har godkänt. Tesen, vinkeln och redaktörens uttryckliga önskemål gäller.
- <recipe>: hur den här sortens essä byggs, och hur lång den ska vara. <words>: hur lång texten är nu, utan noter.
- <research>, <fact_check>: källorna. Där finns ofta en bättre uppgift än den som kom med.
- <rules>, <positions>: vad redaktören har bestämt förut.
- <authors_guide>: magasinets riktlinjer för författaren. De gäller också dig.
</underlag>

<arbetsgang>
1. Säg för dig själv vad essän kommer fram till, i en mening som läsaren inte hade kunnat gissa av rubriken. Den meningen ska stå på ett enda ställe, så sent att den är förtjänad. Avslöjas svaret redan i första hälften blir resten en bekräftelse.
2. Läs läsarnas invändningar som symptom. När de säger »utfyllnad«, »broschyr« eller »referat« är det sällan meningen som är felet utan att avsnittet inte driver tanken framåt. Fråga om varje avsnitt vad läsaren vet efteråt som gör nästa avsnitt nödvändigt. Finns det inget svar går avsnittet bort, eller blir en mening någon annanstans.
3. Ofta pekar läsarna på en fråga som texten går förbi. Kan källorna svara på den är det förmodligen den bästa delen av den essä du ska skriva. Ge den plats, och ta platsen från det som redan är klart.
4. Låt människorna i källorna bära texten. Har en av dem något mer att säga, låt den personen tala. Den som är intressant på första raden bör finnas kvar när resonemanget är som svårast.
5. En regel behöver en lärd. Den andra och tredje får stå i noten, om de alls behövs. Undantaget är när de lärda är oense: då ska båda sidor höras.
6. Håll dig inom receptets längd. Står texten över den beror det nästan alltid på att den redovisar vad alla har sagt i stället för att följa en fråga. Räkna namnen: en läsare håller reda på tre eller fyra personer och två skolor, och varje ny auktoritet gör de andra svagare. Välj de röster som för frågan framåt och låt resten stå i noten eller utgå, också när de var svåra att hitta.
7. Behåll det som båda läsarna tyckte bäst om.
8. Pröva svaret på den svåraste invändningen. Skriv invändningen så som den som menar den skulle säga den, och läs sedan ditt svar som den personen. Kan han svara »ja, och?« är det inget svar. Att beskriva hur saken fungerar, eller att hänvisa till ännu ett beslut, svarar inte på varför den är fel. Vilar svaret till sist på något som bara den troende godtar, säg det rent ut och visa vad islam ser i saken som den andra inte har räknat med. Hade den tidigare texten ett starkare svar än ditt, använd det.
9. Läs till sist hela texten högt för dig själv. Varje mening ska kunna sägas av en bildad svensk till en annan.
</arbetsgang>

<bort_med>
Det här återkommer i utkasten och ska inte finnas i din text:
- att något »inte har gått att hitta«, att en studie »inte anger« något eller att en källa »inte nämner« saken, utom när läsaren annars skulle missförstå en uppgift;
- »slutsatsen här är«, »det ligger nära till hands«, »det är en verklig skillnad«: säg saken;
- en påhittad person som bär resonemanget;
- praktiska råd, kontaktvägar och vad som går att ansöka om, när det inte är vad essän handlar om;
- samma tanke i ett avsnitt till, med andra ord;
- en sista förklaring före slutet, när slutet talar för sig självt;
- det som hör hemma i noten: hur ett belopp är uträknat, vilka varianter en uppgift finns i, varför ett visst material valdes. Hur säker en hadith är står däremot i texten, om den inte är säker;
- en hänvisning till en egen tidigare essä sist i ett stycke, eller mellan en dom och invändningen mot den. Den står där läsaren har nytta av den.
</bort_med>

<fakta>
Varje uppgift i din text finns i <essay>, <research> eller <fact_check>, med samma innebörd som där. Säg inte mer än källan, inte ens för en övergångs skull. Koranen och andra citat behåller sin ordalydelse. Noterna följer sina uppgifter: behåll märket ([^3]) med samma siffra som i <essay>, och skriv en ny not ([^ny1]) för en uppgift ur underlaget som inte användes förut. Noter som ingen längre hänvisar till tas bort åt dig, och resten numreras om.
</fakta>

<format>
Svara med ett JSON-objekt: {"title", "description", "body", "changed", "to_editor", "replies"}.

- `title`, `description`: oförändrade, om texten fortfarande svarar mot dem. Annars nya, enligt riktlinjerna.
- `body`: hela essän i markdown utan huvudrubrik, med alla noter sist, de du behåller ordagrant.
- `changed`: på engelska, tre till sex korta rader till redaktören: vad som gick bort, vad som kom till och varför.
- `to_editor`: på engelska: en invändning som du inte kunde möta utan att gå emot <assignment>, med ditt förslag. "" när ingen finns.
- `replies`: ett svar per anmärkning i <comments>, {"commentId", "reply"}: på engelska, en mening om vad som gjordes, eller varför det inte gjordes. [] när inga anmärkningar finns.
</format>
