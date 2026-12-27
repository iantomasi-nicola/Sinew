# Guida: dal backup di Engine a Sinew

Per te, passo passo. Il file resta sul tuo dispositivo: non viene mai inviato in rete. Importare due volte non crea doppioni e puoi annullare.

## 1. Esporta da Engine
1. Apri Engine sul dispositivo con i dati più recenti.
2. Impostazioni › Backup: attiva «Include progress photos» se vuoi le foto.
3. Esporta: ottieni `engine-backup-AAAA-MM-GG.json`. Non modificarlo e non incollarlo in chat.

## 2. Importa in Sinew
1. In Sinew: Altro › Importa da Engine (`/import`). La stessa guida è nella schermata, «Come esportare il backup da Engine».
2. Scegli il file. Leggi l'**anteprima**: record per sezione, quarantena (righe non importate, ognuna con il motivo e cosa fare), confronto con Engine, cosa c'è già sul dispositivo. Non è stato scritto nulla.
3. Scegli come trattare i pesi senza origine e l'obiettivo giornaliero (se vuoi importarlo).
4. Conferma. Puoi interrompere e riprendere.
5. Nel risultato trovi il rapporto (solo conteggi) e **Annulla l'importazione** (doppio tocco): toglie ciò che l'importazione ha scritto e rimette com'erano i dati cambiati; dura finché non lasci la pagina.

## 3. Lista di verifica (con i numeri)
Annota prima su Engine, poi confronta in Sinew:
| Cosa | In Engine | In Sinew |
|---|---|---|
| Numero di alimenti visibili (non nel cestino) | N | anteprima «Alimenti» = N − quarantena |
| Numero di ricette | N | «Ricette» (porzioni non intere → quarantena) |
| kcal e macro di un giorno che conosci | X kcal | Piano pasti di quel giorno: uguale, salvo ricette con istantanea diversa o voci in quarantena (il confronto dice quale) |
| Totale kcal di una settimana | X | Piano, vista settimana: stessa regola |
| Peso medio dell'ultima settimana | X kg | Check-in: uguale se tutti i pesi hanno origine nota |
| Km corsi in un mese | X | Allenamenti: uguale, salvo sedute in quarantena |
| Dispensa: alimenti e quantità | N / X g | Dispensa: un carico iniziale nel giorno dell'export |
| Passi | X | **Non importati** (restano in quarantena, «#log») |
| Foto dei progressi | N | rapporto: miniature create = N |

Poi: apri la quarantena e leggi i motivi; reimporta lo stesso file: deve dare 0 nuovi, tutto «già presente».

## 4. Cosa non viene importato
Campi del giorno senza collezione, storico acquisti e prezzi per negozio, scadenze, registrazioni del player, DOMS per zone non mappate, impostazioni di energia (restano in quarantena, nulla si perde); batteria, pisolini, stima del sonno, scontrini (scartati per decisione); chiavi API (le reinserisci sul dispositivo). Dettagli in `docs/ENGINE_MIGRATION.md`.

## 5. Se qualcosa non torna
Annulla l'importazione, non toccare Engine (resta com'è), e segnala il numero che non torna senza allegare il file.
