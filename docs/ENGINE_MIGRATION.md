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
| Piano pasti (`days`) | **V** | `plan_items`; voci rapide (solo kcal) → quarantena; istantanea `snap` diversa dalla ricetta attuale → quarantena | voci = importate + quarantena; energia di ogni giorno (calcolata in due modi) |
| Mangiato (`eaten`) | **V** | `meal_log` collegato alla voce | mangiate = pasti registrati |
| Dispensa (`shop.pantry`) | **V** | un movimento `correction-add` per cibo, giorno dell'export; scadenze (`exp`) non mappate | n. alimenti e quantità totale |
| Movimenti/acquisti (`shop.buys`) | **G** | quarantena riga per riga («storico spesa: V1.1», L215) | – |
| Lista della spesa (`shop.checked`, UI) | **D** | stato di schermata, non dato (saltato) | – |
| Extra della spesa (`shop.extras`) | **I** | `shopping_extras`; stimati senza prezzo → avviso | nessuna |
| Prezzi (`shop.prices`) | **I** | `food_prices` come osservati (SNW-318); prezzi per negozio e storico non importati (avviso) | nessuna |
| Scontrini (`receipts`, `rcMap`) | **D** | scontrino da foto rimosso (G3) | – |
| Check-in: peso e % grasso (`logm.weight/bf`, `body.w`) | **V** | `weigh_ins` (uno al giorno, il registro vince su `body.w`); pesi stimati e senza origine → quarantena (scelta in anteprima) | giorni con peso + somma kg |
| Composizione corporea (misure `body.m`) | **V** | `body_measurements` (10 punti) | mostrate = importate + quarantena; somma cm |
| Benessere (riposo, HRV, sonno misurato, acqua, diario `jr`) | **V** | `daily_wellness`; DOMS per zona e «sensazione» → quarantena | valori mostrati = campi + quarantena; somme acqua e FC |
| Pisolini / batteria / stima del sonno | **D** | rimossi (G3) | – |
| Allenamenti fatti (`logm.workouts`) | **V** | `activities` (una fonte per sessione, id intervals.icu condiviso); registrazioni del player (`wsess`) → quarantena (la seduta è comunque un'attività) | sedute = attività + quarantena + riposi; minuti totali |
| Allenamenti pianificati (`logm.planned`) | **I** | `planned_workouts` (con `externalId`) | nessuna |
| Registro/massimali (`train.calis/pbs/tests/circuitLog`) | **V** | `personal_records` solo se erano record quando registrati; `topSets` e test di corsa non-gara → quarantena | righe = record + non-record + quarantena |
| Rifiuti del player (`wsess[].rec[].no`) | **I** | `record_dismissals` | nessuna |
| Obiettivi (`train.goals`) | **I** | solo peso e % grasso → `goals`; corsa/ripetizioni/1RM/tenute/vita → quarantena | nessuna |
| Integratori (`supp`) e altri campi del giorno | **G** | quarantena per giorno (`#log`), SNW-923 | – |
| Profilo (sesso, nascita, altezza) | **V** | `profile`; profilo predefinito mai digitato → saltato | campi digitati = importati + quarantena |
| Impostazioni (target, preferenze) | **G** | una voce di quarantena (chiavi API tolte, avviso); SNW-924 | – |
| Chiavi API | **D** | mai importate né tenute in quarantena (SNW-242: si reinseriscono sul dispositivo) | – |
| **Foto dei progressi** | **I** (nuova) | miniature sul dispositivo + record `progress_photos`; **formato da confermare** (vedi sotto) | conteggio nel rapporto; test unitari + e2e |
| Note/diario (`jr.n`) | **V** | nota di 140 caratteri nel benessere; più lunga → quarantena | col benessere |

## Foto dei progressi (nuovo, 10/11)
- **Formato Engine: DA CONFERMARE.** Il sorgente di Engine non è in questa repo e non è stato letto. Il lettore (`legacy-photos.ts`) è tollerante: accetta `photos` come oggetto `{chiave: immagine}` (chiave con giorno e vista, es. `2026-10-01_front`), voci-oggetto con immagine in `data|dataUrl|img|image|src|b64` e metadati `d|date|day`, `v|view|pose`, mappe per vista, e la lista `body.photos` (anche solo metadati che rimandano a `photos[id]`). Viste: front/side/back (e `fronte|lato|retro`, `f|s|b`); altro → «other» con avviso. Immagini solo `data:image/...;base64`.
- Foto presenti solo nel bucket cloud di Engine (nel file ci sono solo i metadati): **quarantena** con motivo e azione («esportala da lì e reimporta»); la lettura del vecchio Supabase non c'è (SNW-921).
- Ogni immagine diventa una **miniatura** (WebP/JPEG, ≤ 256 KB, lato ≤ 512 px) con la stessa funzione delle foto degli alimenti; è salvata sul dispositivo e messa in coda per la **cartella privata dell'utente** (`<uid>/progress/<id>.webp`, stesso bucket e RLS degli alimenti, ADR 0009). Il record `progress_photos` (id deterministico da giorno+vista) contiene solo la descrizione: **l'immagine non entra mai in record, backup, quarantena, log o rapporto** (test di proprietà su input ostili).
- Rimport: una foto con record esistente non si rifà (anche se l'utente l'ha cancellata: la sua scelta vale); una fallita (illeggibile, troppo grande) va in quarantena con motivo e si riprova.
- Una schermata «Foto» non c'è: l'importazione si verifica dal rapporto (miniature create / già presenti / cancellate / non riuscite) e dai test e2e; la schermata è SNW-920.

## Resilienza dell'importazione
- Il file si legge in memoria, mai in rete, mai modificato. Scrittura a blocchi con barra di avanzamento e **Interrompi** (si ferma dopo il pezzo in corso; niente quarantena né orfani a metà; **Riprendi** completa senza doppioni).
- Idempotenza per record (impronta e marche di possesso, ADR 0005) — testata su memoria e IndexedDB; ora anche per le foto.
- Rapporto finale: per famiglia (importati, quarantena, tolti per decisione, non dati), foto, esito; anteprima con motivo **e azione suggerita** per ogni gruppo di scarti. Il rapporto condivisibile contiene solo conteggi e codici.
- Limite noto: la pianificazione (`planLegacyImport`) è sincrona nel thread principale (SNW-922).

## Cosa controllare sul proprio backup (senza incollarlo in chat)
1. Anteprima: il numero di «Foto dei progressi» è quello che ti aspetti? Se è 0 e hai foto, il formato è diverso: invia solo la forma del file (nomi delle chiavi di `photos` e di una voce di `body.photos`, senza contenuto).
2. «Confronto con il vecchio Engine»: i controlli rossi devono avere una spiegazione nella quarantena.
3. Quarantena: leggi il motivo e l'azione di ogni gruppo; «foto solo nel cloud» = foto da esportare dal vecchio Engine.
4. Dopo l'import: «Miniature create» = foto attese; «Non riuscite» = 0 (altrimenti guarda Impostazioni › Dati).
5. Ripeti l'importazione: tutto deve risultare «Già presente» e 0 nuovi.
