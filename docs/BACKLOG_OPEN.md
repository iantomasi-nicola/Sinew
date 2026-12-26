# Backlog aperto — triage del 26/12/2026

Base: ramo di integrazione a `68a6e7a`. Fonte: `docs/LEGACY_MAP.csv` (non modificata). Solo lettura del codice: nessun test, build o schermata eseguiti per questo documento.

## 1. Sintesi

| Gruppo | Righe |
|---|---|
| **A** — fattibili subito dall'AI | **196** (100 S, 91 M, 5 L) |
| **B** — serve una decisione di prodotto | **30** |
| **C** — servono servizi, chiavi o dispositivi reali | **53** |
| **D** — rimandate per scelta o in attesa di fonti | **55** |
| Difetti visivi da riguardare a schermo | 36 |
| Doppioni di una riga A | 26 |
| Prenotate da altri rami attivi | 3 |
| Regole di processo | 6 |
| Scartate | 26 |
| **Fatte** | **339** (170 già segnate nella mappa, 169 trovate nel codice ma non segnate) |
| **Totale con una versione assegnata** | **770** |

Stime relative: S = un punto solo, pochi file; M = dominio e interfaccia insieme, o un flusso intero; L = tocca il modello dei dati o più schermate.

**Quanto è solido.** Le righe A hanno accanto ciò che è stato visto, o non trovato, nel codice. «Non trovato» viene da ricerche di testo: chi prende una riga verifica prima che manchi davvero. Le righe «fatte» trovate nel codice esistono, ma non sono state provate a schermo; quelle già segnate nella mappa sono state controllate solo a campione.

**Le quattro cose che contano di più**
1. `exportTables`/`toCsv` e `compareEngineToSinew` sono scritti e provati, ma nessuna schermata li usa (4005, 3002).
2. Un solo pasto con un alimento eliminato fa fallire l'intero riepilogo alimentare (316).
3. Le scadenze in Dispensa non esistono nemmeno nel dominio (300).
4. Alimento e prezzo si salvano in due scritture separate (335).

| Lotto | Area | Righe A | Modello |
|---|---|---|---|
| 1 | Spesa e Dispensa | 10 | Sonnet High |
| 2 | Piano pasti | 25 | Sonnet High |
| 3 | Oggi, Integratori e Promemoria | 9 | Sonnet Medium |
| 4 | Check-in, Energia, Progressi | 17 | Sonnet High |
| 5 | Alimenti e Ricette | 17 | Sonnet Medium |
| 6 | Foto prodotto, AI e fonti | 17 | Sonnet High |
| 7 | Allenamenti | 26 | Sonnet High |
| 8 | Calendario, Report, Abitudini, Salute | 18 | Sonnet Medium |
| 9 | Importazione Engine, dati e sincronizzazione | 20 | Sonnet High |
| 10 | Sistema UI, guscio, gesti, qualità | 37 | Sonnet High |

## 2. B — decisioni da prendere (da compilare)

Senza risposta vale il valore predefinito. Nessuna blocca i lotti.

```text
051  Strategie di spesa con nome (economica/normale/premium)?   Consiglio: no, bastano priorità al costo e tetto.  Predefinito: no        → ____
305  Extra della spesa in una collezione propria?               Consiglio: sì, separa desideri e consumi.          Predefinito: resta così → ____
306  Valute oltre all'euro (vale anche per 336 e 504)?          Consiglio: no.                                     Predefinito: solo EUR   → ____
336  Negozio e offerta su ogni prezzo osservato?                Consiglio: sì, negozio facoltativo.                Predefinito: no         → ____
347  Tenere le foto scattate a etichette e prodotti?            Consiglio: solo con un tocco «Tieni».              Predefinito: no         → ____
440  Soglia di corsa (LT1/VT1/GET) scritta a mano nel profilo?  Consiglio: sì, con data e metodo.                  Predefinito: no         → ____
500  Provenienza per ogni campo dell'alimento (con migrazione)? Consiglio: sì, dopo la 2.0, con ADR.               Predefinito: rimandata  → ____
604  Ricetta trascinata: ultima dose usata invece di 1 porzione? Consiglio: no, 1 porzione è prevedibile.          Predefinito: 1 porzione → ____
764  Esito mostrato dentro il foglio invece che sotto?          Consiglio: decidere dopo il collaudo.              Predefinito: resta così → ____
931  Esportare anche le miniature delle foto dei progressi?     Consiglio: no, per riservatezza.                   Predefinito: no         → ____
951  Pulsante «Compensa il resto del giorno» dopo uno sgarro?   Consiglio: sì, solo come proposta.                 Predefinito: no         → ____
963  TDEE fattoriale come base se manca quello osservato?       Consiglio: sì, dichiarato come stima.              Predefinito: no         → ____
1043 Peso dal foglio del giorno nel Calendario?                 Consiglio: no, c'è già su Oggi.                    Predefinito: no         → ____
1071 Lista «Primi passi» al primo avvio?                        Consiglio: sì, breve e richiudibile.               Predefinito: no         → ____
201  Inviare peso e grasso della bilancia a intervals.icu?      Consiglio: sì, solo peso, a richiesta.             Predefinito: no         → ____
2111 Pull request obbligatorie su main?                         Consiglio: sì, dopo la 2.0.                        Predefinito: no         → ____
3103 Check-in «ripeti ieri» per acqua e nota?                   Consiglio: no.                                     Predefinito: no         → ____
3201 Cancellare i vecchi dati delle gare?                       Consiglio: sì, dopo un backup.                     Predefinito: si tengono → ____
3602 Eliminare allenamenti anche su intervals.icu?              Consiglio: no.                                     Predefinito: no         → ____
4103 Mappa con sfondo (le coordinate escono dal dispositivo)?   Consiglio: no.                                     Predefinito: no         → ____
4104 Blocchi di allenamento con nome e date, senza consigli?    Consiglio: sì, solo descrittivi.                   Predefinito: no         → ____
4202 Seconda base dati per i codici a barre?                    Consiglio: no, copre poco l'Italia.                Predefinito: no         → ____
4206 Pasti ricorrenti proposti anche nei giorni passati?        Consiglio: no; ma «Riempi» ne tenga conto.         Predefinito: no / no    → ____
4301 Condivisione con allenatore o nutrizionista?               Consiglio: PDF, non accesso online.                Predefinito: no         → ____
4302 App per orologio (quale)?                                  Consiglio: no, basta intervals.icu.                Predefinito: no         → ____
4304 L'Assistente ricorda la conversazione (più dati inviati)?  Consiglio: no.                                     Predefinito: no         → ____
4305 Altri servizi AI oltre a Gemini (quale)?                   Consiglio: no.                                     Predefinito: no         → ____
5306 Invito a creare l'account?                                 Consiglio: solo in Impostazioni.                   Predefinito: nessuno    → ____
5401 Periodi oltre il massimo attuale negli Andamenti?          Consiglio: no; «dall'ultima gara» si scarta.       Predefinito: no         → ____
```

La 504 si decide con la 306.

## 3. A — i lotti

Ordinati per valore per l'utente. Il lotto 10 è l'ultimo per valore ma consegna per primo i componenti condivisi.

**Ordine di avvio.** Subito: 1, 2, 4, 7, 8, 9, 10. Dopo l'integrazione di `ai/ux/keys-route`: 5 e 6. Dopo `keys-route` e `ai/polish/layout-6`: 3.

**File condivisi.** Le cartelle dei lotti non si sovrappongono. Restano comuni alcuni elenchi: `packages/domain/src/index.ts`, `packages/data/src/{index,app-schemas,local-names,export-tables}.ts`, `apps/web/src/routes.tsx`, la tabella dei gesti e `docs/LEGACY_MAP.csv`. Vi si aggiungono solo righe proprie; chi integra unisce un lotto alla volta. La mappa la aggiorna solo chi integra.

### Regole comuni a tutti i prompt

1. **Confini.** Lavora solo nel tuo worktree e nei file del tuo lotto. Se serve altro, non toccarlo: scrivilo nel report. Niente push, pull request, deploy, force-push o reset distruttivi. Mai `git stash` senza etichetta.
2. **Prenotazione.** Crea `docs/claims/<ramo>.md` (task, owner, branch, paths, status, progress) e fanne il primo commit. Avanzamento ogni 5% lì e al coordinatore con SendMessage (`to: "main"`).
3. **Prima verifica che la riga sia ancora aperta**: leggi il codice, non solo questa tabella. Se è già fatta, scrivi dove e passa oltre.
4. **Prima il test che fallisce, poi il codice.** Unit nel pacchetto, più un test e2e Playwright a 390, 820 e 1440 per ogni flusso cambiato, su una porta tua.
5. **Dati.** Ogni ingresso passa da Zod; l'invalido va in quarantena con un messaggio. `null` non è zero. Una collezione nuova entra in `ALL_COLLECTION_NAMES`, nelle tabelle di export e nel test `backup-every-collection.test.ts`. Dominio puro, senza UI, rete o storage.
6. **Scienza.** Solo formule già in `docs/SCIENTIFIC_METHODS.md`. Se ne manca una, fermati su quella riga. Dichiara prima/dopo dei numeri dell'utente che cambiano.
7. **Interfaccia.** Solo componenti di `@sinew/ui` e token; niente `!important`, blu, colori o px sciolti. Ogni schermata e foglio è una rotta. Testi in italiano e inglese. Bersagli di almeno 44 px. Ogni azione che scrive ha il suo Annulla.
8. **Peso.** Prima visita entro 208 KB gzip (ora 202,3): schermate, testi e schemi nuovi si caricano a richiesta. Il limite non si alza.
9. **Segreti.** Mai chiavi, backup reali o dati personali in git, log, test o report: solo dati sintetici. Engine e il suo Supabase non si toccano.
10. **Codice.** TypeScript strict, niente `any`, niente codice morto o doppio: se sostituisci, elimina il vecchio. Nessuna dipendenza nuova. Un test non si indebolisce per farlo passare.
11. **Commit** piccoli, Conventional Commits in inglese, con le righe di attribuzione della sessione. Effort mai oltre High.
12. **Alla fine** esegui `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, il controllo del peso e i test e2e toccati. Guarda gli screenshot alle tre larghezze con occhio critico e correggi i difetti.
13. **Report in italiano:** righe chiuse con la prova, righe non chiuse e perché, comandi eseguiti con l'esito, numeri che cambiano, difetti visti, percorso degli screenshot, modifiche richieste ad altri lotti.

### Lotto 1 — Spesa e Dispensa

10 righe (5 S, 4 M, 1 L) · modello: Sonnet High (la parte di dominio della 300: Opus Medium) · ramo `ai/v2x/shopping-pantry`

**File:** `apps/web/src/features/shopping`, `apps/web/src/features/pantry`; `packages/domain/src/{ledger,projection,shopping}.ts` e un nuovo file per le scadenze; test e2e `pantry-*` e `shopping-*`.

**Dipendenze:** Lo swipe della 1601 aspetta il secondo verso delle righe (lotto 10, prima consegna). La 1171 legge gli integratori ma non ne modifica il codice; dopo la 1173 (lotto 3) va riverificata.

| SNW | Stima | Che cosa | Stato nel codice |
|---|---|---|---|
| 300 (+ 050, 1103) | L | Dispensa: scadenze e lotti (utente: «scadenze se il dominio le ha»): il dominio non le modella (ADR 0008 «V1.1»), quindi la schermata /pantry non le mostra; da… | nessuna scadenza, lotto o confezione aperta nel dominio (ledger, food) |
| 841 | M | Sostituire un ingrediente dentro una ricetta dalla lista (i pasti che usano il prodotto tramite ricetta oggi si contano ma non si riscrivono dal foglio «Sostituisci»… | substitute.ts non tocca gli ingredienti delle ricette |
| 842 | M | Gestione degli extra non alimentari ricorrenti: modificare nome, prezzo e ripetizione di un extra esistente, vedere quelli in attesa del prossimo acquisto con… | la ricorrenza si imposta solo alla creazione (shopping/AddSheet.tsx) |
| 843 | M | Modalità al supermercato: ordinare le corsie nell'ordine del proprio negozio (trascinando) e ricordarlo per negozio; oggi l'ordine è quello fisso di AISLES (resto di… | ordine `AISLES` fisso in Shopping.tsx:74 e StoreMode.tsx:58 |
| 622 | S | Dispensa: «finisce il…» oltre la finestra di 7 giorni e proiezione a una data X scelta (resto di SNW-011); oggi solo il primo giorno scoperto dal piano nei prossimi 7… | avviso «finisce il» limitato alla finestra breve |
| 1601 | S | Spesa: swipe verso la fine = togli dalla lista (solo le voci aggiunte a mano: quelle derivate dal piano si tolgono dal piano), con Annulla; tasti Spazio (spunta) e… | nella tabella dei gesti la Spesa ha solo «comprato» e «rimetti»; nessun tasto |
| 1602 | S | Dispensa: tasti da tastiera sulla riga (Canc = finito, con Annulla) e «scarta» (spreco) come azione secondaria con conferma dove non è annullabile | nessun tasto sulle righe, nessuna azione «scarta» |
| 1171 | S | Integratori: «scorta bassa -> lista della spesa» (supp-shop di Engine): aggiungere l'integratore come voce extra della Spesa (shopping_extras) con un tocco dal avviso… | nessuna riga di Spesa da una scorta bassa di integratori |
| 552 | S | Nutri-Score nei selettori restanti (Piano: AddSheet con le Chip, Dispensa, Spesa) e inserimento/rimozione della lettera a mano nel modulo alimento (parte ancora… | lettera Nutri-Score assente in Dispensa e Spesa |
| 303 | M | Un solo motore: portare nel dominio la colla oggi in apps/web/src/features/pantry/kitchen.ts e in packages/data/src/test-support/v05-flow.ts (stockSpec da Food, mappa… | la colla è ancora in pantry/kitchen.ts; valore basso, per ultima |

Da riguardare a schermo, non dimostrabili leggendo il codice: 1054, 1073.

**Prompt**

```text
Sei un sub-agente di Sinew. Lotto 1: Spesa e Dispensa.
Modello: Sonnet High (la parte di dominio della 300: Opus Medium). Ramo locale: ai/v2x/shopping-pantry, dal ramo di integrazione aggiornato.
Leggi CLAUDE.md, docs/BACKLOG_OPEN.md (§3 «Regole comuni» e la tabella del lotto 1), docs/UI_PLAYBOOK.md.
File tuoi, e solo questi: apps/web/src/features/shopping, apps/web/src/features/pantry; packages/domain/src/{ledger,projection,shopping}.ts e un nuovo file per le scadenze; test e2e pantry-* e shopping-*.
Dipendenze: Lo swipe della 1601 aspetta il secondo verso delle righe (lotto 10, prima consegna). La 1171 legge gli integratori ma non ne modifica il codice; dopo la 1173 (lotto 3) va riverificata.
Obiettivo: sapere cosa scade, spendere meno tocchi in negozio e in casa.
Ordine: 300 (con 050 e 1103), 843, 842, 841, 622, 1171, 552, 1601/1602, 303.
- 300: prima il dominio puro (lotto con scadenza e apertura facoltative; null = «non dichiarata», mai «non scade»), poi il record Zod, poi l'interfaccia. I movimenti già salvati restano validi senza migrazione distruttiva. Uscita dalla scorta: prima ciò che scade prima, regola dichiarata a schermo.
- 841: la sostituzione vale solo per quella spesa o per quel giorno; la ricetta salvata non cambia.
- 843: l'ordine delle corsie è uno solo, letto da Shopping e StoreMode.
- 552: solo Dispensa e Spesa; il selettore del Piano è del lotto 2.
Da riguardare a schermo a 390/820/1440, correggendo solo i difetti che vedi: 1054, 1073.
Chiudi con il report chiesto nelle Regole comuni.
```

### Lotto 2 — Piano pasti

25 righe (13 S, 11 M, 1 L) · modello: Sonnet High · ramo `ai/v2x/meal-plan`

**File:** `apps/web/src/features/mealplan`, `apps/web/src/history`; `packages/domain/src/{mealplan,autoplan,fillplan,weektemplate,recurring}.ts`; `packages/data/src/{fill-preferences,template,recurring}-records.ts` e una nuova collezione di preferenze; test e2e `mealplan*`/`plan*`.

**Dipendenze:** «Scade prima» della 1012 aspetta la 300 (lotto 1): fai subito l'interruttore «ignora la dispensa». Il lotto 9 importa le preferenze di Engine dopo la 941.

| SNW | Stima | Che cosa | Stato nel codice |
|---|---|---|---|
| 1460 | L | Piano pasti: «Sostituisci con…» di un alimento o ricetta con un equivalente (stessi macro entro una tolleranza, stessa categoria, preferendo ciò che c'è in dispensa)… | nessun «Sostituisci con…» equivalente |
| 3101 | M | Alimenti preferiti: collezione sincronizzata (schema Zod), swipe «Preferito» e filtro nel selettore del Piano (il dominio ha già il filtro per preferiti ma manca il… | nessuna collezione di preferiti; autoplan.ts ha già `favouriteFoods` |
| 941 | M | Preferenze alimentari e pasti di Engine (dieta, cibi da evitare, cucine, varieta, passo, dosi ricordate, pasti attivi con quota del giorno): nuovo posto in Sinew… | preferenze alimentari di Engine in quarantena: serve la stessa collezione di 3101 (la mappatura la fa il lotto 9) |
| 1011 | M | Riempi verso i limiti: alimenti e ricette da escludere (excludedFoods/excludedRecipes) dal foglio o da un preferito/escluso nella scheda; il dominio li accetta e li… | `excludedFoods` pronto nel dominio, nessuna schermata lo usa |
| 1012 | M | Riempi verso i limiti: la dispensa è sempre preferita (peso predefinito di autoPlan); mostrare quali voci vengono dalla dispensa, preferire ciò che scade prima e… | manca l'interruttore «ignora la dispensa»; «scade prima» dopo la 300 |
| 1010 | M | Riempi verso i limiti: una ricetta copre UNA parte (il suo ruolo); una ricetta «pasto intero» (più ruoli, o che sostituisce tutte le parti del pasto) non è ancora… | una ricetta copre un solo ruolo |
| 1013 | S | Quote dei pasti: «Ripristina predefinite» cancella subito il record senza un «Annulla»; aggiungere l annullamento con snackbar come per i modelli settimana | nessun Annulla dopo «Ripristina predefinite» (SharesSheet) |
| 1014 | S | Perché non arrivo al limite: la tolleranza del 10 % sotto il traguardo (FILL_SHORT_TOLERANCE) è una scelta ingegneristica fissa; dichiararla nel foglio; con limiti… | tolleranza del 10 % non dichiarata nel foglio |
| 640 | M | Mangiato fuori piano: preferiti e ricorrenti («il solito spuntino», kcal libere con etichetta) a un solo tocco; oggi «Ho mangiato altro» apre un foglio (link + Registra) | preferiti fuori piano, dipende da 3101 |
| 642 | S | Cambiare la quantità di una voce GIÀ segnata mangiata senza togliere la spunta (oggi: togli la spunta e rifai con «Altra dose»; movimento di correzione in dispensa) | EatSheet.tsx:40: una voce già mangiata non si corregge |
| 3104 | S | Quantità suggerita del selettore del Piano: oggi guarda l'ultima voce del PIANO; dovrebbe guardare anche l'ultimo MANGIATO (log fuori piano) per «Ho mangiato di nuovo» | mealplan.ts:431 guarda solo il piano, non il mangiato |
| 681 | S | Montare QuickAddFood anche nel Piano pasti e in Oggi (props exclude/offQuery già pronte); decidere dove tornare dopo il salvataggio (oggi /foods) | QuickAddFood non montato nel selettore del Piano |
| 4205 | M | Pasti ricorrenti: proposta anche nella vista Settimana (oggi solo nella vista Giorno) e in «Oggi» con conferma a un tocco; porzioni diverse per giorno; modifica degli… | ricorrenti presenti su Oggi, non nella vista Settimana |
| 820 | S | Modelli di settimana: «Aggiorna con la settimana corrente» e «Duplica» un modello (oggi si salva sempre un nuovo modello e si rinomina) | si salva solo un modello nuovo o si rinomina: mancano «aggiorna» e «duplica» |
| 821 | M | Applicare un modello a più settimane in un colpo (per esempio le prossime quattro) con l'anteprima per settimana e un solo annulla | un modello si applica a una settimana per volta |
| 824 | S | Scarto del mangiato sull'intera settimana nel Piano (somma dei sette giorni contro sette volte i limiti) e in Progress, con la copertura dei dati | totale mangiato solo per giorno, non per settimana |
| 952 | S | Sgarro pianificato: nella vista Settimana il giorno con uno sgarro non lo dichiara ancora (solo nel giorno); aggiungere un segno discreto con kcal | segno dello sgarro assente nella Settimana |
| 953 | S | Sgarro pianificato: nel foglio voce si modificano solo le kcal; etichetta, fonte e macro (anche per mangiarlo con kcal diverse dal piano) restano da rendere… | dello sgarro si modificano solo le kcal (ItemSheet.tsx:147) |
| 942 | M | Obiettivi per tipo di giorno (rest/forza/resistenza/ibrido + calendario settimanale + livelli di intensita) come dato di Sinew: oggi si sceglie UN numero (media o… | `targetsByDay` nel dominio senza salvataggio |
| 602 | M | Meal Plan: la libreria laterale accetta il rilascio solo nella settimana; aggiungere il rilascio sulle sezioni dei pasti della vista giorno e la ricerca con filtri… | trascinamento sulla vista Giorno e filtri della libreria |
| 763 | M | Piano pasti: trascinamento al tocco (tablet e telefono) di voci e giorni; oggi il drag HTML5 funziona solo con il mouse e l'alternativa al tocco è il foglio Giorno/Voce | trascinamento a tocco |
| 1457 | S | Piano pasti: swipe verso la fine = «segna mangiato» (completamento) con annulla, speculare al togli | swipe «mangiato» assente nel Piano |
| 1080 | S | Piano pasti settimana: stesso menu per pasto («⋯» con nomi) al posto delle icone Copia/Incolla delle celle, ora solo nella vista Giorno | la Settimana non usa il menu unico del pasto |
| 823 | S | Segni di sopra/sotto/nei limiti con icone vere dell'insieme di icone (oggi sono i glifi ▲ ▼ ✓ ? …, già con testo e numero) e tema alto contrasto per lo scarto | glifi ▲ ▼ ✓ ancora caratteri (Deltas.tsx:8) |
| 603 (+ 443) | S | SNW-443 parziale: la storia annulla/ripeti e ora un solo helper (apps/web/src/history/stepHistory.ts) per piano pasti e allenamenti; restano duplicati actions.commit… | `commit` duplicato in mealplan/actions.ts:12 e training/actions.ts:28 (il lotto 2 estrae, il 7 adotta) |

Da riguardare a schermo, non dimostrabili leggendo il codice: 1000, 1002, 1082, 1083, 1140, 1141, 1143, 1144.

**Prompt**

```text
Sei un sub-agente di Sinew. Lotto 2: Piano pasti.
Modello: Sonnet High. Ramo locale: ai/v2x/meal-plan, dal ramo di integrazione aggiornato.
Leggi CLAUDE.md, docs/BACKLOG_OPEN.md (§3 «Regole comuni» e la tabella del lotto 2), docs/UI_PLAYBOOK.md.
File tuoi, e solo questi: apps/web/src/features/mealplan, apps/web/src/history; packages/domain/src/{mealplan,autoplan,fillplan,weektemplate,recurring}.ts; packages/data/src/{fill-preferences,template,recurring}-records.ts e una nuova collezione di preferenze; test e2e mealplan*/plan*.
Dipendenze: «Scade prima» della 1012 aspetta la 300 (lotto 1): fai subito l'interruttore «ignora la dispensa». Il lotto 9 importa le preferenze di Engine dopo la 941.
Obiettivo: comporre e correggere il piano con meno tocchi.
Ordine: 3101 + 941 + 1011 (una sola collezione di preferiti ed esclusi), 1460, 642, 3104, 681, 640, 1012, 1010, 4205, 602, 763, 820/821, 824, 942, poi le piccole.
- 1460: proposta calcolata nel dominio con i limiti del giorno; la persona conferma, nulla si sostituisce da solo.
- 642: la correzione aggiorna consumo e dispensa insieme, in una scrittura sola, con Annulla.
- 763: il trascinamento a tocco non deve bloccare lo scorrimento; resta sempre l'alternativa da menu.
- 603: estrai qui l'unico commit condiviso; il lotto 7 lo adotta dopo la tua integrazione.
Da riguardare a schermo a 390/820/1440, correggendo solo i difetti che vedi: 1000, 1002, 1082, 1083, 1140, 1141, 1143, 1144.
Chiudi con il report chiesto nelle Regole comuni.
```

### Lotto 3 — Oggi, Integratori e Promemoria

9 righe (5 S, 4 M, 0 L) · modello: Sonnet Medium · ramo `ai/v2x/today`

**File:** `apps/web/src/features/today`, `apps/web/src/features/supplements`, `apps/web/src/features/nutrition/reminders`, `apps/web/src/routes/{Today,Go}.tsx`; `packages/domain/src/{supplement,supplement-schedule,reminders}.ts`; `packages/data/src/supplement-records.ts`; test e2e `today*`, `supplements*`, `reminders*`.

**Dipendenze:** **Parti dopo l'integrazione di `ai/polish/layout-6`** (tocca `features/today`) **e di `ai/ux/keys-route`** (tocca `routes/Go.tsx`).

| SNW | Stima | Che cosa | Stato nel codice |
|---|---|---|---|
| 138 | M | Sezione «Reminders» in Today (richiesta 24/10): una card con le righe del giorno per ora — integratori da spuntare, check-up in scadenza, scorte in esaurimento, «Eat befo | nessuna scheda «Promemoria» su Oggi (c'è solo quello del backup) |
| 1101 (+ 1175, 125) | M | Orari dei pasti (settings.mealTimes b/l/d/bed di Engine) come impostazione di Sinew: servono a risolvere i token «dopo pranzo» (~l+) degli integratori e i promemoria… | `DEFAULT_MEAL_TIMES` fisso (useSupplements.ts:67, Reminders.tsx) |
| 1172 | S | Integratori: serie di giorni completi (suppStreak di Engine) e promemoria quieto «ieri non presi» in Oggi; l'aderenza a 7 giorni c'è già | nessuna serie di giorni né «ieri non presi» |
| 1173 | M | Integratori: la scorta si scrive nella definizione a ogni spunta (come Engine); con due dispositivi che spuntano offline sullo stesso integratore vince l'ultima… | scorta scritta a ogni spunta, non derivata |
| 1174 | S | Integratori: voce in Cerca e vai (/go) e scorciatoia dell'icona della PWA «Integratori di oggi»; oggi si arriva da Oggi e dal Check-in | Go e scorciatoie portano solo a /meals/supplements |
| 524 | M | Oggi: fabbisogno e bilancio energetico del giorno (Energy) come tessera, senza doppio conteggio con passi e attività di intervals.icu; dipende dal metodo scelto in… | nessun riquadro energia su Oggi |
| 523 | S | Oggi: grafici sobri nelle tessere come idea dalla Today di Engine: sparkline del peso (media a 7 giorni) e anello kcal mangiate/pianificate, con i componenti… | nessuna sparkline o anello su Oggi |
| 3106 | S | Il log dei pasti di Oggi mostra solo i totali: la lista dei mangiati (con swipe «Togli») vive nel Piano pasti › Fuori piano; valutare una lista breve in Oggi | nessun elenco dei pasti già mangiati |
| 5300 | S | ErrorState «Riprova» non ancora attivo in Misure (progress/measures) e Promemoria (nutrition/reminders): aggiungere `retry` ai loro ErrorState di lettura e togliere… | Reminders.tsx e Measures.tsx senza `retry` |

Da riguardare a schermo, non dimostrabili leggendo il codice: 521, 1052, 1072, 1120.

**Prompt**

```text
Sei un sub-agente di Sinew. Lotto 3: Oggi, Integratori e Promemoria.
Modello: Sonnet Medium. Ramo locale: ai/v2x/today, dal ramo di integrazione aggiornato.
Leggi CLAUDE.md, docs/BACKLOG_OPEN.md (§3 «Regole comuni» e la tabella del lotto 3), docs/UI_PLAYBOOK.md.
File tuoi, e solo questi: apps/web/src/features/today, apps/web/src/features/supplements, apps/web/src/features/nutrition/reminders, apps/web/src/routes/{Today,Go}.tsx; packages/domain/src/{supplement,supplement-schedule,reminders}.ts; packages/data/src/supplement-records.ts; test e2e today*, supplements*, reminders*.
Dipendenze: Parti dopo l'integrazione di ai/polish/layout-6 (tocca features/today) e di ai/ux/keys-route (tocca routes/Go.tsx).
Obiettivo: Oggi dice cosa fare adesso, senza ripetere numeri.
Ordine: 1101 (con 1175 e 125), 138, 1172, 1173, 1174, 3106, 524, 523, 5300 (solo Reminders).
- 1101: gli orari dei pasti sono un'impostazione sola, usata da integratori, promemoria e pasto dell'ora.
- 1173: scorta = quantità dichiarata meno le assunzioni registrate dopo; prova due dispositivi offline sullo stesso integratore.
- 524 e 523: solo cifre già calcolate dal dominio; se manca il dato, il riquadro non compare. Rispetta i massimi di tocchi di docs/UX_FLOWS.md.
- Tasti sulle righe degli integratori (parte della 3105): li fai tu.
Da riguardare a schermo a 390/820/1440, correggendo solo i difetti che vedi: 521, 1052, 1072, 1120.
Chiudi con il report chiesto nelle Regole comuni.
```

### Lotto 4 — Check-in, Energia, Progressi

17 righe (8 S, 9 M, 0 L) · modello: Sonnet High; Opus Medium per 311, 314 e 663 (scienza) · ramo `ai/v2x/checkin-progress`

**File:** `apps/web/src/features/checkin`, `apps/web/src/features/progress`, `apps/web/src/features/scale`; `packages/science`; `packages/domain/src/{checkin,dailysteps,scalemeasurement,progressphoto,profile}.ts`; `packages/data/src/{scale,profile,progress-photo,wellness}-records.ts`, `image-metadata.ts`; test e2e `checkin*`, `progress*`, `scale*`.

**Dipendenze:** Integra presto la 660: il lotto 9 ne ha bisogno per la 3000. 704 e 1244 usano il DateField del lotto 10.

| SNW | Stima | Che cosa | Stato nel codice |
|---|---|---|---|
| 1244 | S | Riferimenti esterni della composizione corporea: il giorno usa il campo data nativo (come Allenamenti e Gara); valutare il selettore di date lontane di SNW-1203… | campo data nativo in CompositionSection.tsx:289 |
| 316 | M | Pasti con alimento o ricetta mancante: dietReport/intakeSeries falliscono per intero con un solo pasto orfano (Progress mostra 'non riesco a leggere i pasti').… | checkin.ts: un alimento mancante fa fallire l'intero dietReport (`unknown-food`) |
| 314 | M | Energy: pesate fuori protocollo (mattina, a digiuno) escluse da trend e calibrazione (SCI-BC-02): oggi WeighIn non ha l'ora e tutte le pesate contano; serve il campo… | WeighIn non ha il protocollo: le pesate fuori protocollo restano nel trend |
| 311 | M | Funzione scientifica per il target proteico SCI-NU-01 (1,6 g/kg/giorno, intervallo 1,4–2,0) in packages/science con doppio calcolo: il registro la adotta ma il codice… | SCI-NU-01 è nel registro, non in packages/science |
| 313 | S | Registro scientifico: dichiarare data di attivazione e interruttore di SCI-EN-01 e SCI-EN-06 (usate da Energy in questa release) e rendiconto prima/dopo; rivedere… | SCI-EN-01 e SCI-EN-06 senza interruttore né data di attivazione propria nel codice |
| 660 | M | Passi digitabili nel Check-in: il dominio DailySteps ha solo source intervals; serve source user (packages/domain activity/intervalsicu) per poter scrivere i passi a… | passi solo `source: "intervals"` (dailysteps.ts) |
| 663 | M | Bilancio settimanale con deficit/surplus in kg equivalenti e totale della settimana, e sui soli giorni con cibo: oggi mostra kcal/giorno medie contro il TDEE… | `energyDensityKcalPerKg` c'è, l'equivalente in kg non si mostra |
| 664 | S | Salta oggi: collezione checkin_skips e' propria della schermata (come il profilo); servono bridge in @sinew/data, export/backup e import, e la scheda Oggi… | checkin_skips ancora definita nell'app web |
| 361 | S | Grafico del peso: la media mobile dovrebbe essere la serie principale (accento) e le pesate grezze punti neutri; oggi l'ordine delle serie dà l'accento alle pesate | ordine delle serie del grafico (Progress.tsx:226–228) |
| 1133 | S | Check-in: il peso è il dato protagonista ma ha lo stesso peso visivo di grasso e nota; valutare un campo peso più grande con ultima pesata e passo ± in un tocco… | campo peso con lo stesso rilievo degli altri |
| 1200 | S | Energia: le schede «non ancora calcolabile» sono la terza occorrenza dello schema «cosa manca»: valutare di passarle a GapList (@sinew/ui) invece di schede con testo | Energia usa Callout, non GapList (Energy.tsx:116–137) |
| 1242 | M | Composizione corporea: mostrare la tendenza della stima nel tempo (media mobile settimanale delle pesate in protocollo, con la banda) in Progress, accanto al peso… | nessun andamento della composizione corporea |
| 1302 | M | body_composition_settings tiene tutti i riferimenti in UN record: due dispositivi che ne aggiungono uno ciascuno offline si sovrascrivono (ultima scrittura vince… | tutti i riferimenti in un solo record |
| 1102 | M | Foto dei progressi: data dalla foto (EXIF DateTimeOriginal del JPEG, altrimenti data del file) e regola Engine «una foto per giorno e posa, la nuova sostituisce la… | nessuna lettura della data EXIF |
| 930 | M | Foto dei progressi: confronto con sovrapposizione/cursore e griglia di allineamento (oggi due foto affiancate); modificare giorno o vista di una foto già salvata | niente sovrapposizione, giorno e vista non modificabili |
| 933 | S | Foto dei progressi: promemoria facoltativo (stesso giorno e vista, luce simile) e aggiunta rapida dal Check-in settimanale («aprirla meno») | nessuna aggiunta foto dal Check-in |
| 704 | S | Check-in e Progressi: «Correggi/Elimina» e campi data/ora nativi (Giorno, ora della pesata) su DayStrip/TimeField e ConfirmAction; fine dei date picker nativi mm/dd/yyyy | campo data nativo in progress/Profile.tsx:109 |

Da riguardare a schermo, non dimostrabili leggendo il codice: 1084, 1095, 1155.

**Prompt**

```text
Sei un sub-agente di Sinew. Lotto 4: Check-in, Energia, Progressi.
Modello: Sonnet High; Opus Medium per 311, 314 e 663 (scienza). Ramo locale: ai/v2x/checkin-progress, dal ramo di integrazione aggiornato.
Leggi CLAUDE.md, docs/BACKLOG_OPEN.md (§3 «Regole comuni» e la tabella del lotto 4), docs/UI_PLAYBOOK.md.
File tuoi, e solo questi: apps/web/src/features/checkin, apps/web/src/features/progress, apps/web/src/features/scale; packages/science; packages/domain/src/{checkin,dailysteps,scalemeasurement,progressphoto,profile}.ts; packages/data/src/{scale,profile,progress-photo,wellness}-records.ts, image-metadata.ts; test e2e checkin*, progress*, scale*.
Dipendenze: Integra presto la 660: il lotto 9 ne ha bisogno per la 3000. 704 e 1244 usano il DateField del lotto 10.
Obiettivo: numeri che non spariscono e non mentono.
Ordine: 316, 660, 314, 311, 663, 313, 361, 1200, 1242, 1302, 1133, 933, 1102, 930, 664, 704, 1244, 5300 (solo Measures), retry in CompositionSection (parte della 5303).
- 316: prima il test con un pasto il cui alimento non esiste più; poi un esito per giorno (il giorno non leggibile è dichiarato, gli altri restano).
- 314: SCI-BC-02 esclude le pesate fuori protocollo da trend e calibrazione. Una pesata senza indicazione non è «fuori protocollo». Riporta prima/dopo dei numeri che cambiano.
- 311: implementa SCI-NU-01 come è scritta nel registro, con i suoi limiti e un test numerico indipendente.
- 663: è un'equivalenza energetica, non una previsione di grasso perso.
- 1302: nuova collezione, un record per riferimento, migrazione senza perdite.
Da riguardare a schermo a 390/820/1440, correggendo solo i difetti che vedi: 1084, 1095, 1155.
Chiudi con il report chiesto nelle Regole comuni.
```

### Lotto 5 — Alimenti e Ricette

17 righe (10 S, 6 M, 1 L) · modello: Sonnet Medium (337, 498 e 4907: Sonnet High) · ramo `ai/v2x/foods-recipes`

**File:** `apps/web/src/features/foods/*.tsx`, `features/foods/lib`, `features/foods/recipeimport`; `packages/domain/src/{food,foodsearch,recipe,recipeimport,offmap}.ts`; `packages/data/src/{domain,off,price}-records.ts`; test e2e `foods*`, `recipe*`.

**Dipendenze:** **Parti dopo l'integrazione di `ai/ux/keys-route`** (tocca `recipeimport/ImportPage.tsx`). Il lotto 6 non tocca i file alla radice di `features/foods`.

| SNW | Stima | Che cosa | Stato nel codice |
|---|---|---|---|
| 497 (+ 553) | S | Foto del prodotto: verificare dalla fonte la licenza e la versione delle immagini di Open Food Facts (CC BY-SA 3.0 o 4.0?) e il testo di attribuzione; oggi… | `OFF_PHOTO_ATTRIBUTION` generica (food.ts:104) |
| 341 | S | Dopo Scan/Foto il modulo mostra solo un avviso con il numero di campi cambiati: evidenziare i singoli campi applicati (come previsto da SNW-292) | il modulo dice quanti campi sono cambiati, non quali (parte in FoodEditor: vedi confini) |
| 335 | S | Salvataggio di alimento e prezzo non atomico: due putRecord in fila (alimento, poi prezzo); se il secondo fallisce l'alimento resta salvato e la schermata lo dice.… | alimento e prezzo in due putRecord (FoodEditor.tsx:151 e 155), non atomici |
| 495 | S | Modulo alimento: portare avanti nutriScore e photo del Food quando si modifica (food-form.ts ricostruisce il Food da zero: senza passarli, una modifica manuale… | lettera e foto conservate; manca inserire o togliere la lettera a mano |
| 333 | M | Porzione di Open Food Facts (serving_quantity): la anteprima la mostra ma non si importa perché Food non ha il campo; decidere se mapparla su pieceSize (con scelta… | porzione di Open Food Facts mostrata ma non salvata |
| 337 | M | Alimenti e ricette da approfondire dopo la forma minima: filtri per corsia/ruolo (foodClass di Engine), unione guidata dei duplicati (mai automatica), scalatura delle… | mancano filtri per corsia e ruolo e unione dei doppioni |
| 498 | M | Qualità del prodotto da Open Food Facts nella scheda alimento (spunto dell'utente 4/11 su Yuka): gruppo NOVA, additivi (additives_tags) con elenco leggibile… | NOVA e additivi non letti |
| 483 | S | Cambiando la base di un alimento (g/ml) porzione, confezione e unità del prezzo si azzerano: valutare una conversione con densità (se nota) o un annulla dedicato… | cambiando g/ml i valori si azzerano |
| 682 | S | «Descrivi con AI» con una bozza di /foods/new già salvata sul dispositivo: la bozza salvata vince sul testo scritto (useDraft: stored prima di seed); valutare… | la bozza salvata vince sul testo nuovo |
| 861 | M | Completare gli alimenti nuovi creati da un'importazione ricetta senza uscire dalla revisione (USDA / Open Food Facts / stima AI uno per uno, come nel foglio «Compila… | alimenti nuovi non completabili dentro la revisione della ricetta |
| 863 | S | Import ricetta: procedimento e tempo modificabili nella revisione (oggi si correggono nell'editor dopo la creazione) e conferma di quantità tipo «1 cucchiaio» con una… | procedimento e tempo non modificabili nella revisione |
| 954 | S | Salva pasto come ricetta (SNW-860): il seme porta 1 porzione e il nome del pasto; mancano scelta delle porzioni e unione con una ricetta già esistente (duplicati per… | seme ricetta con porzioni fisse a "1" |
| 984 | S | Scheda alimento: intervallo di porzione in pezzi/confezioni dall interfaccia (il dominio lo accetta; l editor offre solo g/ml) | intervallo di porzione solo in g/ml |
| 1015 | S | Ricette: ruolo e porzioni min/max modificabili dall elenco o in blocco (oggi solo nell editor, dentro «Tempo, procedimento e ruolo nel piano»); copiare il ruolo da un… | ruolo della ricetta solo nell'editor |
| 1458 | M | Ricette (ingredienti e fasi): riordino con trascinamento (maniglia) di ingredienti e fasi | ingredienti non riordinabili |
| 3105 | M | Tasti con focus sulla riga per Alimenti, Ricette e Integratori (Spazio = preso, Invio apre, A = aggiungi al piano) e loro riga nella pagina «Gesti e scorciatoie» (si… | niente tasti sulle righe di Alimenti, Ricette, Integratori |
| 4907 | L | Master/detail su desktop (Alimenti e Ricette: lista a sinistra, dettaglio a destra, una rotta ciascuno) | nessun elenco + dettaglio affiancati a 1440 |

Da riguardare a schermo, non dimostrabili leggendo il codice: 1055, 1142.

**Prompt**

```text
Sei un sub-agente di Sinew. Lotto 5: Alimenti e Ricette.
Modello: Sonnet Medium (337, 498 e 4907: Sonnet High). Ramo locale: ai/v2x/foods-recipes, dal ramo di integrazione aggiornato.
Leggi CLAUDE.md, docs/BACKLOG_OPEN.md (§3 «Regole comuni» e la tabella del lotto 5), docs/UI_PLAYBOOK.md.
File tuoi, e solo questi: apps/web/src/features/foods/*.tsx, features/foods/lib, features/foods/recipeimport; packages/domain/src/{food,foodsearch,recipe,recipeimport,offmap}.ts; packages/data/src/{domain,off,price}-records.ts; test e2e foods*, recipe*.
Dipendenze: Parti dopo l'integrazione di ai/ux/keys-route (tocca recipeimport/ImportPage.tsx). Il lotto 6 non tocca i file alla radice di features/foods.
Obiettivo: alimenti corretti e ritrovabili, ricette rapide da sistemare.
Ordine: 335, 497, 333, 337, 341, 861, 863, 954, 1458, 1015, 984, 495, 682, 483, 498, 3105 (solo Alimenti e Ricette), 4907.
- 335: putRecords esiste già (lo usa reread.ts); prima il test in cui la seconda scrittura fallisce.
- 337: unire due doppioni sposta piano, ricette, movimenti e registro in una scrittura sola, con anteprima e Annulla.
- 333: mappa la porzione su pieceSize solo se la persona lo sceglie; nessun campo nuovo.
- 498: NOVA e additivi sono dati di Open Food Facts con la loro fonte, senza giudizi di salute.
Da riguardare a schermo a 390/820/1440, correggendo solo i difetti che vedi: 1055, 1142.
Chiudi con il report chiesto nelle Regole comuni.
```

### Lotto 6 — Foto prodotto, AI e fonti

17 righe (10 S, 7 M, 0 L) · modello: Sonnet High · ramo `ai/v2x/photo-ai`

**File:** `apps/web/src/features/foods/{capture,photo,aifill,reference,off,dish}`; `packages/domain/src/{proposal,photofood,dishphoto,micros,carbreread}.ts`; `packages/data/src/{ai-photo,ai-dish,ai-records,food-micros-records}.ts`; test e2e `capture*`, `aifill*`, `photo*`, `reference*`.

**Dipendenze:** **Parti dopo l'integrazione di `ai/ux/keys-route`** (tocca aifill, capture, dish e reference).

| SNW | Stima | Che cosa | Stato nel codice |
|---|---|---|---|
| 340 (+ 403, 501) | M | ProposalReview (packages/ui) non distingue «compila»/«corregge» né preselected, e con 12+ proposte (foto di un'etichetta) è una lista molto lunga su telefono… | ReviewPage e FillReview sono due revisioni diverse |
| 550 | M | Foto prodotto: la rimozione dal cloud segue il tombstone anche sugli altri dispositivi (oggi solo il dispositivo che elimina l'alimento o toglie la foto accoda la… | rimozione foto solo dal dispositivo che elimina |
| 554 | S | Cache locale delle miniature: limite di spazio e rimozione delle meno usate (oggi le miniature scaricate restano in IndexedDB «sinew-photos» finché l'alimento… | nessun tetto alle miniature |
| 555 (+ 744) | M | Foto prodotto: ritaglio quadrato e rotazione prima del salvataggio della miniatura (oggi si riduce solo la dimensione mantenendo le proporzioni); anteprima a tutto… | nessun ritaglio o rotazione |
| 1023 | S | Database sinew-photos: gestire versionchange/blocking e DB piu nuovo come lo store principale (oggi API grezza) | photo/local.ts non gestisce la chiusura per nuova versione |
| 344 | M | Foto in attesa di rete: oggi partono quando torna la rete solo se la pagina Foto è aperta (nessun invio in background); valutare Background Sync o un avviso al… | le foto in attesa partono solo dalla pagina Foto |
| 571 | S | «Compila con AI»: se si chiude il foglio durante l'attesa la richiesta si annulla e la risposta si perde; valutare di tenerla viva e riaprire la revisione (stato… | chiudendo il foglio la risposta AI si perde |
| 806 | S | Cambiare il tipo (codice, etichetta, prodotto) di una foto già scattata dalla miniatura, invece di toglierla e rifarla | il tipo di una foto scattata non si cambia |
| 743 | S | Foto prodotto: scegliere la fotocamera (frontale/posteriore/multipla), zoom e tocco per mettere a fuoco quando il browser li espone | nessuna scelta della fotocamera (prova finale su dispositivo) |
| 722 | S | Confronto con Open Food Facts per i generici: affiancare ai valori USDA la media di prodotti OFF simili e segnalare scarti grandi | nessun confronto con la media dei prodotti Open Food Facts |
| 723 | S | Cache locale delle ricerche USDA FDC (per query, con data) per ridurre le richieste (DEMO_KEY: 30/ora) e funzionare offline sui generici già cercati | risposte USDA non tenute in memoria |
| 725 | S | Alimenti in ml con USDA: serve la densità (g/ml) della scheda o una tabella per convertire i 100 g in 100 ml; oggi il tasto USDA è spento per i liquidi | confronto USDA per alimenti in ml non offerto (FillSheet.tsx:319) |
| 726 | M | Origine della proposta nel dominio: oggi la proposta da scheda di riferimento passa per un AiOrigin (modello = usda-fdc:id) e la fonte si distingue nella schermata… | origine della proposta senza il riferimento usato |
| 727 | M | Il tasto USDA senza chiave Gemini: oggi serve l'AI per tradurre il nome e scegliere la scheda; prevedere ricerca diretta con elenco di schede da scegliere a mano | USDA non usabile senza chiave Gemini |
| 2513 (+ 096) | M | Micronutrienti stimati con AI quando etichetta, Open Food Facts e USDA non bastano: solo con provenienza «stimato» e conferma | micronutrienti mai stimati con AI |
| 6700 | S | Rilettura carboidrati alimenti Open Food Facts: l'età di un alimento si legge dall'ultima scrittura del record (HLC) perché non ha una data propria; un alimento… | rilettura: età dell'alimento dedotta dalla scrittura |
| 6701 | S | Rilettura OFF: un prodotto alla volta in sequenza, senza tetto; con molti alimenti da controllare serve un tetto o una barra di avanzamento | rilettura senza tetto né avanzamento |

Da riguardare a schermo, non dimostrabili leggendo il codice: 1742, 6702.

**Prompt**

```text
Sei un sub-agente di Sinew. Lotto 6: Foto prodotto, AI e fonti.
Modello: Sonnet High. Ramo locale: ai/v2x/photo-ai, dal ramo di integrazione aggiornato.
Leggi CLAUDE.md, docs/BACKLOG_OPEN.md (§3 «Regole comuni» e la tabella del lotto 6), docs/UI_PLAYBOOK.md.
File tuoi, e solo questi: apps/web/src/features/foods/{capture,photo,aifill,reference,off,dish}; packages/domain/src/{proposal,photofood,dishphoto,micros,carbreread}.ts; packages/data/src/{ai-photo,ai-dish,ai-records,food-micros-records}.ts; test e2e capture*, aifill*, photo*, reference*.
Dipendenze: Parti dopo l'integrazione di ai/ux/keys-route (tocca aifill, capture, dish e reference).
Obiettivo: una sola revisione delle proposte, foto affidabili.
Ordine: 340 (con 403 e 501), 344, 555, 806, 743, 550, 554, 1023, 727, 726, 722, 723, 725, 571, 2513, 6701, 6700.
- 340: una sola schermata di revisione; la vecchia si elimina.
- 2513: solo se etichetta, Open Food Facts e USDA non bastano; provenienza «stimato», conferma della persona, mai sommato come misurato.
- 723: la chiave non finisce mai in cache, URL salvati o log.
- 550: rispetta ADR 0009 e l'attesa di un'ora dell'Annulla; nessun cambio a packages/sync o supabase/: se serve un aggancio, descrivilo nel report.
- Nessuna chiamata reale a Gemini o USDA: host finti nei test.
Da riguardare a schermo a 390/820/1440, correggendo solo i difetti che vedi: 1742, 6702.
Chiudi con il report chiesto nelle Regole comuni.
```

### Lotto 7 — Allenamenti

26 righe (7 S, 19 M, 0 L) · modello: Sonnet High · ramo `ai/v2x/training`

**File:** `apps/web/src/features/training`, `apps/web/src/features/workout`, `apps/web/src/features/icu`, `apps/web/src/features/gear`; `packages/domain/src/{trainingplan,workoutedit,script,liveworkout,progression,records,workoutrecap,similar,activities,intervalsicu,gear}.ts`; `packages/data/src/{training,workout-session,record,activity,icu,gear}-records.ts`; test e2e `training*`, `workout*`, `icu*`, `gear*`.

**Dipendenze:** Il `commit` duplicato si adotta dopo la 603 del lotto 2; la 784 usa il DateField del lotto 10. È il lotto più grande: si può dividere in 7a (`features/workout`: 103, 158, 115, 113, 121, 3417, 1090, 149, 166, 070) e 7b (il resto), se 7a è l'unico a toccare `liveworkout.ts` e `progression.ts`.

| SNW | Stima | Che cosa | Stato nel codice |
|---|---|---|---|
| 784 | S | Data lontana nei fogli (nascita, gara, scadenza): usare il DateField di SNW-706 al posto di input type=date nativo (mm/dd/yyyy) nei moduli Gara, Massimali, Obiettivi… | campi data nativi in Editor.tsx:250, RecordsTab.tsx:170, GoalsTab.tsx:132, GearForm.tsx:114 |
| 103 (+ 135, 114) | M | Pagina prima di avviare un allenamento rifatta (più smart, bella, usabile); allenamento del giorno con suggerimenti: progressione, meno ripetizioni/serie, cambio esercizi | pagina prima dell'avvio: c'è NextTime, mancano le modifiche del giorno |
| 3417 (+ 112) | M | V1.2 Training: progressione nel piano (proporre il carico della prossima seduta nella pagina pre-avvio e nello script) e RPE oltre il RIR; oggi il suggerimento è solo… | il suggerimento non entra nello script (NextTime.tsx: «the script is not changed») |
| 158 | M | «Ricordami l'arm band» (26/10): «Always bring for a sport» in Settings (di default Running → Arm band): compare in «What to bring», nella riga «Bring» di Today e nell'avv | nessun elenco «cosa portare» |
| 115 | M | Attrezzo dimenticato: «Don't have it» su ogni riga di «what to bring» sostituisce gli esercizi che lo richiedono con la variante più vicina senza (anelli, bande, parallet | nessun «Non ce l'ho», dipende da 158 |
| 113 (+ 117, 120) | M | Anelli: «lower the rings» (reps in mano) o «raise the rings» (ripetizioni mancate) per rematori e piegamenti sugli anelli; con la lunghezza della cinghia nello script o n | nessuna gestione degli anelli |
| 121 | M | Live: dopo una serie andata male (reps sotto il previsto o RIR 0 prima dell'ultima) propone di abbassare reps, carico o allungare il recupero nelle serie che restano, con | nessuna proposta dopo una serie andata male |
| 441 | M | Goal di allenamento senza soggetto: un Goal (distance/time/load/reps) non dice a quale esercizio o distanza si riferisce, quindi l'avanzamento non è calcolabile (oggi… | obiettivi senza esercizio o distanza (GoalsTab.tsx:18) |
| 444 | M | Editor script: modifica strutturata dei passi di forza (serie, ripetizioni, carico, recupero), «scala la durata» (scaleWorkout) e spostare un passo fuori da un blocco… | `scaleWorkout` senza interfaccia |
| 445 | M | Riferimenti dell'editor script (ritmo al 100%, FTP, FC, ritmo medio per le distanze, secondi per ripetizione, recupero predefinito) salvati solo su questo… | riferimenti in localStorage |
| 446 | M | Un allenamento letto da intervals.icu ed eliminato qui torna alla prossima lettura: serve ricordare l'eliminazione (decisione sul contratto di planned_workouts /… | un allenamento icu eliminato ritorna |
| 447 | S | Bloccare e sbloccare un allenamento pianificato (locked): il dominio non ha l'operazione, l'interfaccia può solo mostrare il blocco | nessuna operazione blocca/sblocca |
| 448 | M | Massimali: suggerire i record battuti dalle sedute (suggestRecords, record_dismissals) invece della sola aggiunta manuale; modificare un massimale; previsione di gara… | `suggestRecords` non usato nella schermata Massimali |
| 449 | M | Registro allenamenti: filtri per sport e periodo, modifica di una seduta scritta a mano, esportazione; calendario mensile della settimana | Registro senza filtri né esportazione |
| 471 | M | Parser degli script: messaggi di errore solo in inglese; WorkoutPatch non può cancellare orario o durata; anteprima a barre nel tempo | errori del parser solo in inglese |
| 1090 | M | Sessioni live di Sinew senza attività dell'orologio: salvare lo sport del piano (forza/calisthenics/…) nella WorkoutSession così che il fattoriale scelga il codice… | sport assente da WorkoutSession |
| 1092 | M | Bici e remoergometro: leggere la potenza media da intervals.icu (icu_average_watts) per i codici in watt del Compendium (01210–01248, 02071–02074) o, meglio, il… | potenza media non letta |
| 1459 | M | Allenamento (workout e piano di allenamento): riordino con trascinamento di esercizi, serie e giorni; swipe per togliere una serie con annulla | esercizi non riordinabili |
| 3102 | S | Allenamenti: swipe «Salta» e «Duplica» sulle voci della settimana (oggi righe con trascinamento e foglio): da fare dopo body-nav e adattando la riga della bacheca… | swipe mancanti |
| 149 (+ 3600, 172) | M | Recap allenamento in PDF (richiesta 25/10): dal foglio dell'allenamento «PDF recap» scarica un PDF generato in locale (nessuna libreria, nessun invio): dati della session | nessun recap stampabile della seduta |
| 166 | M | Test day: «Start a test day» in Records › Calisthenics tests (o qualunque workout con «test» nel nome/titolo): a fine sessione l'elenco dei risultati (max ripetizioni, 1/ | nessuna giornata di test |
| 127 | S | «Share my profile» (Settings › Profile): messaggio breve con nome, cognome, età, altezza, peso, sport, migliori ripetizioni a corpo libero e con zavorra per esercizio, PB | nessun «Condividi il profilo» |
| 070 | M | Free Workout: suggerimenti per sport/carico/piano/recupero/tempo; salvare nel piano | nessun suggerimento per la seduta libera |
| 4105 | S | Sessioni analoghe: oggi si confrontano le sessioni intervals.icu presenti sul dispositivo (finestra di lettura); estendere a tutta la cronologia e alle sessioni… | simili solo tra attività lette, non sessioni locali |
| 393 | S | intervals.icu: conflitti (allenamento cambiato qui e su intervals.icu) e allenamenti spariti da intervals.icu sono solo contati in «Non importato»: serve la schermata… | conflitti icu solo contati |
| 394 | S | intervals.icu: finestre di lettura fisse (allenamenti -14/+28 giorni, attivita e benessere -90 giorni) e un'attivita cancellata su intervals.icu resta qui come cache… | finestre di lettura fisse (icu/sync.ts:32) |

Da riguardare a schermo, non dimostrabili leggendo il codice: 164, 783, 1132, 1740, 3300, 3301.

**Prompt**

```text
Sei un sub-agente di Sinew. Lotto 7: Allenamenti.
Modello: Sonnet High. Ramo locale: ai/v2x/training, dal ramo di integrazione aggiornato.
Leggi CLAUDE.md, docs/BACKLOG_OPEN.md (§3 «Regole comuni» e la tabella del lotto 7), docs/UI_PLAYBOOK.md.
File tuoi, e solo questi: apps/web/src/features/training, apps/web/src/features/workout, apps/web/src/features/icu, apps/web/src/features/gear; packages/domain/src/{trainingplan,workoutedit,script,liveworkout,progression,records,workoutrecap,similar,activities,intervalsicu,gear}.ts; packages/data/src/{training,workout-session,record,activity,icu,gear}-records.ts; test e2e training*, workout*, icu*, gear*.
Dipendenze: Il commit duplicato si adotta dopo la 603 del lotto 2; la 784 usa il DateField del lotto 10. È il lotto più grande: si può dividere in 7a (features/workout: 103, 158, 115, 113, 121, 3417, 1090, 149, 166, 070) e 7b (il resto), se 7a è l'unico a toccare liveworkout.ts e progression.ts.
Obiettivo: preparare, correggere e rileggere una seduta senza uscire dal flusso.
Ordine: 446, 444, 448, 441, 1090, 1092, 103 + 3417, 158 + 115, 121, 449, 445, 447, 393, 394, 149, 471, 1459, 784, 4105, 3102, 113, 166, 127, 070.
- 446: ricorda l'eliminazione in locale; non si cancella nulla su intervals.icu.
- 1090 e 1092: solo i codici già letti in SCI-EN-04; dichiara prima/dopo delle kcal.
- 103, 3417 e 121: regola SCI-TR-05; sono proposte, lo script cambia solo con conferma.
- 149: stampa del browser come in insights/Recap.tsx, nessuna libreria PDF.
- 113: nessuna fonte lega cinghia e carico: solo registrazione, nessun calcolo.
Da riguardare a schermo a 390/820/1440, correggendo solo i difetti che vedi: 164, 783, 1132, 1740, 3300, 3301.
Chiudi con il report chiesto nelle Regole comuni.
```

### Lotto 8 — Calendario, Report, Abitudini, Salute

18 righe (12 S, 6 M, 0 L) · modello: Sonnet Medium · ramo `ai/v2x/calendar-report`

**File:** `apps/web/src/features/calendar`, `apps/web/src/features/report`, `apps/web/src/features/lifestyle`, `apps/web/src/features/health`, `apps/web/src/features/assistant`; `packages/domain/src/{calendar,habits,healthmeasure,journal,recap,assistant}.ts`; `packages/data/src/{health,lifestyle,assistant}-records.ts`; test e2e `calendar*`, `report*`, `habits*`, `health*`.

**Dipendenze:** `ai/ux/keys-route` tocca `features/assistant/Review.tsx`: la 4307 va fatta per ultima. La 880 usa `suggestRecords` del dominio così com'è.

| SNW | Stima | Che cosa | Stato nel codice |
|---|---|---|---|
| 1041 | S | Report della settimana: usare pairWorkouts per dire quali allenamenti pianificati mancano (oggi solo i due conteggi; chiude SNW-882 lato report) | `pairWorkouts` non usato nel Report |
| 881 | S | Report della settimana: confronto con la settimana precedente (variazione di kcal medie, sedute, durata) con la copertura dei due periodi; oggi solo il peso ha il… | solo il peso è confrontato con la settimana prima |
| 880 | M | Report della settimana: i record battuti vengono solo dalle sedute dal vivo (come il dettaglio del registro); le attività (corsa, intervals.icu) non si confrontano… | record battuti solo dalle sedute dal vivo |
| 883 | S | Report della settimana: esportazione come file (CSV o immagine da condividere) oltre al testo; oggi si condivide o si copia il solo testo | Report condivisibile solo come testo |
| 885 | M | Report della settimana: benessere esteso (HRV con il suo metodo, DOMS, acqua, passi) oltre a sonno e FC a riposo, sempre con provenienza e senza mescolare metodi | benessere esteso assente |
| 886 | M | Abitudini: serie su 4 e 12 settimane (costanza di check-in, pasti registrati, allenamenti) e promemoria facoltativo e silenzioso, senza giudizi morali; oggi i segni… | serie solo della settimana |
| 884 | S | Report della settimana: costo del piano contro speso (planCostVsSpend), spesa per reparto e per alimento (spendBy) e costo medio dei pasti mangiati… | prezzi e spesa: solo parte in Spese |
| 934 | S | Foto dei progressi: conteggio delle foto della settimana nel Report e nel rapporto condiviso (oggi solo il collegamento alla schermata) | foto della settimana non contate nel Report |
| 1030 | S | Report › Abitudini: i segni dei giorni (●, ○, –, ·) sono ancora caratteri di font (Cards.tsx); portarli a forme SVG come ProvenanceBadge e i glifi del Calendario | segni come caratteri (report/Cards.tsx:208) |
| 974 | S | Calendario: scorciatoie da tastiera (frecce tra i giorni, PagUp/PagDown tra i mesi) e navigazione a gesto sul telefono | nessun tasto o gesto nel Calendario |
| 1042 | M | Calendario: sposta/copia di un SINGOLO allenamento o pasto dal foglio (oggi giorno intero, come in Programma e Piano pasti); avviso se un pasto già mangiato viene… | si sposta il giorno intero, non una voce |
| 1044 | S | Calendario .ics: orari dei pasti per slot, blocchi stagione/scarico (SNW-973 residuo, dipende da Season), intervallo di date scelto e importazione dei soli eventi di… | intervallo .ics fisso |
| 5303 | S | ErrorState di sola lettura nei fogli del Piano (errori via Snackbar) e `retry` per Calendario/Bilancia: oggi senza stato di errore proprio | `retry` assente in Calendar.tsx:66 e CompositionSection.tsx:55 (la seconda la fa il lotto 4) |
| 4001 | S | Pressione: intervallo di riferimento scritto dall'utente (per esempio indicato dal medico), con lo stesso confronto dentro/fuori di glicemia ed esami | pressione senza intervallo di riferimento |
| 4002 | M | Esami del sangue: risultati a parole («assente», «negativo», «tracce»); oggi solo numeri, anche con < e > | esami solo numerici |
| 4004 | M | Esami del sangue: unire i nomi diversi dello stesso esame (TSH, Tireotropina) e unità scritte in modo diverso | nomi diversi dello stesso esame non uniti |
| 4006 | S | Selettore dell'unità della glicemia nel Report e promemoria con cadenza giornaliera per chi misura ogni giorno | cadenze per la salute solo 7, 30, 90 giorni (reminders.ts:17); nessuna scelta dell'unità nel Report |
| 4307 | S | Assistente: aggiungere al contesto il fabbisogno di energia con il suo intervallo e i massimali di allenamento | mancano fabbisogno e massimali nel contesto dell'Assistente |

Da riguardare a schermo, non dimostrabili leggendo il codice: 1004, 1006, 1032.

**Prompt**

```text
Sei un sub-agente di Sinew. Lotto 8: Calendario, Report, Abitudini, Salute.
Modello: Sonnet Medium. Ramo locale: ai/v2x/calendar-report, dal ramo di integrazione aggiornato.
Leggi CLAUDE.md, docs/BACKLOG_OPEN.md (§3 «Regole comuni» e la tabella del lotto 8), docs/UI_PLAYBOOK.md.
File tuoi, e solo questi: apps/web/src/features/calendar, apps/web/src/features/report, apps/web/src/features/lifestyle, apps/web/src/features/health, apps/web/src/features/assistant; packages/domain/src/{calendar,habits,healthmeasure,journal,recap,assistant}.ts; packages/data/src/{health,lifestyle,assistant}-records.ts; test e2e calendar*, report*, habits*, health*.
Dipendenze: ai/ux/keys-route tocca features/assistant/Review.tsx: la 4307 va fatta per ultima. La 880 usa suggestRecords del dominio così com'è.
Obiettivo: la settimana si legge e si corregge in un posto solo.
Il campo data nativo di HealthSheet.tsx:262 passa al DateField del lotto 10 quando è integrato.
Ordine: 1041, 881, 885, 880, 886, 884, 934, 883, 1030, 1042, 974, 1044, 5303 (solo Calendar.tsx), 4001, 4006, 4002, 4004, 4307.
- 881: confronta solo con la copertura dei due periodi a vista; copertura bassa = confronto non mostrato.
- 885: metodi HRV diversi non si mescolano (SCI-WE-02).
- 886: costanza senza punteggi né giudizi.
- 4001 e 4004: l'intervallo lo scrive la persona; i nomi si uniscono solo se lo conferma.
Da riguardare a schermo a 390/820/1440, correggendo solo i difetti che vedi: 1004, 1006, 1032.
Chiudi con il report chiesto nelle Regole comuni.
```

### Lotto 9 — Importazione Engine, dati e sincronizzazione

20 righe (6 S, 13 M, 1 L) · modello: Sonnet High (2106: Opus Medium) · ramo `ai/v2x/import-data`

**File:** `apps/web/src/features/import`, `apps/web/src/features/history`, `apps/web/src/features/backup`, `apps/web/src/sync`, `apps/web/src/data`, `apps/web/src/routes/{SettingsData,Restore}.tsx`; `packages/data/src/legacy-*.ts`, `backup.ts`, `full-backup.ts`, `history.ts`, `export-tables.ts`; test e2e `import*`, `backup*`, `data-safety*`.

**Dipendenze:** 3000 dopo la 660 (lotto 4). La mappatura delle preferenze di Engine dopo la 941 (lotto 2).

| SNW | Stima | Che cosa | Stato nel codice |
|---|---|---|---|
| 3002 | M | Import Engine: mostrare in anteprima e nel risultato il confronto Engine→Sinew (kcal/macro per giorno e settimana, peso medio, km) già calcolato da compareEngineToSinew | `compareEngineToSinew` non è usato da nessuna schermata |
| 4005 | M | Esportazione a tabelle (CSV) raggiungibile dall'app: exportTables contiene già pressione, glicemia ed esami, ma nessuna schermata la usa | `exportTables`/`toCsv` non sono usati da nessuna schermata |
| 3000 | M | Import Engine: passi giornalieri (e altri campi del registro senza collezione: oggi in quarantena #log) → collezione di Sinew con provenienza; poi importarli e… | passi giornalieri in quarantena (la fonte utente la crea la 660) |
| 3606 | S | Dolori: mappare le zone DOMS del backup di Engine (livelli 1-3 per area, oggi in quarantena) sui 9 gruppi muscolari di Sinew, con una tabella di corrispondenza… | zone DOMS ancora in quarantena |
| 3001 | M | Import Engine: pre-immagine dell'annullamento solo in memoria (si perde lasciando la pagina); renderla persistente in un punto di ripristino locale così… | annullamento perso lasciando la pagina |
| 922 | M | Importazione: pianificazione (planLegacyImport) in un Web Worker con annulla per file molto grandi (oggi sincrona nel thread principale; l'applicazione e le foto sono… | importazione sul thread principale |
| 943 | M | Quarantena: «Riprova» per singola riga senza rileggere il file (rielaborare il payload conservato); oggi il tasto porta a scegliere di nuovo il file di backup, perche… | «Riprova» chiede di nuovo il file |
| 944 | M | Conflitti: «Tienili entrambi» oggi solo per alimenti e ricette; per voci del piano, pesate e allenamenti serve una regola per campo (unione) e un confronto che entri… | «Tienili entrambi» solo per alimenti e ricette |
| 383 | M | Import UI: i motivi dell'importatore sono testo libero inglese; chiedere a packages/data codici stabili per quarantena/avvisi cosi il rapporto non dipende da regex… | motivi riconosciuti con regex (import/report.ts) |
| 380 | S | Import UI: avanzamento reale dall'importatore (oggi la UI applica il piano a blocchi con applyInChunks; serve un callback onProgress in applyLegacyImport di… | avanzamento calcolato dall'interfaccia |
| 1104 | S | Importazione foto: avviso nell anteprima quando body.photos elenca foto ma il file non ha «photos» (backup di Engine senza «Include progress photos», spento di… | foto mancanti non annunciate nell'anteprima |
| 1003 | S | Quarantena import: stato di esito (role=status) vuoto lascia uno spazio sopra «Conflitti»; azioni di gruppo (Ignora tutte / Riprova) a estremi opposti su desktop | riga di stato vuota (QuarantineScreen.tsx:87) |
| 5304 | S | Import › Anteprima: il confronto con i dati del dispositivo che fallisce non offre «Riprova» (riaprire la schermata perderebbe il file in memoria); servirebbe un… | nessun «Riprova» in Preview.tsx |
| 3903 | S | Cronologia: etichette leggibili per TUTTE le collezioni (oggi 19 hanno un nome, le altre mostrano il codice con gli spazi) e nomi dei campi cambiati in… | etichette solo per le collezioni dell'importazione |
| 3904 | M | Cronologia: mostrare i valori prima/dopo di un campo (non solo il nome) e un punto d'ingresso «Cronologia» dalla scheda del singolo dato (alimento, pasto, peso…) | niente valori prima/dopo né ingresso dalla scheda del dato |
| 1021 | M | Backup completo: archivio compresso (ZIP/deflate) al posto del base64 per ridurre il file del ~25%; richiede una dipendenza o CompressionStream | immagini in base64 nel file (full-backup.ts), senza compressione |
| 1022 | M | Backup completo: includere anche le miniature presenti solo nel cloud (scaricarle con URL firmato durante l esportazione) e dire quante mancano | le miniature presenti solo nel cloud non si scaricano per il backup |
| 2402 | M | Sync: un dispositivo già aperto riceve record e foto nuovi degli altri solo quando torna visibile, torna online o scrive; valutare Realtime o un controllo periodico | nessun controllo periodico con app aperta |
| 5804 | M | Sync: dopo rate-limited il motore non riprova da solo prima del ciclo successivo e non c'è un avviso persistente di quota piena con azione «esporta backup»; valutare… | avviso di quota non persistente |
| 2106 | L | Prestazioni (P1) — Con due anni di dati Piano, Spesa e Dispensa si aprono 3-4 volte più lentamente che a vuoto (misura sotto carico alto, da confermare su runner… | letture intere delle collezioni; da ultima, con misura |

**Prompt**

```text
Sei un sub-agente di Sinew. Lotto 9: Importazione Engine, dati e sincronizzazione.
Modello: Sonnet High (2106: Opus Medium). Ramo locale: ai/v2x/import-data, dal ramo di integrazione aggiornato.
Leggi CLAUDE.md, docs/BACKLOG_OPEN.md (§3 «Regole comuni» e la tabella del lotto 9), docs/UI_PLAYBOOK.md.
File tuoi, e solo questi: apps/web/src/features/import, apps/web/src/features/history, apps/web/src/features/backup, apps/web/src/sync, apps/web/src/data, apps/web/src/routes/{SettingsData,Restore}.tsx; packages/data/src/legacy-*.ts, backup.ts, full-backup.ts, history.ts, export-tables.ts; test e2e import*, backup*, data-safety*.
Dipendenze: 3000 dopo la 660 (lotto 4). La mappatura delle preferenze di Engine dopo la 941 (lotto 2).
Obiettivo: i dati entrano interi, escono leggibili, si possono controllare.
Ordine: 4005, 3002, 3001, 943, 3606, 3000, 383, 380, 1104, 5304, 3903, 3904, 922, 944, 2402, 5804, 1021, 1022, 1003, 2106.
- 4005: anteprima prima di salvare, un file per tabella; mai chiavi o segreti nei file (secret-names.ts).
- 3002: mostra il confronto come risultato dell'importazione, con le differenze spiegate.
- 2402: controllo periodico dall'app con pagina visibile; nessun cambio al protocollo, a packages/sync o a supabase/.
- 2106: prima una misura con due anni di dati sintetici; se il guadagno non c'è, fermati e scrivilo.
- Backup reali mai: solo fixture sintetiche. Il progetto Supabase di Engine non si usa.
Chiudi con il report chiesto nelle Regole comuni.
```

### Lotto 10 — Sistema UI, guscio, gesti, qualità

37 righe (24 S, 12 M, 1 L) · modello: Sonnet High · ramo `ai/v2x/ui-system`

**File:** `packages/ui`, `packages/tokens`, `apps/web/src/{shell,styles,pwa,i18n}`, `apps/web/src/features/gestures`, `apps/web/src/routes/{More,Settings,StyleGuide}.tsx`, `apps/web/index.html`, `apps/web/vite.config.ts`, `apps/web/build`, `.github/workflows`, `docs/brand`, `tools/e2e` (helper e configurazione).

**Dipendenze:** **Primo a consegnare**: un commit iniziale con 470, 706 (DateField), 482, 404, 374, 375, 3608 e lo swipe nei due versi delle righe (serve a 1457 e 1601), integrato prima che gli altri ne abbiano bisogno. `Settings.tsx` dopo `ai/ux/keys-route`; la parte `tools/e2e` dopo `ai/quality/time-proof`.

| SNW | Stima | Che cosa | Stato nel codice |
|---|---|---|---|
| 706 | S | DateField di @sinew/ui: data lontana (nascita, gara, scadenza) con input nativo ma etichetta/aspetto dei token e testo d'aiuto sul formato; oggi solo DayStrip copre… | nessun DateField in @sinew/ui (ricerca: nessun risultato) |
| 742 | S | Callout di @sinew/ui è un <aside> senza etichetta: axe segnala landmark-unique quando ce n'è più d'uno o con altri aside; passarlo a role=note o richiedere… | Callout è ancora un <aside> |
| 470 (+ 420, 421, 422, 423, 424, 442) | M | packages/ui: componenti mancanti emersi da Workout Live e Allenamenti (Beta): campo di testo multilinea, stepper numerico, display grande del timer, barra di… | TextArea assente in @sinew/ui |
| 482 | S | Promuovere a packages/ui la cella numerica compatta con unità dentro il campo (oggi `ValueField` in features/foods/components/controls.tsx) e usarla anche in Piano… | ValueField fuori da @sinew/ui |
| 404 | S | packages/ui: ListItem con miniatura (leading piu' grande, immagine con testo alternativo) per l'elenco delle foto; oggi leading e' 40 px e aria-hidden | ListItem senza miniatura |
| 374 | S | packages/ui: pattern IconLink (link-icona 44 px, come IconButton ma naviga) con variante «reveal» (visibile su hover/focus con puntatore, sempre su touch) e Menu di… | IconLink ancora in mealplan/QuietLink.tsx |
| 375 | S | packages/ui Split: prop per mettere il pannello laterale DOPO il contenuto su telefono (nel giorno del Meal Plan il riepilogo spinge i pasti sotto la piega a 390) | Split: il pannello su telefono viene sempre prima |
| 3608 | S | Bottone di testo sotto una nota: il padding laterale del Button text (space-3) obbliga a margini negativi locali (Diario, Promemoria); valutare in @sinew/ui una… | niente bottone di testo a filo |
| 3709 | S | Callout/Card/ListItem: i tre contenitori ripetono il padding a mano (space-4); valutare un token unico --inset-card per non far ridiventare diversi | margine interno ripetuto a mano |
| 317 | S | Skeleton usa uno stile inline (width/height) che la CSP di produzione (_headers: style-src 'self') blocca: sostituire con variabili CSS/classi. Riguarda anche… | stile inline in Skeleton: verificare con la CSP vera |
| 2230 | M | Brand: portare il set di icone dentro @sinew/ui (oggi Icon sta in apps/web e i componenti di ui disegnano a mano chiudi, frecce del DayStrip, lente e caret di… | icone fuori da @sinew/ui |
| 2235 | S | Icone: glifi ancora mancanti rispetto alle azioni dichiarate nel backlog (sposta, riordina/maniglia, modifica, condividi, filtro, ordina) da aggiungere a Icon quando… | glifi mancanti |
| 365 | S | Menu laterale compatto: il pulsante per compattare/espandere ha lo stesso aspetto di una destinazione; distinguerlo (posizione in fondo o separazione) senza bordini… | pulsante compatta uguale a una destinazione |
| 363 | S | theme-color e colori del manifest sono la superficie (#111412) mentre la pagina ora è surface-container-lowest: allineare la barra di stato del telefono e aggiornare… | index.html e vite.config.ts #111412, pagina #0c0f0d |
| 709 | M | Foglio su telefono: gesto «trascina giù per chiudere», verifica del <dialog> modale su iPad Safari (PWA) e Pixel in collaudo, e focus/tastiera virtuale (il campo ora… | nessun trascinamento per chiudere |
| 1462 | M | tutta l'app: pressione lunga su una riga = menu rapido (segna mangiato, quantità, duplica, blocca, togli); doppio tocco sulla quantità = modifica sul posto | nessuna pressione lunga |
| 1461 | L | Piano, Spesa, Dispensa, Alimenti: selezione multipla (pressione lunga sulla riga o Maiusc+clic; Spazio con il focus) e barra di azioni di gruppo (togli, sposta… | nessuna selezione multipla |
| 1463 | M | tutte le aree: scorciatoie da tastiera uniformi (↑/↓ tra le righe, Spazio spunta, Canc toglie, / cerca, ? apre l'elenco) con un unico elenco «Scorciatoie» globale; i… | tasti non uniformi |
| 1464 | M | tutta l'app: annulla gestuale e uniforme: Ctrl+Z ovunque (oggi solo Piano) e annulla persistente nella snackbar; su touch, «Annulla» resta visibile almeno 8 secondi… | Ctrl+Z solo in Allenamento e Piano |
| 1466 | S | gesti su touch: feedback aptico alla soglia dello swipe (navigator.vibrate dove c'è, mai richiesto) e annuncio aria-live «Rilascia per togliere»; preferenza in… | gesti non disattivabili |
| 1074 | M | Transizione tra rotte (dissolvenza breve da token, zero con prefers-reduced-motion): oggi nessuna; richiede un contenitore che non rompa la griglia della pagina | nessuna transizione tra rotte |
| 1075 | S | Titolo di pagina: le pagine di dettaglio con link «su» hanno il titolo più in basso (riga del link) di quelle di primo livello; valutare uno slot fisso o il link… | titolo di pagina ad altezze diverse |
| 1076 | M | Altro/Impostazioni su desktop: la colonna di lettura lascia vuoto il lato destro; valutare un pannello laterale (stato dei dati, ultimo backup, versione) invece dello… | colonna destra vuota in Altro e Impostazioni |
| 2231 | S | Brand: wordmark come tracciato SVG (oggi è testo in Roboto Flex dal CSS; il file docs/brand non lo include) per usarlo fuori dall'app e togliere la dipendenza dal font | wordmark come testo |
| 2232 | S | Brand: schermate di avvio iOS (apple-touch-startup-image) per i modelli di iPad/iPhone dell'utente, generate da tools/brand; oggi iOS mostra lo sfondo del manifest.… | nessuna immagine di avvio iOS |
| 2233 | S | Brand: screenshot nel manifest (richiedenti Android per l'installazione ricca) generati dall'e2e su dati sintetici nelle 3 palette, e og-image con URL assoluto quando… | nessuno screenshot nel manifest |
| 2234 | S | Brand: icona monocromatica «themed icon» di Android 13+ (campo monochrome del manifest, quando Chrome lo supporta) e variante dell'icona per ciascuna palette (oggi… | nessuna icona monocromatica |
| 525 | S | Scorciatoie dell'icona PWA: icone dedicate (una per scorciatoia, 96 px) al posto dell'icona dell'app, e nomi nella lingua scelta (il manifest è statico: valutare un… | scorciatoie senza icone proprie |
| 2702 (+ 6300, 5305) | M | Zod classic mette toJSONSchema in ogni schema (~17 KB raw nel bundle): valutare zod/mini o import mirati per toglierlo dal percorso di avvio | zod classic nella prima visita |
| 2703 | S | Prima chiamata a Intl (ICU) ~25-35 ms in un solo task all'avvio di Oggi (intestazione data): riscaldare prima del primo disegno o sostituire con tabelle; e budget JS… | resta la prima chiamata a Intl |
| 5503 | S | Il precache del service worker (191 file, 3,1 MB) parte 2 s dopo il load: misurare su Pixel 9a e iPad se la prima visita offline resta pronta abbastanza presto… | precache a tempo fisso; misura finale su dispositivo |
| 367 (+ 1057) | M | Regressione visiva: confrontare in CI gli screenshot di design-shots.spec.ts con una base approvata (soglia per pixel), così un cambio di layout non passa inosservato | nessun confronto automatico degli screenshot |
| 372 | S | E2E: gli helper di pagina (watchErrors, importBackup, shot, smallTargets) sono duplicati in pantry-shopping.spec.ts e checkin-progress.spec.ts: spostarli in… | watchErrors e altri helper copiati nei file e2e |
| 461 | M | Test di catena: estensioni non coperte (alimento in ml e a pezzi, interfaccia in inglese, export e ripristino del backup a meta' catena, sync tra due dispositivi… | catena senza ml, pezzi, inglese, backup, due dispositivi |
| 1802 | S | CI: lavoro notturno che esegue la suite e2e con E2E_TODAY su un lunedì, una domenica, un giovedì, fine mese/anno e il 29 febbraio, e con E2E_CPU=2, per scoprire i… | l'unico lavoro notturno è matrix.yml |
| 4502 | M | WebKit: test offline impossibile in automatico (setOffline blocca le navigazioni del service worker); Firefox: pageerror su chunk lazy interrotti da goto anche… | WebKit senza prova offline |
| 3505 | S | Test instabile: ui-review-shots «plan with swipe, storage full» (telefono) a volte non ritrova «Uova di prova» al giro della palette seguente; riprodotto anche su… | test ui-review-shots instabile |

Da riguardare a schermo, non dimostrabili leggendo il codice: 339, 707, 708, 785, 1053, 3908.

**Prompt**

```text
Sei un sub-agente di Sinew. Lotto 10: Sistema UI, guscio, gesti, qualità.
Modello: Sonnet High. Ramo locale: ai/v2x/ui-system, dal ramo di integrazione aggiornato.
Leggi CLAUDE.md, docs/BACKLOG_OPEN.md (§3 «Regole comuni» e la tabella del lotto 10), docs/UI_PLAYBOOK.md.
File tuoi, e solo questi: packages/ui, packages/tokens, apps/web/src/{shell,styles,pwa,i18n}, apps/web/src/features/gestures, apps/web/src/routes/{More,Settings,StyleGuide}.tsx, apps/web/index.html, apps/web/vite.config.ts, apps/web/build, .github/workflows, docs/brand, tools/e2e (helper e configurazione).
Dipendenze: Primo a consegnare: un commit iniziale con 470, 706 (DateField), 482, 404, 374, 375, 3608 e lo swipe nei due versi delle righe (serve a 1457 e 1601), integrato prima che gli altri ne abbiano bisogno. Settings.tsx dopo ai/ux/keys-route; la parte tools/e2e dopo ai/quality/time-proof.
Obiettivo: componenti unici, gesti coerenti, regressioni viste prima dell'utente.
Ordine: 470, 706, 482, 404, 374, 375, 3608 (consegna 1); 742, 317, 363, 1464, 1463, 1466, 709, 2230, 365, 1074–1076 (consegna 2); 372, 1802, 367, 3505, 461, 4502 (consegna 3); poi il resto.
- 1464: un solo registro degli annullamenti; Piano e Allenamento usano quello, le due versioni locali spariscono.
- 363: la pagina è #0c0f0d in forest; il valore viene dai token, non scritto a mano.
- 2702: misura prima; se zod/mini cambia i messaggi o la quarantena, fermati e riporta.
- 367: base degli screenshot approvata, soglia dichiarata; un test instabile non si «aggiusta» alzando la soglia.
- Le altre feature si adeguano ai componenti nuovi nei loro lotti: tu non modifichi features/* oltre a gestures.
Da riguardare a schermo a 390/820/1440, correggendo solo i difetti che vedi: 339, 707, 708, 785, 1053, 3908.
Chiudi con il report chiesto nelle Regole comuni.
```

## 4. Collaudo e ricerca

- **Collaudo dell'utente:** i passaggi sono in `docs/ACCEPTANCE.md`; le righe che lo richiedono sono nel gruppo C.
- **Ricerca scientifica pura:** le righe in attesa di una fonte leggibile sono nel gruppo D; il registro è `docs/SCIENTIFIC_METHODS.md`, sezione «Non adottate / in sospeso».

## 5. C — servono servizi, chiavi o dispositivi reali

| SNW | Versione | Che cosa |
|---|---|---|
| 124 | V1.1 | Integratori: una sola notifica per tutto ciò che scade allo stesso orario (con l'app aperta, nella coda push e nel file calendario); «Taken» sulla notifica li segna tutti |
| 169 | V1.1 | Ricetta da link: «From a link» nell'import ricetta: legge la ricetta strutturata della pagina (schema.org) o il testo, poi l'AI converte in grammi e abbina i cibi che hai |
| 273 | B5 | Produzione: impostare VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY del progetto di produzione nell'ambiente di build (apps/web/.env contiene il progetto DEV… |
| 343 | V0.5 | AI nell'app: verificare con una chiave reale i modelli Gemini usati (alias gemini-flash-latest e gemini-flash-lite-latest in features/ai/services.ts), il limite di 4… |
| 346 | V0.5 | Scanner: collaudo su dispositivi reali (Pixel 9a con BarcodeDetector nativo, iPad Air 4 Safari e PC Fedora con il decodificatore JavaScript @zxing/library 0.21.3)… |
| 390 | V0.5 | intervals.icu in lettura: la rete (endpoint /athlete/{id}/events—activities—wellness, Basic auth «API_KEY:chiave», CORS dal browser con l'header Authorization) NON e… |
| 395 | Beta | intervals.icu: «Invia a intervals.icu» (buildIcuUpdate) con conferma esplicita: solo dalla Beta; oggi nessun codice invia nulla (test: ogni richiesta e un GET senza… |
| 396 | V1 | intervals.icu: l'importazione scrive attivita e passi nelle collezioni sincronizzate activities e daily_steps (id deterministici: due dispositivi convergono)… |
| 425 | V1 | Workout Live: suoni e voce con schermo bloccato (WebAudio e speechSynthesis possono essere sospesi dal sistema; valutare Media Session e un wake lock + prova su Pixel… |
| 502 | V0.5-alpha | Provare «Compila con AI» con una risposta REALE di Gemini (mai fatto: nei test la risposta è inventata): verificare il prompt (apps/web… |
| 542 | V1-beta | Foto prodotto: URL firmati (createSignedUrl) a breve scadenza solo lato client, rinnovo se scaduti, nessun salvataggio dell'URL; verifica su dev che il bucket sia… |
| 572 | V0.5 | Misurare con la chiave reale i tempi di «Compila con AI»: la revisione mostra «Risposta di <modello> in N s»; verificare (a) se thinkingLevel:minimal /… |
| 724 | V1-beta | Validare le soglie dei controlli sulle stime AI (Atwater ±20 kcal/15%, discordanza 15%/10 kcal, sale 30 g) con misure su un insieme di alimenti noti e due modelli… |
| 728 | V0.5 | Verificare con una chiave Gemini reale i due modelli pinnati (gemini-3.5-flash, gemini-flash-lite-latest) e i livelli di ragionamento nel tasto «Genera con IA… |
| 807 | V1-beta | Misurare con la chiave reale la latenza della lettura foto (mediana e 95° percentile, quante volte entra il secondo modello) e regolare i 5 s di attesa del hedge |
| 862 | V1.1 | Import ricetta da link affidabile: la lettura dal browser è bloccata da CORS e dalla CSP (connect-src elenca solo gli host noti), quindi di norma si ricade sul testo… |
| 900 | V1-beta | Collaudo della bilancia S400 sul Pixel 9a (Chrome): la scelta del dispositivo (oggi tutti i dispositivi, senza filtro) elenca la S400? watchAdvertisements consegna il… |
| 1160 | V1-beta | CI: dopo la prima run reale su GitHub del nuovo ci.yml misurare i tempi di ogni lavoro e regolare il numero di shard e2e (4 ora) e i timeout; valutare un job di… |
| 1191 | V1-beta | Redesign 3a: la schermata Foto/scan con una fotocamera vera (390/820/1440) e la revisione AI sono state viste solo senza fotocamera (ambiente headless): confermare lo… |
| 1201 | V1-beta | Workout Live: collaudo su Pixel 9a e iPad con mano sudata (target 64 px, vassoio ancorato in basso, modo focus senza navigazione); valutare orientamento orizzontale… |
| 1243 | V1-beta | Collaudo S400 reale: verificare che l'impedenza a 50 kHz decodificata sia il modulo —Z— in ohm con valori plausibili (ordine 400-600 ohm in un adulto) e stabile tra… |
| 1803 | V1 Beta | capture.spec:61 (camera live, decodifica del codice dal flusso fake) non riprodotto in locale neppure con E2E_CPU=3: da riprovare su un runner CI con la camera finta… |
| 2000 | V1-stable | Produzione: disattivare le registrazioni pubbliche in Supabase Auth (la chiave publishable è pubblica, l'interfaccia chiusa non basta) e seguire la lista «Prima della… |
| 2004 | V1.1 | USDA: passare la chiave nell'header X-Api-Key invece che nell'indirizzo, se il servizio lo permette da browser (CORS da verificare con una chiamata reale); oggi… |
| 2005 | V1.1 | Dipendenze di sviluppo: 3 avvisi moderati (minimatch via eslint, glob via workbox-build) che chiedono una versione maggiore; aggiornare quando i pacchetti a monte la… |
| 2107 | V1-beta | Compatibilità (P1) — Primo giro reale della matrice su Firefox e WebKit: le configurazioni non sono mai state eseguite (mancano le librerie di sistema nell'ambiente… |
| 2108 | V1-stable | Collaudo (P1) — Prove su dispositivo vero non automatizzabili: Web Bluetooth con la bilancia S400, fotocamera e codici a barre, installazione PWA su iPad, persistenza… |
| 2400 | V1-stable | Foto: collaudo su Supabase dev (non fatto: nessun progetto reale contattato): migrazione 20261224120000 (trigger su auth.users e funzioni security definer di… |
| 2501 | V1-stable | Sicurezza (P2) — recipe-import: DNS rebinding non mitigato (risoluzione e connessione separate); valutare un proxy in uscita con indirizzo fissato o un controllo… |
| 2502 | V1-stable | Produzione (P1) — Prima esecuzione reale di deploy-production.yml e della funzione recipe-import (deploy, prove 3b.3 di PRODUCTION.md) su dev prima e poi su prod —… |
| 2511 | V1.1 | Web Push ad app chiusa: serve un server con chiave VAPID (segreto in Supabase), tabella delle iscrizioni e un pianificatore; oggi ad app chiusa vale solo il file .ics |
| 3003 | V1 Beta | Import Engine: prova con il backup REALE dell'utente (non fatta: solo fixture sintetiche); eseguire docs/ENGINE_IMPORT_GUIDE.md nei 7 giorni di collaudo e registrare… |
| 3423 | V2.0 | Avvisi meteo e notifiche push (pioggia in arrivo prima di un allenamento): richiedono un server e Web Push con chiavi VAPID (segreti) |
| 3501 | V1.4 | intervals.icu: dichiarare il metodo della HRV importata (oggi «non indicato», quindi la media rMSSD di SCI-WE-02 non si applica) dopo averlo verificato nella… |
| 3601 | V1.3 | Invio a intervals.icu dei soli workout modificati (POST/PUT evento) con anteprima e un tocco: implementato (V1.3) ma endpoint e corpi verificati solo sulla… |
| 3604 | V1.5 | Import attrezzatura da intervals.icu (GET /athlete/{id}/gear) e collegamento automatico alle attività |
| 3907 | V1.6 | V1.6 prove su Supabase vero (serve la conferma dell'utente): cronologia locale + sync tra due dispositivi (la versione sostituita da un pull viene salvata?)… |
| 4203 | V1.9 | Piatto da foto: prova con chiave reale su 10 piatti noti (errore kcal e grammi), tarare il prompt e i modelli (oggi riusa i «readers» di visione); eventuale confronto… |
| 4303 | V2.0 | Assistente: prova con una chiave Gemini reale (qualità delle risposte, quante finiscono messe da parte, token veri contro la stima). Serve la chiave dell'utente sul… |
| 4500 | V1 Beta | Matrice Firefox/WebKit fuori dai 4 shard obbligatori: profili firefox 390/820/1440 aggiunti, timeout 60 s; promuovere uno smoke negli shard solo dopo 3 notti verdi… |
| 4501 | V1 Beta | Collaudo manuale Firefox/Brave/Safari iPad: checklist I1-I12 in docs/ACCEPTANCE.md blocco I (offline PWA iPad, safe-area, File System, Web Share, input data/ora… |
| 5403 | V1.5 | Riepilogo stampabile: intestazione e numero di pagina in stampa, bordi tra le righe su carta, PDF di prova a colpo d'occhio su Safari iPad (la stampa è stata… |
| 5603 | V1.x | Leggere da intervals.icu lo sforzo già indicato lì per la seduta, dopo aver verificato nella documentazione ufficiale nome del campo e scala; quello scritto in Sinew… |
| 5702 | V2.0 | USDA (ex SNW-2004): chiave in X-Api-Key invece che nell'indirizzo. Non verificabile senza una chiamata reale (serve sapere se api.nal.usda.gov accetta l'header da… |
| 5800 | V1-stable | Quote/frequenza push_records (SNW-2001): provare sul progetto dev che PostgREST restituisca 413/429 con code PT413/PT429 e che l'app mostri «spazio pieno»/«troppi… |
| 5801 | V1-stable | delete-account: provare sul progetto dev con un account di prova (Storage list/remove con service role, auth.admin.deleteUser, trigger photo_storage_guard_account)… |
| 5802 | V1-stable | pg_cron: verificare su dev e prod che il job sinew-purge-record-history risulti attivo in cron.job e senza errori in cron.job_run_details Valutata 25/12/2026… |
| 5803 | V1-stable | recipe-import: DNS rebinding residuo (DNS ostile che risponde pubblico a entrambe le risoluzioni): proxy in uscita con indirizzo fissato o connessione TLS con… |
| 6102 | V1.5 | Riepilogo stampabile: i margini della pagina (intestazione corrente e «pagina n / N») non sono disegnati da Safari; verificare su iPad Air 4 (stampa/PDF) e, se manca… |
| 6201 | V1 Stable | USDA FDC: osservare una risposta reale di /v1/foods?fdcIds=…&nutrients=205,291&format=abridged con una chiave propria e confrontarla con la specifica usata dal… |
| 6502 | V2.0 | Riepilogo stampabile: PDF di prova a colpo d'occhio su Safari iPad (verificato solo in emulazione di stampa Chromium); da fare al collaudo dell'utente |
| 6600 | V2.0 | Promemoria dello sforzo dopo 30 minuti: con l'app chiusa non suona (timer e notifica locale solo ad app aperta o al ritorno nella pagina). Serve una notifica… |
| 6601 | V2.0 | Collaudo con TalkBack della barra bassa a 320 px e testo al 200 % (l'indizio di scorrimento è solo visivo) e nei browser senza scroll-driven animations (lì la barra… |

## 6. D — rimandate per scelta o in attesa di fonti lette

| SNW | Versione | Che cosa |
|---|---|---|
| 026 | V1.1 | Food Coach realistico: ricette/integrazioni coerenti, niente cibi casuali per chiudere i macro; whey se appropriata |
| 041 | V1.1 | Carboidrati periodizzati sul carico e fueling durante l'esercizio come intervalli (120 g/h mai default) |
| 042 | V1.4 | Idratazione e sodio durante sforzi lunghi: indicazione prudente, non prescrittiva |
| 086 | V1.5 | Correlazioni con sonno, allenamenti, recupero, attività fisica già registrati |
| 099 | V1.1 | Consigli alimentari dettagliati pre-gara (per sport) e post-gara; strategia di gara dettagliata |
| 133 | V1.2 | Scarico raggiungibile anche da Settings › Live workouts & timer («Deload weeks»): vale per la Season e per i nuovi programmi; indica dove trovare il resto (la Season comp |
| 148 | V1.4 | Lab (richiesta 25/10: «dati da nerd, super affidabili»): Progress › Lab — carico e monotonia/strain di Foster, distribuzione facile/moderato/duro a 28 giorni, efficienza |
| 167 | V1.4 | Stima del peso nei buchi con correzione retroattiva alla pesata successiva (docs/WEIGHT_ESTIMATE.md): grafico, riquadro di Today, report; solo visualizzazione |
| 170 | V1.3 | Correzione kcal per dispositivo: la letteratura trovata (Shcherbina 2017) dice che nessun polso stima bene le kcal (errore ≥20%) ma la FC sì in attività ritmiche; non sta |
| 175 | V1.3 | D20 fattore FC→kcal per dispositivo appreso dai tuoi dati (M7b-2c, formula approvata il 26/10): per ogni sensore, dalle sessioni degli ultimi 90 giorni con FC e kcal real |
| 181 | V1.3 | AEE giornaliera dell'orologio → NEAT con la stessa base dell'EAT (richiesta 26/10): con la AEE «active» digitata nel check-in, NEAT = AEE − la quota di allenamento netta |
| 219 | V1.1 | M7d/M7e: proposte di formula con fonti PubMed pronte in docs/NUTRITION_PROPOSAL_M7DE.md (D10 Ten Haaf/Cunningham/De Lorenzo verificati, D13 fueling 30–60/90 g/h, D14 idra |
| 220 | V1.3 | Sottostima diversa per dispositivo (richiesta 24/10): smartwatch al polso e fascia cardio non sottostimano le kcal allo stesso modo (né sovrastimano uguale). Oggi il sens |
| 248 | V2.0 | Versione definitiva: l app deve supportare in generale tutti gli sport principali (corsa, ciclismo, nuoto, calisthenics, forza, calcio e sport di squadra, sport di… |
| 382 | V1 | Import UI: lettura dal vecchio Supabase (sola lettura, in memoria) oltre al file; Web Worker per file molto grandi; foto (SNW-145) e chiavi (SNW-242) |
| 503 | V1.1 | Intervallo (min–max) dei valori stimati dall'AI: oggi il dominio (proposeFoodFill/AiFoodFillAnswer) dà solo confidenza e motivo, non un intervallo per campo… |
| 541 | V1.1 | Foto prodotto: job di pulizia degli oggetti orfani in food-photos (oggetti senza alimento 'own' corrispondente in records, upload mai agganciati, cancellazioni… |
| 588 | V1.1 | Peso crudo/cotto (resa di cottura) per alimenti pesati cotti (riso, pasta, carne): un alimento ha un solo set di valori per 100 g, quindi pesare cotto un alimento… |
| 661 | V1-beta | BMI nel registro scientifico: scheda in SCIENTIFIC_METHODS (definizione kg/m², fasce OMS con fonte, limiti per atleti/minorenni/età) prima di mostrare fasce o… |
| 662 | V1-beta | Previsione della data di raggiungimento di un obiettivo di peso/grasso: oggi l'anello mostra solo avanzamento e giorni alla scadenza; la previsione richiede un metodo… |
| 721 | V1-beta | Banca dati italiana (CREA Tabelle di composizione degli alimenti) e CIQUAL (ANSES) come fonti di riferimento quando le condizioni di riuso sono chiare; CREA è la più… |
| 903 | V1-stable | Bilancia S400: due persone che salgono nello stesso minuto (id della pesata = minuto di inizio) e riconoscimento della persona dalla bilancia; pesata «standard»… |
| 961 | V1-beta | Corsa: correzione del costo per dislivello (salita/discesa) in SCI-EN-07, da fonte primaria; oggi modello in piano |
| 962 | V1-beta | Kcal dell'orologio: chiarire per fonte (Garmin, Polar, Strava via intervals.icu) se sono lorde o nette e adattare il ramo dispositivo di SCI-EN-04 |
| 1091 | V1-beta | Sforzo dichiarato per forza e calisthenics (leggero/moderato/intenso, a un tocco dopo la sessione o dal RIR/carico del piano) per scegliere il codice del Compendium… |
| 1093 | V1.1 | Altri sport del Compendium (sci di fondo, kayak/SUP, arrampicata, yoga, HIIT, ellittica…): estendere la tabella con codici letti dalla fonte e la mappa dei tipi… |
| 1094 | V1.1 | Escursione: scegliere il codice dal dislivello e dalla pendenza media (17032–17040 'climbing hills') invece del fisso 17080 |
| 1182 | V1-beta | Messaggi it/en caricati per lingua: i cataloghi di schermata portano entrambe le lingue (i messaggi del piano pasti pesano ~12 KB gzip e Oggi li scarica per intero… |
| 1241 | V1-beta | Composizione corporea: leggere il testo primario di Jebb 2000 (equazione piede-piede Tanita contro 4C, PMID 10743490) e di Sun 2003 (PMID 12540391); se i coefficienti… |
| 1303 | V1.1 | SCI-BC-05: valutare una confidenza «media» (richiede un nuovo livello in Quantity.confidence) solo se esiste evidenza sull'errore residuo della stima calibrata con… |
| 1465 | V1-stable | Piano pasti, Spesa: trascinare dalla Dispensa o dalla Spesa al Piano («cosa posso cucinare con questo») e viceversa; clip a più pasti (oggi uno solo) |
| 2510 | V1.1 | Fasce giornaliere di carboidrati per carico (3–5 / 5–7 / 6–10 / 8–12 g/kg): non adottate perché il testo primario (Burke 2011, ACSM 2016) non era leggibile; leggerlo… |
| 2704 | V1 Beta | Avvio di Oggi: i cataloghi di testi di Piano, dati e intervals.icu si caricano interi e in due lingue per poche frasi (~25 KB gzip nei sorgenti); separare le chiavi… |
| 2800 | V1 Stable | A11y/i18n: le scorciatoie della PWA (manifest, pwa/shortcuts.ts) sono solo in italiano: il manifest è statico, serve una variante per lingua o localizzazione per lang… |
| 2804 | V1.5 | Correlazioni tra sensazioni (umore, energia, stress, sonno percepito, dolori) e sonno misurato, allenamenti, recupero: solo dopo scheda nel registro scientifico con… |
| 2902 | V1 Stable | Fabbisogno osservato (SCI-EN-06): la sigma della pendenza del peso tratta le pesate come indipendenti; stimarla con errori correlati (fonte da leggere) e mostrare il… |
| 3424 | V1.3 | Classi di pioggia SCI-WX-01: soglie dal Glossario AMS non lette dal testo primario (sito bloccato dal fornitore, 24/12/2026); rileggere e passare lo stato a «testo… |
| 3603 | V1.4 | Fattore kcal per dispositivo (da FC o da orologio) e confronto con la stima fattoriale: serve revisione scientifica (SCI) prima di qualsiasi numero |
| 3607 | V1.5 | Dolori e Check-in: definire «sessione dura o lunga» dal registro scientifico (oggi il promemoria mattutino scatta dopo qualsiasi allenamento registrato) e usarlo… |
| 3905 | V1.7 | Cronologia: limite per dimensione/età oltre alle 20 versioni, ed esclusione delle collezioni molto rumorose (se emerge un problema di spazio); decidere se la… |
| 4000 | V1.7 | Pressione: classi ESC/ACC/AHA, solo dopo lettura dei testi primari e decisione dell'utente; oggi non incluse perché sarebbero soglie nostre |
| 4003 | V1.7 | Esami del sangue: allegare il file del referto (txt, PDF o foto) invece di incollare il testo |
| 4102 | V1.8 | Giri del dispositivo: l'API intervals.icu non li espone nei flussi (l'attività ha solo icu_lap_count; GET /activity/{id}/intervals dà gli intervalli rilevati o… |
| 4106 | V2.0 | Segmenti su percorso (stessa strada, tempo per tratto) tra sessioni diverse: richiede abbinamento di tracce GPS, nessuna fonte validata letta: backlog… |
| 4204 | V2.0 | Piatto da foto: ingredienti collegati al database (USDA/CREA per nome) per sostituire la stima del modello con valori di riferimento per 100 g; salvare come ricetta o… |
| 4306 | V2.0 | Assistente: i numeri piccoli in lettere (due, tre, sei) non si distinguono da parole comuni e li vieta solo il prompt; una cifra giusta può finire in una frase… |
| 4401 | V1.4 | Grafici: Sparkline, ZoneBar e Ring senza lettura del valore al tocco o da tastiera (oggi solo tabella) |
| 4403 | V1.5 | Andamenti: scorciatoie del periodo a mano (mese scorso, quest'anno, dall'ultima gara) e memoria dell'ultimo periodo scelto; le date mostrano il formato del browser… |
| 5604 | V1.x | Usare lo sforzo della seduta per scegliere il codice del Compendium di forza e calisthenics (SNW-1091): serve una fonte che leghi RPE e MET, senza la quale non si fa |
| 5700 | V2.0 | PWA/i18n (ex SNW-2800): le scorciatoie del manifest restano solo in italiano. Il manifest web non ha localizzazione per scorciatoia (solo lang/dir del file) e la… |
| 5701 | V2.0 | Errori tecnici residui per scelta: problem.* della dispensa (il dettaglio sta già dentro «Problemi», ripiegato; frasi senza {reason} richiedono codici di dominio con… |
| 6200 | V2.0 | Proteine per atleti ibridi: cercare evidenza in deficit per l'endurance e decidere se proporre 1,8 g/kg nei giorni di carico di corsa; poi eventuale obiettivo per kg… |
| 6500 | V2.0 | Andamenti › Date: scorciatoia «anno scorso» a 365/366 giorni: oggi il massimo è 364 giorni (52 settimane) e il periodo prima/anno prima ne dipende; valutare 366 solo… |
| 6501 | V2.0 | Andamenti: scegliere quale anno passato usare come confronto (l'anno in cui il diario è più fitto) invece dei soli 364 giorni prima |
| 6503 | V2.0 | DayStrip: i salti per mese e anno sono attivi solo negli Andamenti; valutare le altre schermate che lo usano (foto, misure, calendario) se emerge un giorno lontano da… |

## 7. Il resto

**Prenotate da altri rami attivi:** 6902, 7002, 7003 (6902 `ai/ux/keys-route`; 7002 e 7003 `ai/polish/layout-6`).

**Regole di processo o cornici, non lavori:** 256, 587, 1110, 1111, 1134, 2807.

**Scartate o rimosse per decisione** (gare, funzioni di Engine non portate): 043, 059, 065, 066, 067, 068, 069, 147, 150, 151, 152, 154, 156, 157, 162, 171, 293, 560, 561, 562, 563, 564, 565, 566, 567, 1245.

**Già nel codice ma senza «FATTO» nella mappa** (169): 007, 046, 053, 054, 062, 063, 080, 081, 082, 083, 084, 085, 087, 095, 129, 131, 134, 136, 165, 173, 226, 281, 282, 283, 284, 285, 286, 287, 288, 289, 290, 291, 292, 294, 295, 296, 301, 302, 304, 307, 308, 310, 315, 318, 319, 320, 330, 332, 334, 342, 345, 350, 362, 364, 366, 369, 370, 371, 373, 376, 381, 391, 392, 400, 401, 402, 427, 460, 480, 481, 490, 491, 496, 520, 526, 540, 551, 570, 580, 581, 582, 583, 584, 585, 586, 600, 601, 620, 621, 641, 644, 645, 646, 700, 701, 702, 703, 705, 760, 761, 762, 780, 781, 782, 840, 860, 920, 924, 925, 932, 972, 973, 991, 993, 1001, 1005, 1031, 1045, 1064, 1065, 1070, 1081, 1161, 1180, 1181, 1183, 1190, 1203, 1205, 1453, 1454, 1501, 1741, 1801, 2001, 2002, 2110, 2601, 2805, 2903, 3303, 3304, 3415, 3416, 3420, 3421, 3422, 3605, 3800, 4600, 4701, 4702, 4703, 4704, 4705, 4900, 4905, 4906, 4908, 5000, 5100, 5101, 5402, 5902, 6001, 6202, 6204, 6301, 6703.

Fra queste, 373, 644, 780, 781, 1161 e 1180 sono dedotte da lavori successivi, non da una prova diretta nel codice.

**Con «FATTO», «DONE» o simile già scritto nella mappa** (170): accettate come tali, controllate solo a campione.

