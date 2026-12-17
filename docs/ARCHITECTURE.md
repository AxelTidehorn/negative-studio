# Aktuell arkitektur

FILMLABB är en statisk webbapp med klassiska scripts och gemensamma sessionsbindningar. `app-manifest.mjs` äger publika filnamn och startordning för byggsteg, HTML och testharness. Servera byggd `site/`. Ingen ny komponent-, motor- eller renderingsarkitektur infördes vid konsolideringen.

## Bildkedja och ägare

| Ägare | Ansvar |
|---|---|
| `app/settings.js`, `engine-controller.js` | Bildstandarder och enda motor-/RAW-väljaren: V2/D eller Standard |
| `import/raw-decoder.js`, `raw-worker.js` | Låst decoderrecept, worker, avbrott, validering och cache för aktiv fil/recept; X-Trans (`filters` 9) avkodas med `userQual:2` (1-pass), faktiska options sparas i provenance |
| `import/source-controller.js`, `import-lifecycle.js` | RAW/TIFF/browserinläsning, jobbägarskap, status, preliminär RAF-positiv; progressiv V2-RAW (`preliminaryRaw`): halvupplöst avkodning körs genom vanlig import som förhandsvisning medan full avkodning pågår, de state-nycklar passet ändrade återställs före full import (om användaren inte ändrat dem), export/omanalys är avstängda under tiden |
| `calibration/frame-detector.js` | Formatoberoende geometriska kandidater och evidens vid två upplösningar |
| `calibration/frame-selection.js`, `frame-controller.js` | Auktoritativ filmruta och användarens bekräftelse/låsning |
| `image/sharpen.js` | Fångstskärpa (`source-luma-usm-1`) i källdomänen före motorn |
| `calibration/source-analysis.js` | Exakt en aktiv motoranalys, från `working` |
| `calibration/color-analysis.js`, `color-calibration.js`, `standard-controller.js` | Standards nödvändiga log-kanalstatistik, beständig respons och gemensamma tonintervall |
| `conversion-v2/platform-controller.js` och `platform.js` | V2-käll-/filmbas-/respons-/intentkontrakt och semantisk analyscache |
| `color/configuration.js`, `render-core.js`, `parameters.js` | Gemensam konfiguration, CPU-kärna, tekniska tabeller och parameterkonstanter |
| `editing/` | Editing 2.0 och en gemensam katalog/operator för samtliga profiler |
| `render/` | GPU-rekonstruktion/presentation, CPU-worker, schemaläggning och histogram |
| `geometry/` | Käll-/rotations-/visningskoordinater och separat kompositionsbeskärning |
| `export/` | Fryst konfiguration/geometri, bounded sampling, codecs, progress, avbrott och batch |
| `app/queue-controller.js`, `project-controller.js` | Köposter respektive aktuellt projektformat |

## Bildbyten och redigering

`import/import-lifecycle.js` äger `chooseFrame`, avbrott och tömning av kön. Vid bildbyte frigörs visningsresurserna, en eventuell tillfällig filmbas återställs och den gamla bildens inställningar sparas. Bara det aktuella jobbet får uppdatera kön och avsluta laddningen. Geometri, GPU och diagnostik har egna funktioner för frigöring eller uppdatering. Nya vyer ska använda samma bildbyte utan att ersätta `chooseFrame`.

`NSProjectSettings.controls` anger reglagens intervall, neutralvärden och kopieringsgrupper. Bildstandarder, återställning och kopiering använder samma tabell. Skuggor och högdagrar tillhör ton. Skärpa ingår när alla justeringar kopieras. Exponering förblir individuell.

## Två konverteringsmotorer

`NSProjectSettings.newImageDefaults({v2Compatible})` väljer V2 för kompatibel RAW, annars Standard (`calibrated4`). Basfabriken `imageDefaults()` innehåller gemensamma reglagevärden och Standardvärden; den ersätter inte fabriken för ny bildimport. Endast dessa två motor-ID:n accepteras vid val eller projektinläsning.

V2/D använder oförändrad teknisk densitetsrekonstruktion, filmbasnormalisering, scenanalys och godkänd D-tonmodell. Nya bilder får utmatningsreceptet `photographic-print-1` (`NSV2Render.printRecipe`): efter `photographic-finish-1` läggs en kopiekurva per kanal i linjärt display-sRGB, logitkontrast 1,35 kring 18 % grått, med fot, skuldra och den färgmättnad som kontrasten ger. Kurvan verkar per kanal med avsikt; en ren luminanskurva behåller det platta intrycket. Sedan `photographic-print-2` sänks exponeringsmålet för nya bilder med 0,5 EV (`robust-p60-highlight-3`, P60 → 0,8/√2), eftersom kopiekurvans pivot på 18 % lyfter allt ovanför den och P60 annars hamnade på cirka 0,77 kodat. På RAF 8951/8983/9235 sjönk medianen från 0,73/0,63/0,70 till 0,65/0,57/0,62, med djupare svärtor och mindre klippning. Kurvan är densamma som i `print-1`. Sparade recept med `photographic-print-1`, `photographic-finish-1` eller äldre behåller exakt sina pixlar. CPU-referens (`render.js`), snabbkärna (`fast.js`) och GLSL (`gpu.js`) implementerar samma kurva. Automatisk färgbalans för nya bilder använder `neutral-anchor-bands-3`: ett ljust neutralankare som täcker få rutor (t.ex. en stor vägg) får full konfidens i stället för `rutor/8` när det oberoende mellantonsankaret stämmer inom 0,25 EV på båda axlarna. På 9235 minskar det gröna överskottet i högdagrarna från 0,032 till 0,019 (kodat sRGB); 8983, där banden skiljer 0,57 EV, är oförändrad. Profilernas tonkurvor verkar ovanpå kopiekurvan med halverad inre kontrast (se Profiler). `preparePlatformV2` använder källidentitet, kalibrering, basreferens och analysregion som cachevillkor. Förslag som väntar på bekräftelse ger områdesstatus `provisional`: V2 kör automatisk bas, exponering och färgbalans provisoriskt i förslagets rektangel (helbild utan kandidat) och räknar om vid bekräftelse. Ett nästan rätt förslag ger ett användbart resultat, medan den tidigare fallbacken (0 EV, prior-bas, identitetsfärg) gav en nästan svart, cyanstickig bild, t.ex. för 8983 (konfidens 0,55, +4,9 EV efter ändringen). Endast ogiltiga eller saknade områden faller tillbaka. Profiler/redigering kör inte ny teknisk analys eller RAW-avkodning.

Standard behöver både `NSColorAnalysis.analyze` (log-transmissionens kanalpercentiler) och `NSColorCalibration` (kanalrespons samt separat gemensamt luminansintervall). Dessa funktioner har behållits trots historiska versionsnamn. De är funktionella beroenden, inte kvarvarande Original-motorer. Standards aktuella färgvarianter och två högdagermodeller behåller sina formler. V2:s versionerade respons- och återgivningsrecept finns kvar eftersom de ingår i nuvarande V2-kärnans kontrakt; inga separata äldre motorval finns.

Det tidigare analysflödet körde gemensam äldre analys, Original, Standard och Conversion3 även före V2. Nu väljer `source-analysis.js` enbart V2 eller Standard. Ingen konstgjord färgkorrigering eller ändring av matematiken kompenserar för rensningen.

## Filmrutans enda tillstånd

`settings.frame` innehåller:

- `quad` och `analysisQuad`: normaliserade källkoordinater, före visningsrotation.
- `origin`: detector, manual eller full; `status`: pending, automatic eller confirmed; `locked`.
- Källdimensioner och eventuell `detection`: kandidatens ursprungliga evidens, säkerhet och osäkerhetsorsak. Evidens är aldrig användarens godkännande.
- För uttryckligen rektangulära indata kan `rectangle` bevara exakta skalära utsträckningar. Den skapas atomärt med hörnen och valideras mot dem; subtraktion av flyttal får annars ändra ceil/floor vid en pixelgräns. Detta är ett numeriskt geometrikontrakt, inte en separat controllerstyrd ruta.

`frameRegion()` härleder omslutande rektangel ur posten. `NSFrameSelection.area(frame)` härleder teknisk analysbeskrivning. Separata `cropRegion`, `frameSelection`, `frameDetection`, `cropConfirmed`, `cropConfidence`, `cropMethod` och `cropLocked` finns inte längre som parallella sessions-/projektfält.

En osäker men rimlig kandidat visas direkt redigerbar. Medan den väntar analyseras V2 provisoriskt ur kandidaten (`NSFrameSelection.area` ger `provisional`). Utan kandidat används helbild som obekräftad start. Bekräftelse räknar om analys/rendering och stänger verktyget; återbesök återanvänder beslutet utan omdetektering. Dragningar skapar ett obekräftat manuellt tillstånd. Låsta rutor prioriteras. Ingen förvald formatkvot används.

Godkända filmbasreferenser hör till kalibreringsägaren och har explicit käll-/ljus-/sessionskompatibilitet; de är inte motivpixlar. Den befintliga uttryckliga referenspolicyn behålls: att aktivera förslag utan att godkänna dem får inte återaktivera en gammal automatisk bas.

`frame.geometry` på **köposten** (inte `settings.frame`) äger komposition och fin-/kvartvarvsrotation. Beskärningsdrag går via `NSGeometry.dragComposition`: hörn flyttar två kanter med motsatt hörn fast, kanthandtag en kant, ytan flyttar utan storleksändring. Den rörliga delen projiceras på giltigt område (per axel vid 0°, glidande längs sned gräns vid rotation); fasta kanter flyttas eller skalas aldrig. `effectiveComposition` skalar fortfarande proportionellt när domänen ändras utan drag, t.ex. vid rotation. `rollShared.cropExportToFrame` är köns enda beskär-till-filmruta-val. Exportens ruta är `NSFrameSelection.exportRegion` (största axelparallella rektangel inuti en sned quad, inte dess bounding box) som `exportFrameRegion()` i `view-controls.js` sedan drar in högst 4 % per sida förbi rader dominerade av bildmellanrum (transmission/bas > .62, svart i positivet) eller opak hållare; analysen påverkas inte. Gamla individuella `legacyCrop`-planer och duplicerade köfält `crop`, `base`, `levels` har tagits bort. Kvartvarvsinställningen för visningen samordnas med geometrins rotationsplan av `withQuarterTurns`; dess befintliga centrum-/dimensionsrotation är bevarad.

## Profiler

Profilen är en skärmrefererad presentation efter motorns sRGB-positiv och före Editing 2.0. `profile-engine.js` (CPU) och dess `glsl` (GPU) implementerar samma operator, `profile-oklch-display-2`; data genereras från `docs/profile-system/*-profile-designs.json`. Standardstyrkan är 100 %. Lägre styrka blandar en gång i kodad sRGB. Profilerna är designade på en platt displaybas. På V2:s kopiebas (`photographic-print-1`, `NSProfiles.baseFor`) skalas profilens tonkurva mellan dess egna svart- och vitpunkter med `PRINT_TONE` 0,5 (`toneFor`), eftersom kopiekurvan redan ger kontrasten; blekning, vitpunkt, färg och split-toning är oförändrade. Uppmätt på fixturerna 8983/rec2020 sänkte t.ex. Ektar annars median-L från 0,302 till 0,264 och Backstreet till 0,244. GPU:n får samma kurvkoefficienter; Standard och sparade recept utan kopiekurva behåller exakt sina pixlar.

Per pixel i OKLab: PCHIP-tonkurva i L, kromafaktor över L, nyansberoende nyans-/kroma-/L-förskjutning vid sju fasta nyansankare samt skugg-/högdagertoning. Jämfört med operator 1 gäller:

- Toning och kromafaktor över L verkar även på neutrala toner, så varje film har en egen färgstick i grått. Endast nyansberoende termer tonas in över de första 0,03 i kroma.
- De gemensamma spärrarna för högdager (L > 0,86), djupa skuggor och gamutmarginal är borttagna. Varje profil styr i stället högdager-/skuggmättnad via sin kromakurva.
- Hudskyddet dämpar nyansvridning och kromaökning med profilens `skinPass` (0,45–0,7).
- Ett mjukt luminansbevarande gamutknä (0,1) ersätter den hårda kromaklippningen.
- Nyansankarna valideras mot GPU:ns fasta konstanter.

| Profil | Karaktär |
|---|---|
| Gold 200 | Varm guldton, rika röda/gula, gröna mot gult, punchiga mellantoner |
| Ektar 100 | Högst mättnad och kontrast, djupblå himmel, svalt neutral |
| Pro 400H | Låg kontrast, lyfta skuggor, mintgröna, cyan-gröna skuggor, blek hy |
| Portra 400 | Varm krämig hy, dämpade gröna/blå, mjuk kontrast |
| Backstreet | Täta skuggor, grafisk kontrast, olivgrönt, starkt rött, skifferblått |
| Afterglow | Teal-blå skuggor, bärnstensljus, mjuk högdagerövergång |
| Pale Static | Matt: lyfta svarta, sänkta vita, jordnära dämpad färg |
| Redline | Kopparrött mot kalla blå skuggor, djupa svarta |

Detta är fotografiska prototyper, inte uppmätta emulsioner. `tests/profile-system.mjs` kontrollerar gamut, monoton grå luminans, nyanskontinuitet, styrkeblandning, syntetiska hud-/gråstickgränser och minsta inbördes avstånd. Frysta profilhashar uppdateras endast med `node tools/update-profile-hashes.mjs`, som vägrar om någon motor-, Neutral-, monokrom- eller exporthash ändras.

## Buffertar och cache

`working` läser den aktiva högprecisionskällan; `workingPreview` är en begränsad Float32-preview (högst 1400 px). Båda motorerna bygger den med ytviktad medelvärdesbildning (`previewSampling: 'area-v1'`, `CE.preview`); punktsampling vek korn och kanter i V2. `NSV2Platform.preview` punktsamplar fortfarande för histogrammet, där statistiska prov ska behålla ytterlägen. RAW och TIFF behöver inte längre ytterligare RGBA-kopior `src`/`previewSrc`. `src` finns endast som ursprungliga browseravkodade 8-bitars data för den importtypen. RAF:s ungefärliga positiva JPEG-preview är separat, tillfällig och får aldrig gå till V2/export.

Decoder-cache är begränsad till aktiv fil och recept; bildbyten har sekvensägarskap och felåterställning. CPU-preview har en aktiv och en senaste väntande uppgift. GPU återanvänder teknisk positiv-cache när endast reglage/profil ändras. Källbyte/fel tömmer relevanta resultat och resurser. Tekniska Float64-tabeller för Standard behålls; gamla fullfärgs-LUT- och referensmotorcachevarianter är borttagna.

Detektorn behåller samma kandidater, scoring, tvåskalekontroll och osäkerhet. Optimeringen flyttar konstanter från pixelloopen, sorterar samma luminanslista en gång, tar bort grann-arrayer i komponentvandring och strömmar maskhypoteser. Färgrymdskonverteringen görs fortfarande separat vid varje upplösning: att återanvända LAB efter annan resampling skulle ändra resultaten.

## Fångstskärpa

`NSSharpen` (`source-luma-usm-1`) skärper källpixlarna före båda motorerna: luminans `r+2g+b` jämförs med en 3×3-binomialoskärpa i log, en mjuk tröskel (0,004) skyddar korn och brus, och samma förstärkning (högst ±0,35 i log) läggs på alla tre kanaler så att kanalkvoter och därmed densitetsförhållanden bevaras. Klippta pixlar lämnas orörda. Reglaget `Skärpa` (0–2, standard 0,8 för nya bilder; gamla projekt utan värdet får 0,8 via bildstandarderna) ligger under Detaljer.

Preview skärps på den begränsade `workingPreview` (en kopia av den oskärpta basen; endast reglaget bygger om den), medan frame-detektering läser den oskärpta basen. Export skärper fullupplöst källa per läst pixel i `NSPixelKernel.prepare`; workerexport får redan skärpta stripes från `NSPresentation.pack` (med radmemo för bilinjära grannar), så worker och huvudtråd ger exakt samma RGB16. Kärnan är 3×3 i respektive upplösning, så previewn visar en grövre radie än exporten. Mängd 0 ger bit-identiska pixlar mot den oskärpta vägen. Kostnad uppmätt i Chromium vid 24 MP: ~2 s extra för export utan fin-rotation, ~2,7 s med.

## Export och projekt

Export fryser färgkonfiguration och geometri. Färg behandlas per källpixel före linjär displayinterpolation och kvantisering. Float64-tilecache, stripebudget, workers, tidsyield, avbrott och codecresultat från tidigare optimeringar är bevarade. Ingen fullupplöst mellanbild tillkommer. Den oanvända äldre `makeExportCanvas`-vägen är borttagen; JPEG/PNG använder befintlig worker med bounded reservväg. TIFF/PNG16 delar befintlig Uint16-sampling. Export-workern begär nästa stripe innan den renderar aktuell (huvudtrådens packning överlappar renderingen) och delar varje stripe radvis på upp till sex hjälpworkers (samma skript, `hardwareConcurrency-1`, endast från 1 MP där uppstarten lönar sig); samma kärna i alla ger identiska bytes oavsett uppdelning, och utan nästlade workers renderas lokalt som förut.

Projektkontrollern matchar unika filnamn direkt. Vid namnkonflikter får varje sparad post en `fileKey` med filstorlek och CRC32. Originalfilerna läses i delar och nycklarna sparas bara så länge filobjekten lever. Identiska kopior kräver samma antal och följer köordningen. Om ett befintligt projekt saknar nycklar för upprepade namn måste användaren bekräfta ordningen.

Matchningen blir klar innan kön byts. Vid noll träffar avbryts importen. Vid delträff behåller övriga bilder sina egna inställningar och rullens gemensamma inställningar gäller hela kön. Den första matchande bilden öppnas. Om avkodningen misslyckas återställs den tidigare kön och dess referenser, och den tidigare bilden läses in igen för att undvika två fullstora bilder i minnet. Exportnamnet sparas först efter en lyckad bildöppning.

Aktuellt projekt är `filmlabb-roll-4`, geometri version 2, Editing 2.0. Inställningar/referenser sparas, original återimporteras. Alla poster valideras före mutation. Äldre scheman och motor-/redigeringsmigreringar stöds inte. Hela bildrecept skrivs inte längre till device-localStorage; en ny bild ska börja med nya bildstandarder. Utseende, språk, backend och exportformat har egna nuvarande preferensägare.

## Verifiering och dokumentation

Se [konsolideringsrapporten](consolidation/README.md) för borttagna moduler, numeriska referenser, mätningar och begränsningar. [TESTING.md](TESTING.md) beskriver full CI och plattformsprov.

**Utvecklingsregel:** PR:er som ändrar användarbeteende, standardvärden, arkitektur eller funktioner uppdaterar relevant dokumentation i samma PR. Dokumentationsstatus ingår i granskningen. Regeln kräver inte dokumentationsändringar för varje trivial intern justering.

## Verifiering

Testregistrering och de tre nivåerna fast/full/extended finns i `tests/suites.mjs`. Normal CI använder frysta numeriska referenser, inte historiska Git-utcheckningar. Full/extended förseglar exakt verifierade byggbytes; fast kan aldrig publiceras. Se [TESTING](TESTING.md) för täckning, manuell körning och referenspolicy.
