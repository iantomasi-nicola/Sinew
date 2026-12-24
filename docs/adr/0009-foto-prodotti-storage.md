# ADR 0009 — Foto dei prodotti nel cloud (Supabase Storage)

**Stato:** Accettata (4/11/2026, decisione dell'utente: opzione b di SNW-350/SNW-491). Implementata solo lato server (migrazione + test); il client di caricamento è nel backlog (SNW-540).

## Contesto
`Food.photo` ha due forme: `source: "off"` (URL di Open Food Facts, nessun file nostro) e `source: "own"` (`path`, `bytes` ≤ 262 144, `updatedAt`): la miniatura scattata dall'utente, ridimensionata e compressa sul dispositivo. Il record dell'alimento viaggia con la sync (ADR 0002), ma un file binario non può stare in `records.data` (jsonb): senza un posto nel cloud la miniatura resterebbe su un solo dispositivo e si perderebbe con la cache del browser. L'utente ha deciso di metterla in Supabase Storage (piano gratuito, 1 GB).

## Decisione
**Un bucket privato `food-photos`, una cartella per utente, accesso solo al proprietario.**

### Schema dei percorsi
- Nome dell'oggetto: `<auth.uid()>/<Food.photo.path>`, per esempio `3f2c…-…/<foodId>.webp`.
- `Food.photo.path` resta **relativo** (nessun uid dentro): è lo stesso su ogni dispositivo dell'utente e non è un'informazione di sicurezza. Il client antepone l'uid della sessione. Segmenti `[A-Za-z0-9._-]`, niente `..` (già imposto dal dominio, `isPhotoPath`).
- Un file per alimento: sostituire la foto sovrascrive lo stesso oggetto (`upsert`), togliere la foto lo cancella.
- Il nome non contiene dati personali (id opachi, nessun nome di prodotto).

### Sicurezza
- Bucket **privato** (`public = false`): non esiste alcun URL pubblico. Il client ottiene un **URL firmato a breve scadenza** (`createSignedUrl`, ordine di minuti), lo usa una volta per scaricare la miniatura e la tiene nella cache locale; l'URL non si salva né si condivide.
- **RLS su `storage.objects`**, solo ruolo `authenticated`, quattro politiche (select, insert, update, delete) con la stessa condizione: `bucket_id = 'food-photos'` **e** `(storage.foldername(name))[1] = auth.uid()::text`. Il primo segmento deve essere l'uid esatto: una cartella altrui, un file alla radice, un oggetto chiamato come l'uid senza cartella, l'uid come secondo segmento o in maiuscolo sono tutti rifiutati. `anon` non ha alcuna politica: non legge, non elenca, non scrive.
- Il **listing** è una SELECT su `storage.objects`: la politica di select lo filtra, quindi nella cartella di un altro l'elenco è vuoto.
- L'update ha anche `WITH CHECK`: non si può spostare un proprio oggetto nella cartella di un altro né in un altro bucket.
- `service_role` ignora RLS (come ovunque su Supabase): la chiave non entra mai nel client (regola di CLAUDE.md).

### Cosa garantisce chi
| Garanzia | Chi la impone | Dove si verifica |
|---|---|---|
| Solo il proprietario legge/elenca/scrive/cancella nella propria cartella; `anon` niente; solo il bucket `food-photos` | **RLS** (`storage.objects`) | `supabase/tests/50_storage.sql` (due utenti, anon, nessun uid) |
| Bucket privato, limite 262 144 byte, MIME `image/webp` e `image/jpeg` | **configurazione del bucket**, applicata dal **servizio Storage** all'upload (non da RLS: una riga inserita a mano in `storage.objects` non passa dal controllo) | il test controlla che la riga del bucket abbia questi valori; il rifiuto vero (413/415) si prova solo con il servizio reale, in collaudo su dev |
| Contenuto davvero WebP/JPEG, dimensione dopo la compressione, `bytes` coerente con `Food.photo` | **client** (compressione) e **dominio/Zod** (`bytes` ≤ 256 KB); il servizio guarda il MIME dichiarato, non i byte | test del client (SNW-540) |

### Pulizia
- **Alimento eliminato** (tombstone in sync) o foto tolta/sostituita con una di Open Food Facts: il client cancella l'oggetto (`remove`), in coda offline come ogni altra scrittura, idempotente; vale per qualunque dispositivo applichi il tombstone.
- **Orfani** (upload riuscito ma record mai sincronizzato, cancellazioni perse, app disinstallata): un job periodico che confronta gli oggetti con `records` è **rimandato a backlog** (SNW-541). Costo dell'attesa trascurabile: pochi KB per orfano.

## Limiti e quote
- Piano gratuito: **1 GB** di Storage (dato fornito dall'utente il 4/11; non riverificato dalla fonte in questa sessione, come i piani dell'ADR 0002).
- Una miniatura WebP ~25 KB → circa **40 000** foto in 1 GB; nel caso peggiore (256 KB ciascuna) circa 4 000, comunque molto più di un archivio personale di alimenti.
- Ogni utente ha la propria cartella ma non c'è quota per utente: è un'app a utente singolo (più dispositivi). Se diventasse multiutente servirà un controllo (backlog).

## Cosa NON si fa
- Le foto usate per la **lettura AI** (etichette, piatti) **non** si salvano: restano in memoria per la richiesta, come da SNW-347. Nel bucket entrano solo le miniature scelte dall'utente come foto dell'alimento.
- Le foto di **Open Food Facts** non si copiano nel nostro bucket: restano URL esterni con attribuzione (SNW-497).
- Nessun URL pubblico, nessun CDN, nessuna condivisione tra utenti.
- Nessuna migrazione applicata da questa sessione: la migrazione `20261104120000_food_photos_storage.sql` la applica il workflow `migrate-dev.yml` **solo su DEV** al push; **produzione solo con la conferma esplicita dell'utente**.

## Alternative valutate
| Alternativa | Perché no |
|---|---|
| Solo IndexedDB (locale) | Decisione dell'utente: la foto deve seguirlo su Pixel e iPad e sopravvivere alla cache; una sua ricomparsa richiederebbe un nuovo scatto |
| Base64 dentro `records.data` | Gonfia ogni pull e ogni backup, nessun limite per riga, la sync scaricherebbe le foto anche quando non servono |
| Bucket pubblico con nomi imprevedibili | Chiunque abbia l'URL vede la foto per sempre; le URL firmate a scadenza costano poco |
| Cartella condivisa con politica sul solo `owner` | `owner` è impostato dal servizio e le tabelle di Storage sono meno stabili della convenzione `foldername`/`auth.uid()` della documentazione Supabase; la cartella per utente rende la regola leggibile dal nome |

## Conseguenze
- Nuova migrazione idempotente (bucket in upsert, politiche ricreate) e uno schema `storage` minimo nello stub di test (`supabase/tests/support/supabase_stub.sql`, **solo test**): da confrontare con il progetto dev al primo giro del workflow, come per lo stub di `auth`.
- RLS è già attiva su `storage.objects` nei progetti Supabase: la migrazione non la modifica (il ruolo di migrazione non ne è il proprietario).
- Backlog: client di caricamento e cache (SNW-540), pulizia orfani (SNW-541), URL firmati e rinnovo (SNW-542).

## Aggiornamento 24/12/2026 (SNW-2113): sincronizzazione tra dispositivi
Sostituisce, dove diverso, quanto scritto sopra su nomi, sostituzione e quota.
- **Nome dal contenuto:** `foods/<sha-256>.webp` e `progress/<sha-256>.webp`. Lo stesso nome non può indicare due immagini: due dispositivi che cambiano la stessa foto offline non si sovrascrivono (i record decidono quale si vede) e la stessa immagine si salva una volta. I nomi precedenti restano validi; per quelli parte solo la versione che il record mostra.
- **Confronto col cloud** dopo ogni sincronizzazione dei record: ciò che manca nel cloud si rimette in coda, ciò che manca qui si scarica in anticipo (non in risparmio dati, non con meno di 100 MB liberi sul dispositivo, non dopo «libera spazio»). «Libera spazio» toglie solo le copie che il cloud, interrogato in quel momento, dichiara di avere. Vale su qualunque schermata, con l'app aperta.
- **Cosa parte:** solo a dispositivo collegato, solo foto mostrate da un record, senza metadati.
- **Eliminazione:** il cloud dopo un'ora e solo se nessun record mostra più la foto; la copia sugli altri dispositivi dopo 30 giorni (un punto di ripristino può farla tornare). Se una foto ancora mostrata sparisce dal cloud, la rimanda un dispositivo che la conserva.
- **Spazio:** quota di 500 MB per account e 950 MB per progetto (RLS). La dimensione non è nota quando la regola viene valutata: lo sforamento massimo è un oggetto per caricamento contemporaneo. A spazio finito la foto resta in coda sul dispositivo.
- **Account:** cancellare con SQL le righe di Storage lascerebbe i file (documentazione Supabase, «Delete objects»), quindi non c'è una cascata finta: un trigger rifiuta di cancellare l'account finché ha foto.
- **Pasti ed etichette:** le foto lette dall'AI continuano a non essere conservate (SNW-347), quindi non c'è nulla da sincronizzare; si sincronizzano le foto degli alimenti e dei progressi.
