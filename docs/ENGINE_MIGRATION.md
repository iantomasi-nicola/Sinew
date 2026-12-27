# Migrazione dal vecchio Engine — audit dell'importazione

Data: 10/11/2026 · Claim: `docs/claims/beta-engine-migration.md` · Codice: `packages/data/src/legacy-*.ts`, `apps/web/src/features/import`.
Basato su codice e test (non sui commenti). Il vecchio Engine non si modifica; le fixture sono sintetiche.

## Legenda
- **V** = importata e **verificata dalla parità** (il confronto «Engine X, Sinew Y» dell'anteprima e del rapporto).
- **I** = importata ma **non verificata** da un confronto numerico (ci sono test unitari sulla mappatura, ma nessun controllo di parità sul file reale).
- **D** = **scartata per decisione** (con voce di backlog / decisione G3).
- **G** = **non importata (gap)**: finisce in quarantena intera (recuperabile, mai persa) o resta nel file.

## Per famiglia di dati

| Famiglia di Engine | Esito | Dove va / perché | Parità |
|---|---|---|---|
| Alimenti (`foods`) | **V** | collezione `foods`; porzioni etichettate oltre al pezzo → campo non mappato; cestino non usato → saltato; alimenti di serie (`builtin`) → quarantena finché non c'è la tabella di riferimento | visibili = importati (+ quarantena) |
| Ricette (`recipes`) | **V** | `recipes`; porzioni non intere (es. 1,5) → quarantena | idem |
| Piano pasti (`days`) | **V** | `plan_items`; voci rapide (solo kcal) → **energia libera** (voce del piano `free` «dichiarata»; se mangiata anche voce libera nel registro; macro non digitati = ignoti, mai 0; kcal ≤0 o oltre il limite → quarantena); istantanea `snap` diversa dalla ricetta attuale → quarantena | voci = importate + quarantena; energia di ogni giorno (calcolata in due modi) |
| Mangiato (`eaten`) | **V** | `meal_log` collegato alla voce | mangiate = pasti registrati |
| Dispensa (`shop.pantry`) | **V** | un movimento `correction-add` per cibo, giorno dell'export; scadenze (`exp`) non mappate | n. alimenti e quantità totale |
| Movimenti/acquisti (`shop.buys`) | **G** | quarantena riga per riga («storico spesa: V1.1», L215) | – |
| Lista della spesa (`shop.checked`, UI) | **D** | stato di schermata, non dato (saltato) | – |
| Extra della spesa (`shop.extras`) | **I** | `shopping_extras`; stimati senza prezzo → avviso | nessuna |
| Prezzi (`shop.prices`) | **I** | `food_prices` come osservati (SNW-318); prezzi per negozio e storico non importati (avviso) | nessuna |
| Scontrini (`receipts`, `rcMap`) | **D** | scontrino da foto rimosso (G3) | – |
| Check-in: peso e % grasso (`logm.weight/bf`, `body.w`) | **V** | `weigh_ins` (uno al giorno, il registro vince su `body.w`); pesi stimati e senza origine → quarantena (scelta in anteprima) | giorni con peso + somma kg |
| Composizione corporea (misure `body.m`) | **V** | `body_measurements` (10 punti) | mostrate = importate + quarantena; somma cm |
| Benessere (riposo, HRV, sonno misurato, acqua, diario `jr`) | **V** | `daily_wellness`; DOMS per zona → `soreness_days` (solo `quads` e i nomi dei gruppi di Sinew, il resto in quarantena); «sensazione» → quarantena | valori mostrati = campi + quarantena; somme acqua e FC |
| Pisolini / batteria / stima del sonno | **D** | rimossi (G3) | – |
| Allenamenti fatti (`logm.workouts`) | **V** | `activities` (una fonte per sessione, id intervals.icu condiviso); registrazioni del player (`wsess`) → quarantena (la seduta è comunque un'attività) | sedute = attività + quarantena + riposi; minuti totali |
| Allenamenti pianificati (`logm.planned`) | **I** | `planned_workouts` (con `externalId`) | nessuna |
| Registro/massimali (`train.calis/pbs/tests/circuitLog`) | **V** | `personal_records` solo se erano record quando registrati; `topSets` e test di corsa non-gara → quarantena | righe = record + non-record + quarantena |
| Rifiuti del player (`wsess[].rec[].no`) | **I** | `record_dismissals` | nessuna |
| Obiettivi (`train.goals`) | **I** | solo peso e % grasso → `goals`; corsa/ripetizioni/1RM/tenute/vita → quarantena | nessuna |
| Integratori (`settings.supps`) e assunzioni (`logm...days[].supp`) | **I** (nuova) | collezioni `supplements` e `supplement_intakes` (forma verificata, vedi sotto); voce illeggibile o assunzione di un integratore non piu in elenco → quarantena riga per riga | nessuna (conteggi nell'anteprima) |
| Altri campi del giorno | **G** | quarantena per giorno (`#log`) | – |
| Profilo (sesso, nascita, altezza) | **V** | `profile`; profilo predefinito mai digitato → saltato | campi digitati = importati + quarantena |
| Obiettivo giornaliero (`settings.types/schedule/intensity/carbShare`) | **I** (nuova) | `nutrition_targets` **solo se scelto nell'anteprima** (media della settimana o un tipo di giorno; valore di Engine come minimo, massimo +5% di tolleranza modificabile, kcal «dichiarate»); tabella completa in quarantena (`settings#targets`); obiettivi «smart» → niente | test a doppio calcolo (cifre a mano + proprieta) |
| Altre impostazioni (pasti, preferenze, parametri di energia, altro) | **G** | quarantena in gruppi con motivo e «Cosa fare»: `settings#meals`, `#preferences`, `#energy`, `#other` (chiavi API tolte, avviso); SNW-941/942/946 | – |
| Chiavi API | **D** | mai importate né tenute in quarantena (SNW-242: si reinseriscono sul dispositivo) | – |
| **Foto dei progressi** | **I** (nuova) | miniature sul dispositivo + record `progress_photos`; formato verificato sul sorgente (vedi sotto) | conteggio nel rapporto; test unitari + e2e |
| Note/diario (`jr.n`) | **V** | nota di 140 caratteri nel benessere; più lunga → quarantena | col benessere |

## Foto dei progressi (nuovo, 10/11)
- **Formato Engine: VERIFICATO sul sorgente (sola lettura, 12/11/2026)**, funzioni `photoAdd`, `photosData`, `backupData`, `rs-go`, `dataBlob` di `source/engine.html`:
  - `body.photos` = lista di `{ id, date: "AAAA-MM-GG", pose: "front"|"side"|"back", w: kg|null, cloud?: "<uid>/<id>.jpg" }`. `id` = `ph` + base36 (data e casuale); `w` = peso del giorno (non letto: la pesata ha il suo record); `cloud` = percorso nel bucket privato Supabase `progress` (mai letto né scritto da Sinew). Un'unica foto per (giorno, posa): Engine sostituisce la vecchia.
  - Le immagini **non stanno in `body.photos`**: stanno nell'IndexedDB `engine-photos` (store `p`, chiave = `id`, Blob JPEG lato <= 1280 px, qualita 0,84) e, con l'accesso eseguito, nel bucket `progress`. **Il backup le contiene solo se «Include progress photos» e attivo (di serie e spento)**: allora il file ha un campo di primo livello `photos` = `{ [id]: "data:image/(jpeg|png|webp);base64,..." }`, e `photosData()` scarica prima dal cloud di Engine quelle che mancano su quel dispositivo. Non esiste altro formato (nessun percorso, nessun URL nel file).
  - Il lettore (`legacy-photos.ts`) legge esattamente questo (join `photos[id]` con `body.photos[{id,date,pose}]`) e conserva le varianti tolleranti che aveva (chiavi con giorno/vista, voci-oggetto, mappe per vista) come tolleranza, non come specifica. Viste: front/side/back; altro → «other» con avviso. Immagini solo `data:image/...;base64`.
- **Foto senza immagine nel file** (backup senza l'opzione): ogni voce di `body.photos` va in **quarantena** con il motivo «esportato senza Include progress photos» e l'azione: in Engine, Impostazioni › Backup, attivare «Include progress photos» e riesportare (con l'accesso eseguito Engine scarica da solo le foto mancanti dal suo cloud), poi reimportare. **Il vecchio Supabase non si legge mai**: il caso d'uso e coperto dal riesporta (SNW-921 chiusa senza accesso al cloud).
- Ogni immagine diventa una **miniatura** (WebP/JPEG, ≤ 256 KB, lato ≤ 512 px) con la stessa funzione delle foto degli alimenti; è salvata sul dispositivo e messa in coda per la **cartella privata dell'utente** (`<uid>/progress/<id>.webp`, stesso bucket e RLS degli alimenti, ADR 0009). Il record `progress_photos` (id deterministico da giorno+vista) contiene solo la descrizione: **l'immagine non entra mai in record, backup, quarantena, log o rapporto** (test di proprietà su input ostili).
- Rimport: una foto con record esistente non si rifà (anche se l'utente l'ha cancellata: la sua scelta vale); una fallita (illeggibile, troppo grande) va in quarantena con motivo e si riprova.
- Una schermata «Foto» non c'è: l'importazione si verifica dal rapporto (miniature create / già presenti / cancellate / non riuscite) e dai test e2e; la schermata è SNW-920.

## Resilienza dell'importazione
- Il file si legge in memoria, mai in rete, mai modificato. Scrittura a blocchi con barra di avanzamento e **Interrompi** (si ferma dopo il pezzo in corso; niente quarantena né orfani a metà; **Riprendi** completa senza doppioni).
- Idempotenza per record (impronta e marche di possesso, ADR 0005) — testata su memoria e IndexedDB; ora anche per le foto.
- Rapporto finale: per famiglia (importati, quarantena, tolti per decisione, non dati), foto, esito; anteprima con motivo **e azione suggerita** per ogni gruppo di scarti. Il rapporto condivisibile contiene solo conteggi e codici.
- Limite noto: la pianificazione (`planLegacyImport`) è sincrona nel thread principale (SNW-922).

## Cosa controllare sul proprio backup (senza incollarlo in chat)
1. Anteprima: il numero di «Foto dei progressi» è quello che ti aspetti? Se è 0 e hai foto, quasi certamente il backup è stato esportato senza «Include progress photos» (di serie è spento): riesporta con l'opzione attiva.
2. «Confronto con il vecchio Engine»: i controlli rossi devono avere una spiegazione nella quarantena.
3. Quarantena: leggi il motivo e l'azione di ogni gruppo; «foto elencata ma senza immagine nel file» = riesportare da Engine con «Include progress photos».
4. Dopo l'import: «Miniature create» = foto attese; «Non riuscite» = 0 (altrimenti guarda Impostazioni › Dati).
5. Ripeti l'importazione: tutto deve risultare «Già presente» e 0 nuovi.

## Obiettivi, quarantena e conflitti (SNW-924/925, 11/11)
- **Verificato sul sorgente di Engine (sola lettura)**: il giorno ha un tipo (macro P/C/G in grammi), il calendario settimanale dà tipo e livello a ogni giorno, il livello (non nei giorni di riposo) sposta l'energia di una percentuale ripartita tra carboidrati (`carbShare`) e grassi, mai sotto 0; kcal = 4P + 4C + 9G sui valori non arrotondati. Con `fit.targetMode = "smart"` gli obiettivi erano calcolati ogni giorno: nessuna tabella fissa. Sinew ha **un solo** record di limiti: per questo la persona **sceglie** nell'anteprima (media della settimana, un tipo di giorno, oppure niente); senza scelta non si importa nulla. Differenza dichiarata: Engine aveva un valore puntuale, Sinew un intervallo. **Decisione dell'utente (a), SNW-946 (12/11):** il valore di Engine resta il minimo e il massimo e il valore + una tolleranza, di serie **+5%** su kcal e su ogni macro con limite (arrotondata all'unita, mai sopra il limite del record); l'anteprima la dichiara («Engine dava un valore: lo uso come traguardo con tolleranza +5%») e la fa scegliere tra Esatto (minimo = massimo), +5%, +10%, +15% prima di confermare; la conferma la ripete. Test: cifre a mano (2360 kcal → 2478, P 126 → 132, C 314 → 330, G 67 → 70) e proprieta con una seconda strada di calcolo (aritmetica intera sui centesimi).
- **Test indipendente**: cifre calcolate a mano (70 kg, calendario predefinito: settimana 2360 kcal, P 126, C 314, G 67) e proprieta con una seconda strada (kcal del giorno = base x (1 + livello %)), piu il caso in cui il limite a 0 agisce.
- **Quarantena** (`/settings/import/quarantine`, anche da Impostazioni › Dati e dal rapporto): righe per famiglia e motivo con «Cosa fare», dettaglio a pagine, **Ignora** (una riga o un gruppo, con conferma; resta ignorata finche la riga vecchia e uguale: un segno in `legacy_imports`, sincronizzato, che non conta come «non piu nel file»), **Scarica come JSON** (payload con valori di campi tipo chiave/token/password rimossi, immagini e testi molto lunghi tolti: seconda serratura, l'importatore non li fa gia entrare), **Riprova con il file** (porta a scegliere di nuovo il backup: una riga la cui voce di origine ora diventa un record esce dalla quarantena da sola).
- **Conflitti**: un record modificato (o eliminato) in Sinew mentre la riga vecchia e cambiata resta com'e; la versione di Engine aspetta nella quarantena (`import-conflict`, non sincronizzata). La schermata mostra i campi che differiscono e offre **Tieni il mio**, **Prendi quello di Engine** (un record eliminato torna) e, solo per alimenti e ricette, **Tienili entrambi** (copia con «(Engine)» nel nome, id derivato: mai due volte). Qualunque scelta registra la versione di Engine come «vista»: il prossimo import non e di nuovo un conflitto.
- **Non fatto**: preferenze e pasti (SNW-941), tabella per giorno (SNW-942), riprova per riga (SNW-943), «entrambi» per altre collezioni (SNW-944).

## Integratori (SNW-923/940, verificato sul sorgente di Engine il 12/11)
- **Forma reale** (`SUPPS`, `suppSlots`, `supp-save`, `supp-tick`): la chiave e `settings.supps` (non `settings.fit.supps`), una lista di `{ id: "sp"+base36, name, dose: testo libero, times: ["HH:MM" | "~b" "~b+" "~l" "~l+" "~d" "~d+" "~bed"], days: [] (ogni giorno) o giorni 0 = lunedi ... 6 = domenica, stock: intero | null, withFood, on (false = in pausa), since: "AAAA-MM-GG" }`. Senza nome Engine non la mostra (si salta). Senza `times` vale una dose alle 08:00. I token `~` sono momenti legati agli orari dei pasti (`settings.mealTimes`, per ora in quarantena: SNW-1101).
- Le assunzioni stanno nel diario: `logm[mese].days[giorno].supp = { "<id>@<orario>": "HH:MM" | "late" }` (`late` = spuntata in un giorno passato). La chiave unisce l'id della definizione e il token dell'orario; Engine scala la scorta di 1 a ogni spunta (il valore importato e quello del file).
- **Sinew**: `supplements` (nome, dose come etichetta, orari, giorni, scorta, con cibo, attivo, dal giorno) e `supplement_intakes` (giorno, integratore, orario-token, preso alle): dominio (`createSupplement`, `createSupplementIntake`), ponte Zod, tabelle di export, backup/sync come ogni collezione. Gli id sono deterministici dal percorso di Engine (reimportare non duplica). Il mapper e `legacy-supplements.ts`: voce illeggibile (orario non valido, scorta negativa, id mancante o doppio) e assunzione senza integratore in elenco → quarantena riga per riga con motivo e azione; nessuno dei due finisce piu nei gruppi `settings#other` e `#log`.
- La schermata per vedere e spuntare gli integratori c'e (SNW-1100, vedi in fondo): i dati sono salvi, sincronizzati ed esportabili.

## Integratori: dalla migrazione alla schermata (SNW-1100, 13/11/2026)
Le collezioni `supplements` e `supplement_intakes` importate da Engine hanno ora la loro UI: `/checkin/supplements` (dentro «Corpo > Check-in», raggiunta da una riga quieta in Oggi e nel Check-in). Funzioni pure in `packages/domain/src/supplement-schedule.ts` (orari da token, stato delle dosi, scorta, aderenza a 7 giorni). Comportamenti di Engine portati: spunta a un tocco con orario (`late` per un giorno passato), scorta che scende a ogni spunta e torna con l'annulla, aderenza. Scelte di Sinew dichiarate: orari predefiniti dei pasti 07:30/12:30/19:30/22:30 e «dopo» = +30 minuti (finché SNW-1101 non li rende un'impostazione), «scorta bassa» sotto 7 giorni di dosi, nessuna notifica push (V1.1, SNW-138). Non ancora portati: «scorta bassa -> lista della spesa» (SNW-1171), serie di giorni (SNW-1172).

## Prova dell'importazione (24/12/2026, claim `engine-import-proof`)
Strumenti: `test-support/legacy-large-fixture.ts` (file sintetico di 2 anni: ~220 alimenti, 60 ricette, 730 giorni di piano e registro, ~5000 voci, con caratteri speciali, unità miste, date con fuso +14, `null` e 0, duplicati, riferimenti rotti, valori fuori scala, giorni non di calendario, numeri come testo, formati v1/v2 «Fuel»), `legacy-large.test.ts` (validità, nessuna perdita silenziosa, idempotenza, interruzione, annullamento, fuzz, tempo), `legacy-compare.ts` (confronto Engine→Sinew), `legacy-undo.ts` (annullamento).

**Bug trovati e corretti (con test prima):**
1. Le voci rapide «solo calorie» (~7% dei pasti in un registro usato) finivano in quarantena: i kcal non entravano nei totali. Ora sono energia libera (piano e registro).
2. Il controllo di parità «voci del piano» segnava come mancanti le voci dei giorni in quarantena intera (chiave non di calendario).
3. Dopo un annullamento, reimportare avrebbe dato falsi conflitti sui record tolti: ora si ricreano.

**Confronto Engine→Sinew** (dato Engine con formula Engine; dato importato con `dayTotals`/`logDayTotals`/peso/attività): ogni differenza ha una causa. Sul file grande: differenze non spiegate = 0.
| Numero | Prima (Engine) | Dopo (Sinew) | Causa attesa |
|---|---|---|---|
| kcal/macro di un giorno con ricetta mangiata | somma dall'istantanea (`snap`) al momento del pasto | ricetta attuale | decisione: il registro segue la ricetta attuale; l'istantanea resta in quarantena (`recipe-snapshot`) |
| kcal/macro di un giorno con voci scartate | include la voce | non la include | voce in quarantena col motivo (`quarantined-entries`) |
| peso medio della settimana | media di tutti i pesi | media dei pesi con origine nota | pesi senza origine/stimati in quarantena |
| distanza | somma `km` | somma dei metri importati | sedute in quarantena |
| passi | somma `steps` | 0 | importati in `daily_steps` con fonte «user» (0 = non registrato, scartato; valori non interi o negativi in quarantena) |
Nessuna formula cambia per «evidenza migliore» in questa fase: le differenze sono di perimetro, non di formula.

**Cosa NON viene importato e perché** (coerente con `LEGACY_MAP.csv`): altri campi del giorno senza collezione (quarantena `#log`); storico acquisti, prezzi per negozio e storico prezzi (V1.1); scadenze della dispensa; istantanee di ricette cambiate (restano in quarantena); registrazioni del player, DOMS per zone non mappate, «sensazione» dell'allenamento; obiettivi non di peso; impostazioni di energia e preferenze (quarantena in gruppi); batteria/pisolini/stima del sonno/scontrini/contatore flessioni (scartati per decisione G3); chiavi API (mai). Foto: solo se il backup è stato esportato con «Include progress photos».

**Non provato:** nessun backup reale (vietato in repo e in chat): le prove sono su file sintetici costruiti dal formato documentato in `legacy-import.ts`; il sorgente di Engine non era raggiungibile da questa sessione (accesso al repository non abilitato), quindi il formato è quello già verificato da `beta-engine-migration`. Il vero collaudo è l'importazione del file dell'utente seguendo `docs/ENGINE_IMPORT_GUIDE.md`.
