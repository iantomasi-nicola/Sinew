# ACCEPTANCE — collaudo delle funzioni della beta (decisione dell'utente, 27/10/2026)

Regola: **una funzione è «approvata» solo quando l'utente la prova su dispositivo (checklist del Release Report) e dà il suo «va bene».** L'AI non segna mai «approvata» da sola. Stati: `non pronta` · `su staging, da collaudare` · `collaudata: da correggere` · `approvata`. Dispositivi: Pixel 9a, iPad Air 4 (PWA), PC Fedora. La beta in produzione richiede che tutte le righe delle fette B1–B4 siano `approvata` (o escluse con una decisione scritta dell'utente).

| Fetta | Funzione | Stato | Note / esito del collaudo |
|---|---|---|---|
| B1 | Installazione PWA, offline, aggiornamento | su staging, da collaudare | shell, palette, impostazioni, ricerca |
| B1 | Account, primo accesso sicuro, sync tra dispositivi | su staging, da collaudare | mai provato contro il Supabase dev reale: serve un utente creato nel progetto dev |
| B1 | Backup, ripristino, importazione | su staging, da collaudare | Impostazioni › Dati |
| B2 | Alimenti (creazione, AI sui campi vuoti, barcode) | su staging, da collaudare | lista/modulo/OFF/scansione/foto: foto AI da provare con la chiave Gemini dell'utente (Pixel 9a); automatizzato: catena e2e (import da Open Food Facts con un nutriente mancante e con confezione) |
| B2 | Ricette | su staging, da collaudare | automatizzato: catena e2e (totali per porzione calcolati a mano) |
| B2 | Dispensa e movimenti di magazzino | su staging, da collaudare | automatizzato: catena e2e («ho contato», acquisto, annulla e rifai); il mangiato scala la dispensa (SNW-460, corretto) |
| B2 | Lista della spesa e costi | su staging, da collaudare | automatizzato: catena e2e (piano meno dispensa, confezioni, costo, acquisto, annulla) |
| B2 | Piano pasti (giorno e settimana) | non pronta | automatizzato: catena e2e (tre giorni, quantità, kcal e macro, «mangiato» anche offline) |
| B3 | Check-in e conteggio kcal | su staging, da collaudare | peso e storico; le kcal arrivano col Piano; automatizzato: catena e2e (pesate offline, un peso di intervals.icu non sovrascrive uno digitato) |
| B3 | Energia / TDEE con «come è calcolato» | non pronta | |
| B3 | Bilancia S400 (BLE) e composizione corporea | non pronta | solo Pixel |
| B3 | Report sull'andamento della dieta, progressi del fisico | non pronta | automatizzato: catena e2e (trend del peso e riepilogo del consumato, offline e ricarica) |
| B4 | Record e massimali, zone di corsa, goal | non pronta | |
| B4 | Planner allenamenti (sposta/cambia) e script intervals | non pronta | |
| B4 | Workout Live (EMOM, AMRAP, circuiti, intervalli) | non pronta | |
| B4 | Abitudini, costi alimenti, report allenamento | non pronta | |
| B5 | Migrazione dal vecchio Engine (foto incluse) | non pronta | |
