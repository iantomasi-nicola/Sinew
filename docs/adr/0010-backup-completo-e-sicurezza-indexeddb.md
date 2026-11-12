# ADR 0010 — Backup completo con foto e protezione dei dati in IndexedDB

**Stato:** Accettata (12/11/2026). Aggiorna l'ADR 0009 (che lasciava le foto fuori dai backup) e chiude SNW-991 e SNW-993.

## Contesto
1. L'archivio sta in IndexedDB (`sinew`, versione 1). Se un build più vecchio incontra un database più nuovo (rollback) il browser rifiuta l'apertura (`VersionError`); prima l'app ripiegava in memoria dichiarando «dati non salvati» mentre i dati veri restavano su disco, invisibili. Un'altra scheda che aggiorna lo schema, o che lo tiene bloccato, non era gestita.
2. L'ADR 0009 tiene le miniature (≤ 256 KB) fuori da `records`, backup e sync. Dopo un ripristino su un dispositivo nuovo la scheda c'è, la miniatura può mancare se non è nel cloud.

## Decisione

### Protezione del database (SNW-991)
- `openIndexedDbStore` ha uno schema versionato (`StoreSchema`: versione + passi ordinati, `CURRENT_SCHEMA`); un passo che fallisce annulla l'upgrade (il database resta alla versione precedente, intatto). Ogni cambio di layout è una nuova versione con un test su un database v1 «congelato».
- **Database più nuovo del codice**: l'apertura fallisce con `StoreOpenError("newer-than-code")`; **non** si cade in memoria. La schermata dice che i dati sono al sicuro, che questa versione non li modifica né li mostra e chiede di aggiornare e ricaricare (it+en). Scelta: nessuna sola lettura, perché lo schema futuro è sconosciuto e mostrarne una lettura parziale sarebbe peggio che non mostrarlo. Resta il fallback in memoria solo quando IndexedDB non esiste o il browser lo rifiuta (navigazione privata).
- **`blocking`** (un'altra scheda chiede una versione più nuova): la connessione si chiude subito e la scheda si ricarica; **`blocked`** (una scheda vecchia non lascia andare): dopo 4 s l'apertura fallisce con `StoreOpenError("blocked")` («chiudi le altre schede»), l'upgrade tardivo viene annullato e la connessione tardiva chiusa.

### Backup completo (SNW-993)
- File **separato e opt-in** `sinew-full-backup` v1 (JSON): `archive` (il backup ordinario, verbatim, con il suo checksum), `images[]` (`path`, `mime`, `bytes`, `updatedAt`, `sha256`, `data` base64) e `manifest` (SHA-256 delle voci immagine **senza** `data` + checksum dell'archivio). Il backup ordinario, i record e la sync restano invariati e senza immagini: coerente con l'ADR 0009. Nessuna libreria nuova: il bundle iniziale non cresce (105,2 KB).
- Solo le miniature già ridotte a ≤ 256 KB, quelle che i record puntano (foto proprie degli alimenti e foto dei progressi) e che il dispositivo possiede; le altre sono contate («non sono su questo dispositivo»). Le foto usate per la lettura AI non esistono come file e non entrano.
- Verifica: Zod sulla busta e su ogni voce; percorso con `isPhotoPath`, niente duplicati, base64 stretto, dimensione dichiarata = reale ≤ 256 KB, tipo letto dai byte (WebP/JPEG) e uguale al dichiarato, hash per immagine. Un file inaffidabile nell'insieme (JSON, formato, versione, manifest, archivio) è rifiutato; una singola immagine danneggiata è scartata da sola.
- Ripristino: **anteprima** (record, foto, scartate) senza scrivere nulla; poi «Unisci» o «Sostituisci» (punto di ripristino come per il backup ordinario). Una foto del file **non sostituisce mai** una più recente già sul dispositivo; le foto scritte passano dal servizio foto, quindi si accodano al cloud come una foto nuova.
- **Mai immagini in log, record o quarantena**: un file rifiutato entra in quarantena solo con tipo e numero di caratteri; un'immagine scartata solo con percorso (o posizione, se il percorso è ostile) e codice.

## Limiti
- Base64 gonfia del ~33 % rispetto ai byte (200 foto × ~30 KB ≈ 8 MB); un archivio compresso (ZIP) è rimandato (SNW-1021) per non aggiungere dipendenze.
- Le foto presenti solo nel cloud (non nella cache del dispositivo) non entrano nel file (SNW-1022).
- Il database `sinew-photos` usa ancora l'API grezza senza gestione di `versionchange` (SNW-1023).

## Alternative scartate
Immagini in `records.data` (vietato dall'ADR 0009); foto nel backup ordinario (lo gonfia per chi non le vuole); sola lettura sul database futuro (schema ignoto).
