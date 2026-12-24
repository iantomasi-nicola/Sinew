# RELEASE_NOTES

Nessuna release pubblicata. **Regola:** dopo ogni pubblicazione si invia all'utente, **in chat**, un Release Report completo; questo file ne tiene la cronologia. **Staging: pubblicazione autonoma dopo CI e test verdi; produzione solo con conferma dell'utente.** Una release per milestone.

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
| 18/11/2026 | 1.0.0-beta.N (N da confermare) | da riportare dal deploy | staging | Integratori, Workout Live rifatto, calendario con azioni, foto e Nutri-Score, energia fattoriale e MET, bilancia S400 con riferimenti, piano pasti con azioni veloci, import Engine con quarantena (sezione «Staging del 18/11/2026») |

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
