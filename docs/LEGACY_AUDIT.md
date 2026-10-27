# LEGACY_AUDIT — audit del vecchio Engine e inventario Keep / Simplify / Later / Remove

Data: 27/10/2026. Stato: **bozza aggiornata con le risposte dell'utente G1–G7**. Nessun file del vecchio Engine è stato modificato. La mappa riga per riga dei requisiti è in `docs/LEGACY_MAP.csv`.

Metodo: ho letto `AGENTS.md`, `docs/HANDOFF.md`, `ROADMAP.md`, `PRODUCT_REQUIREMENTS.md` (A–L, R, D, T), `ARCHITECTURE.md`, `BIA_PROPOSAL.md`, `SECURITY_AUDIT.md`, `docs/review/AUDIT_2026-10-26.md`, lo schema Supabase e la struttura di `source/`. Ho misurato il codice con grep/wc. **Non** ho letto riga per riga le 17.000 righe dell'app e **non** ho eseguito la suite di test in questa sessione: i numeri sui test sono quelli dichiarati dai documenti e dai file presenti. Dove una cosa è mia deduzione lo scrivo.

---

## 0. Aggiornamento con le risposte dell'utente (G1–G7)

**Deciso dall'utente:** Energy battery e stima del sonno → **Remove** · Journal → **Simplify** · Level → **Simplify** · Season/periodizzazione → **Simplify** · Workout story / PDF recap / Share profile → **Keep** · Foto di progresso → **Keep** · Cheat meal con stima AI → **Keep** · Scontrino da foto con AI → **Remove** · Contaflessioni → **Remove**.
**Ancora senza risposta:** Endurance Cup / Fire Set / Race circuits (resta *Later V2.0, modulo gara* come mia proposta) e G2 (funzioni mai usate).
**Funzioni "da non perdere" (G1)** — diventano criteri di accettazione di V1: IA che compila i campi vuoti dei food · piano pasti settimanale · food · ricette · lista della spesa · magazzino · dati tecnici e **record dei massimali** · **zone di corsa** · **planner allenamenti con possibilità di spostarli e cambiarli** · **comprensione e modifica degli script intervals** · report · dati del fisico e progressi · **abitudini** · **costo degli alimenti** · **goal** (G5).
**Conseguenza:** una parte di Training che avevo messo in V1.2 (record, zone, planner, editor di script, goal, report) **entra in V1** (milestone R14–R16 in `docs/ROADMAP.md`). Tutte le release restano per milestone (I3), quindi V1 si prova a pezzi.
**Sport (G4):** corsa e calisthenics (principali), a volte calcio a 5, ciclismo, nuoto → il modello sport è generico (distanza/durata/FC/RPE), con metriche dedicate solo per corsa e calisthenics in V1.
**Workout Live (G7):** restano EMOM, AMRAP, circuiti, intervalli di corsa; il resto è semplificato.
**Principio nuovo, da G6** ("la apro tante volte, vorrei aprirla meno"): ogni funzione si valuta anche per *quante volte costringe ad aprire l'app*. Cattura passiva (bilancia, intervals.icu), moduli precompilati da abitudini, conferma a un tocco.

---

## 1. Cos'è oggi Engine (fatti misurati)

| Misura | Valore |
|---|---|
| App | 1 file `source/engine.html`: 17.059 righe, 2,17 MB, **un solo `<script>`** con `const` top-level |
| Funzioni top-level | 1.006; registrazioni `ACT/INP/CHG` ≈ 746; 12 viste (`VIEWS.*`); 90 registrazioni di `SHEETS.*` su 73 nomi (≈17 riavvolte da wrapper) |
| UI | HTML costruito come stringhe, inserito con `setHTML`; 619 righe con `style="…"` inline; ≈960 `!important` nel CSS (dato di `AGENTS.md`) |
| Artefatto servito | `index.html` 1,77 MB (564 KB gzip) con app inline; `ocr/` 9,3 MB (Tesseract wasm), `vendor/` 1,5 MB |
| Dati | `engine_docs(user_id, path, data jsonb)` su Supabase con RLS; documenti-blob (`settings`, `shop`, `body`, `train`) + collezioni (`foods`, `recipes`, `days`, `logm`) |
| Test | 103 file `.test.js`, ≈788 dichiarazioni di test, smoke a 3 viewport, `layout-audit` |
| Backlog | ≈190 ID (A–K, L1–L218, D, R, T, ENG, P) e 21+ milestone, con stato dichiarato "Fatto" su quasi tutto |
| Storia | 117 commit; dichiarazioni di lavoro in parallelo di più IA con un registro `claim.sh` su un ramo `coord` |

**Cosa funziona bene (da conservare come conoscenza, non come codice):** la separazione concettuale scorta reale / consumo pianificato / consumo effettivo; il modello energetico con provenienza e versioni (`ALGO`); le decisioni scientifiche documentate con PMID; la quantità di casi d'uso reali già scoperti dall'uso quotidiano; i test di scenario a 7 giorni.

## 2. Problemi strutturali (perché non si continua)

Questi punti sono la ragione tecnica del rebuild. Ogni voce ha una prova nei documenti o nel codice.

1. **Un monolite di stringhe HTML senza tipi.** Un `const` usato prima della dichiarazione azzera l'intera app (successo: commit `02f43a9`, pagina bianca). Lo stesso rischio è tornato più volte (`ACT[...]` prima di `const ACT`, ancora il 26/10). Prova: `AGENTS.md` "Trappole note", `HANDOFF.md` §5.
2. **Pattern "wrapper" a cascata.** ≈37 punti in cui una sezione ridefinisce una sheet o una vista precedente e ne modifica l'HTML con regex. Esempio verificato: `ACT["lv-save"]` è definita a riga 9768 e **riavvolta a riga 14760** (`amrapSave`, `liveRecap`) dalla stessa catena che gestisce il salvataggio del workout. Non ho riprodotto il bug "il workout non si salva/non termina" che segnali, ma questa struttura è esattamente dove una terminazione può perdere un passaggio. Va riprogettato come macchina a stati, non corretto.
3. **Sincronizzazione fragile (4 difetti GRAVI in audit indipendente del 26/10):** (a) dati locali cancellati se il primo caricamento dopo l'accesso non finisce; (b) pagina bianca dopo un ripristino con parti interne malformate; (c) il piano pasti non è unito tra dispositivi (vince l'ultimo e si perdono le spunte); (d) liste senza id unico (allenamenti, acquisti, gare cancellate che tornano). Causa comune: un documento jsonb per percorso con unioni scritte a mano caso per caso.
4. **Sicurezza:** XSS dagli **id** nei `data-*` non escapati (un backup malevolo eseguiva JS) con CSP `unsafe-inline`; corretta nel 27/10 con hash CSP, ma la classe di errore nasce dal costruire HTML a stringa.
5. **Navigazione:** il tasto Indietro lascia la fotocamera accesa e la schermata di scansione sotto; scrive `S.shop.checked["undefined"]`; riapre conferme già eseguite. Sono la ragione di L202 e M19. Causa: la cronologia è simulata sopra uno stato interno invece di essere gli URL.
6. **Dominio spalmato:** la spesa/dispensa è stata riscritta più volte (M1, M2, M3, M4d, M5d, M18, M19 ancora da fare); L212 chiede di rifarla "da capo". Le tre ridefinizioni di `shoppingNeeds` unificate in M1 mostrano l'abitudine.
7. **CSS ingestibile:** ≈960 `!important`, 619 stili inline; i fix di layout richiedono "verificare gli override a fondo file".
8. **Processo multi-AI sul file unico:** un solo file da 17k righe in cui più IA lavorano insieme richiede prenotazioni manuali, rami `-wip`, patch non verificate salvate al limite d'uso e perse. Il progetto stesso documenta rami "non verificati" (M12, M17, M18, M21 spike).
9. **Stato dichiarato ≠ stato reale.** Il backlog segna "Fatto" funzioni la cui verifica è parziale (es. contaflessioni "verificato in Chromium, non sul telefono"; 5 milestone "non pubblicate"). Nel nuovo progetto **niente nasce "fatto" per eredità**.
10. **Dati vecchi sporchi:** `null` vs `0` (F-09), id non unici, valori a 0 salvati come noti. Il nuovo modello li tratta nel tipo, non con toppe.

## 3. Cosa NON buttare (conoscenza da portare)

- Regole di dominio: "il piano prenota, mangiare toglie, la lista mostra solo ciò che manca, comprare aggiunge"; invariante Σ pianificato = coperto + da comprare.
- Formule e decisioni **approvate dall'utente** nel vecchio Engine (registro `ALGO`; da rivalutare): calibrazione TDEE v2, kcal nette del riposo per dispositivo, NEAT dai passi, una fonte per sessione, BMR graduale, "sconosciuto ≠ 0". Si **riscrivono** nel nuovo dominio con test numerici indipendenti, non si copiano (regola 3 di `AGENTS.md`: nessuna formula passa senza fonte primaria e test).
- Le ricerche già fatte: `NUTRITION_SPEC.md`, `NUTRITION_AUDIT.md`, `NUTRITION_PROPOSAL_M7DE.md`, `BIA_PROPOSAL.md`, `SLEEP.md`, `BODY_COMPOSITION.md`. Alcune fonti primarie non erano state lette (paywall/403): vale il processo corrente di `SCIENTIFIC_METHODS.md`, con stati **P testo primario / A abstract / S secondaria**. La sola fonte secondaria non basta all'adozione. Il registro Sinew è ancora vuoto.
- Le segnalazioni utente come test: L202 (Indietro), L132/L139 (campi che perdono caratteri), L162 (cognome), bug di Undo, XSS. Diventano test di regressione dal giorno 1.
- Il parser degli script stile intervals.icu e i grafici di anteprima per sport (richiesti esplicitamente).

## 4. Inventario Keep / Simplify / Later / Remove

Legenda: **K** Keep (in V1 come funzione, riprogettata) · **S** Simplify (V1 in forma ridotta) · **L** Later (versione indicata) · **R** Remove. Le righe con ❓ sono quelle su cui la risposta dell'utente cambiava la classificazione: sono state risolte (vedi §0); l'unica rimasta aperta, Endurance Cup / Fire Set / Race circuits, è **Later V2.0** per decisione dell'utente.

### 4.1 Nutrition, Foods & Recipes
| Funzione (ID vecchi) | Esito | Nota |
|---|---|---|
| Archivio alimenti: macro, micro, porzioni, unità, confezioni (A1–A3, C9) | **K** | Modello nuovo: quantità con dimensione e unità tipizzate; `Measured/Derived/Estimated` sul dato |
| Scansione barcode + Open Food Facts (A5, L33–L37, L194) | **K** | Rete e cache riscritte; attribuzione ODbL; mai blocco di sessione (il latch `OFF_UNREACHABLE` era un difetto) |
| Lettura etichetta con AI (L21) | **K** | Passa dal `ProposalReview` (conferma prima di salvare) |
| OCR etichetta sul dispositivo (Tesseract 9 MB) | **L** V1.1 | Peso eccessivo per un fallback; prima BarcodeDetector + AI; valutare modello più leggero |
| Stima kcal/macro dal titolo con AI (L193), alimenti sconosciuti (A6) | **K** | Marcati "stima AI", mai dato ufficiale |
| **Prezzo medio stimato con AI vicino al campo prezzo (NUOVO)** | **K** | Provenienza, unità, valuta, data, conferma; opzione di verifica con **Open Prices** (prezzi osservati, ODbL) dove c'è copertura; mai "prezzo di mercato verificato" |
| Prezzi per kg/confezione/pezzo, supermercati, offerte (A2, L17, L29) | **S** | Negozi + osservazioni di prezzo con data; via swipe, scorciatoie e varianti multiple |
| Aisle/categorie e filtri P/C/F, "Counts as" (C6, A7, L43) | **S** | Una sola tassonomia; filtri come ricerca strutturata |
| Duplicati e alimenti simili (L31, L37, L39) | **K** | Utile; regola unica |
| Ricette: scaling, tempi, costo, snapshot storico (C1, C2, L13) | **K** | |
| Import ricetta da foto/testo con AI (C3) | **K** | |
| Import ricetta da link (L149) | **L** V1.1 | Richiede funzione server (il proxy è scritto ma non collegato): decisione separata |
| "What can I cook" (L14) | **S** | Dentro il planner |
| Scontrino da foto con AI + apprendimento abbinamenti (L75, L87) | **R** (deciso 27/10) | Rimosso dal prodotto; resta l'inserimento manuale degli acquisti |
| Micronutrienti stimati con AI (L16, M7e) | **L** V1.1 | Formule/fonti da approvare |

### 4.2 Meal Plan
| Funzione | Esito | Nota |
|---|---|---|
| Piano giornaliero e settimanale, target, macro, costo del pasto/giorno/settimana (L214) | **K** | Settimana desktop = punto di forza del prodotto |
| Drag & drop, copia/incolla, sposta, duplica, scambia, blocca, annulla (C4, C5, L166, L183, L188) | **K** | Con tastiera e undo/redo di dominio |
| Settimane salvate / ripeti (L179) | **S** | "Modelli" di settimana |
| Auto-plan deterministico + abitudini (L28, L180–L182) | **K** | Vincoli verificabili dopo la generazione; l'AI propone, non inventa numeri |
| Piano AI settimanale (E1–E2) | **S** | Un'azione nello stesso foglio dell'auto-plan |
| Sgarro/cheat a calorie + stima AI (L98, L88) | **S** | Voce "fuori piano" con kcal stimate |
| Compensazione automatica degli sgarri sui giorni successivi (`day.adj`) | **R** V1 | Fonte di bug GRAVI (compenso orfano); eventuale versione manuale in V1.1 |
| Pasti cotti una volta mangiati due (pairs) | **L** V1.1 | Automazione "ripeti pasto" nel planner |
| Ottimizzatore con vincoli, svuota-dispensa, strategie di spesa (E3–E5) | **L** V1.1 | Dopo il motore unico |

### 4.3 Shopping List & Pantry
| Funzione | Esito | Nota |
|---|---|---|
| Un solo motore: scorta, piano, lista, acquisto, consumo (M1, ENG-03) | **K** (cuore V1) | **Ledger di movimenti** (acquisto/consumo/correzione/scarto) + proiezioni pure: scorta reale ≠ consumo pianificato ≠ consumo effettivo per costruzione |
| Finestre della lista (settimana, prossima, N giorni, custom) (B2) | **K** | |
| Elenco "coperto da casa", data di esaurimento, previsione a una data (B3, A4, L5) | **K** | Solo lettura |
| Quantità a confezioni, mezzo pack, scelta dalla dispensa (L208–L210, L203) | **K** | Il pack è parte del modello d'unità |
| Sostituisci prodotto, ricetta dentro, annulla (L17, L189, L204) | **S** | Un flusso solo |
| Extra non alimentari, ricorrenza, cronologia (B5) | **S** | |
| Spese: sezione con dati estratti (L215) | **L** V1.1 | Non fatta nemmeno nel vecchio |
| Scadenze, "use soon", notifiche scorte | **S** | Notifiche in V1.1 |

### 4.4 Check-in & Energy
| Funzione | Esito | Nota |
|---|---|---|
| Peso, % grasso, trend, check-in con selettore data (I1, L22) | **K** | Peso/grasso con provenienza (manuale, bilancia, intervals.icu) |
| Profilo atletico, obiettivi, fasi (cut/maintain/bulk) | **K** | |
| BMR/RMR: candidati legacy Mifflin e Katch-McArdle | **K** (funzione) | Nessun default Sinew adottato: scelta delle formule in R-SCI |
| BMR alternativi (Harris-Benedict, Ten Haaf, De Lorenzo, Cunningham) (D10) | **L** V1.1 | Coefficienti Ten Haaf non verificati sul testo primario |
| TDEE e calibrazione (D8, L154, L173–L174) | **K** (funzione) | Modelli legacy da rivalutare in R-SCI; nessuna formula già approvata per Sinew |
| NEAT dai passi (L1, L168, L172) | **K** | |
| EAT netto per dispositivo, una fonte per sessione (D5b, D7) | **K** | Evita i doppi conteggi richiesti |
| Fattore FC→kcal appreso per dispositivo (D20) | **L** V1.3 | Serve storia di dati reali |
| AEE automatica in ombra (D18 P0/P1) e backtest | **L** V1.3 | Non è mai uscita dall'"ombra" |
| "Come è calcolato" con tutti i passaggi (D3, L185) | **K** | È la trasparenza scientifica |
| Avvisi sui macro, sconosciuto ≠ 0 e copertura (D11, D12) | **K** | `null` come tipo, non convenzione |
| Peso stimato nei buchi, massa magra con incertezza (L136, L147) | **S** | Massa magra con intervallo in V1; stima buchi V1.4 |
| Fueling durante lo sforzo, carb periodizzati, idratazione, EA/REDs (D13–D15, L103) | **L** V1.1/V1.4 | Soglie e fonti da approvare |
| Batteria energetica (Borbély), stima del sonno (L120, L135, SLEEP.md) | **R** (deciso 27/10) | Rimosse |
| Journal, DOMS, training feel, correlazioni (K1–K10, L145) | **S** V1.5 (deciso: semplificare) | Voci del giorno + andamento; correlazioni e riepilogo AI solo se restano utili |

### 4.5 Xiaomi S400 (nuovo, V1)
| Funzione | Esito | Nota |
|---|---|---|
| Lettura BLE (annunci MiBeacon, decifratura con bind key) | **K** | Solo Chrome/Chromium con Web Bluetooth (Pixel sì; **iPad no**: nessun Safari). Fallback manuale e via Vitals/intervals.icu |
| Dati grezzi per pesata (peso, Z50, Z250, ora, flag standard/non standard) | **K** | Il battito non si mostra (non serve) |
| Equazione massa magra (Matias 2021, atleti) | **K sperimentale** | Spenta di default; **la formula la sceglie R-SCI con le fonti**; senza DXA nessuna taratura: confidenza "bassa" dichiarata |
| Altri algoritmi (Sun 2003, Janssen, acqua, angolo di fase, formule del firmware) | **R** V1 | Ingressi non disponibili o non validati (`BIA_PROPOSAL.md` §3) |
| Taratura personale con riferimento | **L** | Aprirà quando avrai un riferimento (DXA o altro) |
| Condivisione pesata: PNG 1080×1920 (9:16) + testo compatto | **K** | Stessa fonte di calcolo dell'app |

### 4.6 Workout Live (semplificato)
| Funzione | Esito | Nota |
|---|---|---|
| Player: esercizi, serie, recuperi, timer, superserie, circuiti | **K** (UX da zero) | Macchina a stati con scrittura anticipata su IndexedDB (idle → ready → running → resting → paused → finishing → saved) |
| Volumi separati suoni/voce | **K** | Due nodi di gain; `SpeechSynthesisUtterance.volume` |
| Pausa, ripresa, completamento, offline | **K** | Cronometri su timestamp, non su tick |
| **Salvataggio e terminazione corretti** | **K** | Test di regressione dedicato |
| Contaflessioni automatico (L27, M12) | **R** | Richiesto dall'utente |
| **Planner allenamenti: spostare e cambiare i workout**; **editor e comprensione degli script intervals** (G1) | **K** V1 (milestone R15) | Prima era V1.2: lista "da non perdere" dell'utente |
| Suggerimenti prima dell'avvio, progressioni, "don't have it" (L26, L48–L51) | **L** V1.2 | Schede e progressioni |
| Anelli, varianti, avvisi anelli (L49, L54, L61) | **L** V1.2 | |
| Race circuits / Endurance Cup / Fire Set rev. 5 / ranking (L124–L127, L138, L151) | **L** V2.0 ❓ | Modulo gara; architettura prevista, non in V1 |
| Workout Score, Lab (H4–H7, L111–L113) | **L** V1.4 | |
| Level (L116–L118) | **S** V1.4 (deciso 27/10) | Livello runner e calisthenics in forma ridotta |
| Recap PDF (L115) | **K** V1.2 (deciso 27/10) | Generato localmente |
| Story dell'allenamento (L74, L96), Share profile (L70) | **K** V1.2 (deciso 27/10) | La story della *pesata* è in V1 |
| Anteprima grafica del workout dallo script, per sport (L125, L131) | **K** | Richiesta esplicita: stesso parser dello script |
| Parser degli script (sintassi intervals.icu estesa) | **K** | Riscritto con grammatica e test di proprietà |

### 4.7 Integrazioni
| Funzione | Esito | Nota |
|---|---|---|
| intervals.icu: attività fatte e da fare, wellness, passi/FC/kcal (lettura) | **K** (minimo) | Chiave solo sul dispositivo |
| intervals.icu: scritture (eventi, attività manuali, wellness) | **L** V1.3 | L'audit M6 aveva già trovato scritture non volute |
| Analisi stream completo, zone, Lab (L110, L112) | **L** V1.3–V1.4 | |
| Meteo e pagina pre-allenamento (F1–F4, L72) | **L** V1.3 | |
| Open Food Facts | **K** | Vedi 4.1 |
| Provider AI con catena di fallback (L40) | **K** | Un solo gateway, risposte validate con schema |

### 4.8 Piattaforma e UX
| Funzione | Esito | Nota |
|---|---|---|
| PWA installabile, offline-first, aggiornamento controllato | **K** | |
| Sync multi-dispositivo + backup/ripristino/esporta | **K** (cuore V1) | Riprogettata (vedi `docs/ARCHITECTURE.md`) |
| Menu laterale/rail su tablet-desktop, bottom bar su telefono (J1) | **K** | |
| Scorciatoie da tastiera (L191) e comandi rapidi | **K** | Registro comandi unico |
| Tema scuro unico (deciso F3), movimento ridotto, accessibilità (J2, J3) | **K** | |
| Foto di progresso con confronto (L109, L113, L114, L119) | **S** | Fronte/lato/retro, due date, bucket privato; migrazione foto richiesta (B4) |
| Misure corporee, BMI (L107) | **K** | |
| Today come dashboard del giorno (L201) | **K** (nuovo disegno) | |
| Notifiche e promemoria (integratori, controlli, pre-workout) (L66–L67, L99, L101, L213) | **L** V1.1 | Web Push richiede server; su iPad solo da app installata |
| Integratori | **L** V1.1 | |
| **Report** (settimanali/mensili), **abitudini** (Habits), **costo degli alimenti** (G1, L214) | **K** V1 (milestone R16) | Excel solo dopo |
| Tools: timer + calcolatori (L140) | **S** | 1RM, passo/previsione gara, dischi in V1; il resto V1.2 |
| **Record e massimali** (1RM, PB), **zone di corsa**, **goal** (G1, G5, L121) | **K** V1 (milestone R14, R16) | Dalla lista "da non perdere" dell'utente |
| Season/periodizzazione, gare | **S** V1.2 (deciso 27/10) | Calendario gare e blocchi in forma ridotta |
| Statistiche di training (H1–H3) | **L** V1.2/V1.4 | |
| "Share my profile" (L70), scorciatoie "icona" (L100) | **S** | Manifest shortcuts sì; condivisione profilo Later |

### 4.9 Cose tecniche del vecchio da NON portare
`shim.js`/`after.js`/`icu-direct.js` come strati sovrapposti, la sostituzione "Claude→AI" in build, i wrapper `SHEETS.x = …`, il registro `claim.sh` su ramo `coord`, `FA_DEF/cFinal/plPrefs` (codice morto), `VIEWS.train` base morta, rami `-wip`.

---

## 5. Come è stato recuperato il backlog
`docs/LEGACY_MAP.csv` ha una riga per ogni ID del vecchio backlog (336 righe) più 14 requisiti nuovi: `new_id · legacy_id · titolo · esito (K Keep / S Simplify / L Later / R Remove / A assorbita da altro / X obsoleta / P regola di processo) · milestone o versione · nota`. **Tutto parte da "non iniziato"**; il campo `legacy_row_mentions_done` è solo un'euristica sul testo del vecchio backlog e non vale come stato.

## 6. Lacune dell'audit (da dichiarare)

- Non ho eseguito l'app né la suite in questa sessione; non ho riprodotto il bug di salvataggio/terminazione del workout.
- Non ho verificato dal vivo intervals.icu, Open Prices, Web Bluetooth su Brave/Firefox.
- La ricerca nomi è una ricerca web, non una verifica di marchio (vedi `docs/BRAND.md`).
- Le righe L87–L218 del backlog le ho lette in forma abbreviata (titolo e inizio); dettagli completi sono nei file.
