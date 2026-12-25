# RELEASE_NOTES

Ultima pubblicazione: **2.0 su staging, in attesa di collaudo** (25/12/2026). **Regola:** dopo ogni pubblicazione si invia all'utente, **in chat**, un Release Report completo; questo file ne tiene la cronologia. **Staging: pubblicazione autonoma dopo CI e test verdi; produzione solo con conferma dell'utente.** Una release per milestone.

## Modello di Release Report
1. **Versione, URL, commit SHA, branch, stato del deploy.**
2. **Novità:** funzioni aggiunte, migliorate, semplificate, corrette o rimosse rispetto alla release precedente.
3. **Dove trovarle:** percorso preciso nell'interfaccia.
4. **Come provarle:** checklist numerata con azioni concrete e risultati attesi.
5. **Dispositivi:** telefono, tablet, desktop, PWA installata, offline (quando rilevanti).
6. **Numeri che cambiano** (formule scientifiche): prima/dopo sui dati dell'utente.
7. **Test automatici:** risultati reali, controlli visuali, problemi noti.
8. **Rollback:** commit/versione stabile precedente e procedura sicura.
9. **Roadmap:** completato, da fare, prossima milestone.

Dopo il deploy la release è «pubblicata / in attesa di collaudo», non «approvata». Un bug segnalato dall'utente si registra, si riproduce, si corregge con un test di regressione e compare nel Release Report successivo.

## Cronologia
| Data | Versione | SHA | Ambiente | Note |
|---|---|---|---|---|
| 25/12/2026 | 2.0 (`0.6.0-beta.1` nel pacchetto) | vedi sezione | staging | Assistente (V2.0), Salute misurata, Cronologia, Circonferenze, test di corsa, carico sRPE, riepilogo stampabile, rilettura carboidrati USDA/OFF, prima visita 213 KB, accessibilità a 320 px |
| 18/11/2026 | 1.0.0-beta.N (N da confermare) | da riportare dal deploy | staging | Integratori, Workout Live rifatto, calendario con azioni, foto e Nutri-Score, energia fattoriale e MET, bilancia S400 con riferimenti, piano pasti con azioni veloci, import Engine con quarantena (sezione «Staging del 18/11/2026») |

## Staging del 25/12/2026 — 2.0

Stato: **su staging, in attesa di collaudo**. Non è approvata: l'approvazione la dà l'utente dopo la checklist (`docs/ACCEPTANCE.md`, tabella di stato, blocco I per Safari/iPad). Produzione solo con conferma esplicita dell'utente.

1. **Versione, URL, SHA, branch, deploy.** 2.0 (nel pacchetto `0.6.0-beta.1`). URL: https://staging.sinew-bsh.pages.dev. Branch `claude/sinew-engine2-setup-0xhk4t`; SHA verificato sulla build di staging: `f182fd8` (CI verde per intero, deploy riuscito), più una correzione successiva dei segmentati dell'Assistente e del Piano (vedi sotto) pubblicata subito dopo. Lo staging serve lo stesso file `index-1mYkgnaO.js` della build locale verificata.
2. **Novità (dal 18/11).**
   - **Assistente** (Altro › Assistente): domande sui tuoi dati con la tua chiave AI; l'IA scrive solo segnaposto e i numeri li inserisce l'app; sola lettura, consenso a ogni richiesta, cronologia solo sul dispositivo. Provato con un client finto: serve la tua chiave Gemini.
   - **Salute misurata** (Progressi › Salute): pressione, glicemia ed esami, senza interpretazione.
   - **Circonferenze, test di corsa, carico della settimana (sRPE)**: misure `/progress/measures`, test `/progress/runtests` (con modifica e annulla), sforzo 1–10 a fine allenamento guidato e da Oggi, promemoria opzionale dopo 30 minuti (spento di default).
   - **Andamenti e riepilogo**: periodi fino a 364 giorni con selettore a giorni e salti per mese/anno; oltre 182 giorni il confronto è con le stesse date di un anno prima; riepilogo stampabile A4/Letter.
   - **Carboidrati senza fibra**: Open Food Facts (carboidrati totali USA) e rilettura a un tocco, con anteprima prima/dopo, delle schede USDA e OFF già salvate (`/foods/usda`).
   - **Server e account**: quote e limiti, cancellazione dell'account, pulizia programmata (da provare su Supabase dev: vedi sotto).
   - **Prestazioni e accessibilità**: prima visita da 258 KB a 213 KB; a 320 px con testo al 200% barra alta su una riga e barra bassa scorrevole; un solo «Riprova», un solo menu a tendina; Firefox e WebKit in matrice.
3. **Dove trovarle.** Altro (Assistente, Aggiornamenti), Corpo › Progressi (Salute, Circonferenze, Test di corsa, Andamenti), Allenati › Registro (carico della settimana), Cibo › Alimenti (riga «Controlla i carboidrati»), Oggi (sforzo della seduta di oggi).
4. **Come provarle.** (a) Apri Oggi, registra una seduta e dai uno sforzo: compare nel Registro come «Carico della settimana». (b) Progressi › Andamenti › Date: scegli un periodo di 200 giorni e salta con «Anno prima»: il confronto è con un anno prima. (c) Alimenti: apri la riga «Controlla i carboidrati» e verifica il prima/dopo senza confermare. (d) Altro › Assistente: senza chiave deve spiegare cosa manca. (e) Telefono a 320 px con testo grande: barra alta una riga, nessuno scorrimento laterale.
5. **Dispositivi.** Pixel 9a (Chrome), iPad Air 4 (Safari, PWA), PC Fedora (Chrome/Firefox/Brave). Da fare da te: lista I1–I12 di `docs/ACCEPTANCE.md` su iPad.
6. **Numeri che cambiano.** Le kcal mai. Carboidrati per 100 g: lenticchie USDA 63,4 → 52,7 g e ceci 62,95 → 50,75 g solo se confermi la rilettura; alimenti OFF con etichetta USA salvati prima del 25/12 (es. 73 → 63 g) solo se confermi. Cambiano di conseguenza i totali dei giorni, piani e ricette che li usano. Periodi scelti a mano da 183 a 364 giorni: la riga «Prima» punta alle stesse date di un anno prima. Proteine: nessun numero cambia (2,3–3,1 g/kg è per kg di massa magra, dubbio dichiarato per gli atleti ibridi).
7. **Test automatici.** CI verde su `f182fd8` (unit, tipi, lint, build, SQL, simulatore, Lighthouse, e2e 4 shard, deploy). In locale sull'albero finale: unit web 1705, dati 1141, dominio 1559, sincronizzazione 99, libreria grafica 306; e2e design-audit, 200%, coerenza, layout larghi, Assistente e Piano: 127 su 127. Screenshot di staging guardati (Oggi, Altro, Salute, Registro a 390 e 1440). Difetti dichiarati: SNW-6800 (rientro del titolo vuoto nella scheda Peso di Oggi a 1440); Chip selezionato senza segno non cromatico (SNW-6400); selettore a mano di Andamenti alto su telefono; stampa su Safari/iPad non provata (SNW-6502).
8. **Rollback.** Stabile precedente: il deploy di staging del 18/11 (usare la cronologia dei deploy di Cloudflare Pages per ripristinare la build precedente; la produzione non è stata toccata). Produzione non toccata.
9. **Roadmap.** Consegnato circa 95% (V0–V1 Stable) e 80% per la 2.0; verificato dal vivo circa 78% e 35%. Mancano le prove che solo tu puoi fare: Supabase dev (riattivare il progetto in pausa, quote/cancellazione/pg_cron), chiave Gemini e consenso, S400 e fotocamera su Pixel, iPad, 7 giorni di uso, decisioni (allenatore, smartwatch, voce «gara»), conferma per la produzione.

## Staging del 18/11/2026

Stato: **su staging, in attesa di collaudo**. Non è approvata: l'approvazione la dà l'utente dopo la checklist (`docs/ACCEPTANCE.md`, punti 39–72 e la tabella di stato).

1. **Versione, URL, SHA, branch, deploy.** Versione `1.0.0-beta.N` (N da confermare). URL: https://staging.sinew-bsh.pages.dev. SHA e stato del deploy: da riportare dal deploy di staging (non verificati da questa modifica di documentazione). Branch sorgente: `claude/sinew-engine2-setup-0xhk4t`.
2. **Novità.**
   - **Integratori**: schermata, sheet, righe tranquille in Oggi e nel Check-in; scorte, aderenza e storico (il grafico solo con dati). Importati anche dal vecchio Engine.
   - **Workout Live rifatto**: una cosa per volta, vassoio comandi con il gesto principale grande; in corsa e nel riepilogo.
   - **Calendario con azioni**: foglio del giorno con sposta, copia e check-in; esportazione `.ics`.
   - **Foto, scansione, Nutri-Score**: foto del prodotto da Open Food Facts con attribuzione; lettera Nutri-Score solo se fornita dalla fonte, con avviso se i valori cambiano dopo; «Genera da USDA» nel foglio Compila con AI.
   - **Energia**: scheda fattoriale (TDEE) con tabella MET del Compendium 2024 e codice scelto per sessione.
   - **Bilancia S400 e composizione corporea**: pesata con misura grezza salvata insieme (con «Annulla»); stima con intervallo, «come funziona» e riferimenti esterni multipli (DXA, plicometria, Xiaomi). Il battito cardiaco è stato rimosso.
   - **Piano pasti, azioni veloci**: togli con swipe o Canc; svuota pasto e giorno con un solo «Annulla»; tasti ↑ ↓ A C V S (solo tastiera fisica); scambio di pasti e giorni col trascinamento (con Maiusc per scambiare un giorno) o dal foglio «Scambia pasti».
   - **Importazione Engine**: scelta della tolleranza sopra il target (predefinito +5%); integratori e foto dei progressi importati; righe rifiutate in quarantena con il motivo.
3. **Dove trovarle.**
   - Integratori: Corpo › Integratori; compaiono anche in Oggi e Check-in.
   - Workout Live: Allenati › Live.
   - Calendario: Calendario, tocca il giorno.
   - Alimenti: Alimenti › Scansiona o apri un alimento.
   - Energia: Energia, scheda fattoriale.
   - Bilancia: Impostazioni › Bilancia; card «Composizione corporea».
   - Piano pasti: Piano, vista giorno e settimana; scorciatoie in Impostazioni › Scorciatoie.
   - Import: Impostazioni › Dati; quarantena in Impostazioni › Importa › Quarantena.
4. **Come provarle.** Seguire i punti 39–72 di `docs/ACCEPTANCE.md`. Dispositivi: P = Pixel 9a, I = iPad Air 4, C = PC Fedora. Gesti di swipe e tasti rapidi: P e I per lo swipe, C per tasti e trascinamento. Bilancia S400: solo P (Chrome). Foto AI e USDA: servono le chiavi dell'utente, non ancora provate con risposte reali.
5. **Dispositivi.** Telefono (390), tablet (820), desktop (1440) come da checklist; PWA installata su P e I.
6. **Numeri che cambiano (formule).** Energia: TDEE fattoriale con tabella MET; la scheda mostra la provenienza di ogni numero. Composizione corporea: stima a intervallo con equazioni (Deurenberg, Matias) e calibrazione/allineamento con riferimenti (SCI-BC-05); non alimenta RMR, TDEE o target. Prima/dopo sui dati dell'utente: da completare dal collaudo.
7. **Test automatici.** Test di dominio, dati e web, e e2e a 390/820/1440 per ogni funzione (vedi `docs/AGENT_HANDOFF.md`). Problemi noti: risposte reali di Gemini e USDA non provate; collaudo con la bilancia S400 reale da fare (SNW-1243).
8. **Rollback.** Tornare alla versione di staging precedente dal deploy Cloudflare; procedura da confermare con il coordinatore (il SHA precedente non è riportato qui).
9. **Roadmap.** Completato: le funzioni sopra, su staging. Da fare: collaudo dell'utente (`docs/ACCEPTANCE.md`), swipe nella settimana e gestures del piano (SNW-1453..1463), redesign del resto, prova su dispositivi reali. Prossima milestone: collaudo di 7 giorni e beta in produzione solo con conferma.
