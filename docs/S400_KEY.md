# Come ottenere la bind key della Xiaomi Body Composition Scale S400 (SNW-901)

Ricerca del 24/12/2026. **Stato di verifica per fonte**: P = pagina primaria letta (tramite lettore web che ne riassume il testo, non dal browser), S = secondaria/community, N = non verificato. Nessuna procedura è stata eseguita con un account o una bilancia veri: tutto ciò che segue è **letto**, non provato.

## 1. Risposta breve
- Gli annunci Bluetooth della S400 sono **cifrati**: senza la chiave (32 caratteri esadecimali, «bind key» / «BLE key») non si leggono. Non esiste una modalità in chiaro. [ESPHome P; Gadgetbridge S]
- La chiave la genera il **cloud Xiaomi** quando la bilancia viene associata all'app Xiaomi Home. L'unico percorso documentato per leggerla è **accedere al cloud Xiaomi con l'account dell'utente**: o tramite Home Assistant (che la importa da solo) o con lo strumento open source *Xiaomi-cloud-tokens-extractor*. [HA P; ESPHome P]
- Non è stato trovato nessun metodo documentato e verificato che non passi dal cloud Xiaomi (vedi §5).
- Sinew **non** chiede mai le credenziali Xiaomi: l'utente ottiene la chiave fuori da Sinew e la incolla nel campo (resta solo sul dispositivo).

## 2. Passaggi (come li descrivono le fonti)
1. Associare la bilancia con l'app **Xiaomi Home / Mi Home**: «+» in alto a destra → aggiungi dispositivo → «Xiaomi Body Composition Scale S400», restando vicini; salire con un piede per svegliarla. [Xiaomi FAQ KA-235621 P] La FAQ cita solo Xiaomi Home/Mi Home; il fatto che Mi Fitness **non** sia supportato viene dallo snippet di un risultato di ricerca (S), non dalla pagina letta.
2. Fare una pesata nell'app (Gadgetbridge PR #6036 la indica come passo prima dell'estrazione [S]).
3. Ottenere la chiave:
   - **Home Assistant** (integrazione Xiaomi BLE): per i dispositivi MiBeacon v4/v5 «importa la bind key dal tuo account» dopo l'accesso al cloud Xiaomi [HA P]; l'integrazione supporta la S400 da Core 2025.5 [HA release notes P]. Un utente della community riporta che ha funzionato scegliendo «ottieni dal tuo account Xiaomi» nella notifica di riparazione [forum S]. Richiede di avere Home Assistant: non ha senso installarlo solo per questo.
   - **Xiaomi-cloud-tokens-extractor** (MIT, GitHub `PiotrMachowski`), eseguito **sul proprio PC**: accesso con e-mail/ID e password **oppure con codice QR**; si sceglie la regione del server (`cn`, `de`, …) o si lasciano controllare tutte. Nell'elenco la S400 compare con i modelli interni `yunmai.scales.ms103`, `ms104`, `ms107` o `xiaomi.scales.ms110` (non col nome commerciale); si copia il campo «BLE KEY» di 32 caratteri. [README extractor P; ESPHome P]
4. Il MAC della bilancia serve solo se l'annuncio non lo contiene (§4): si può leggere con un'app di scansione BLE (es. nRF Connect) vicino alla bilancia [N: pratica comune, non verificata qui], o dall'elenco dell'estrattore [N: l'output non è descritto nel README letto].

## 3. Rischi e cosa non fare
- **Le credenziali Xiaomi sono la parte pericolosa**, non la chiave. L'extractor le riceve in chiaro sul PC. Il README letto **non dichiara dove vengano inviate né se vengano salvate** e non contiene avvertenze di sicurezza (P): quindi è fiducia nel codice, che è pubblico e leggibile, non una garanzia. Prima di usarlo: scaricarlo solo dal repository ufficiale, leggere o far leggere il sorgente, **preferire il login con QR** (nessuna password digitata) e, se si è digitata la password, cambiarla dopo.
- Non usare mai «estrattori online», siti o app di terzi che chiedono account Xiaomi/password: tutto ciò che è stato trovato gira in locale; un servizio web remoto non ha alcuna fonte che lo giustifichi.
- Il cloud Xiaomi limita le richieste di verifica in 2 passaggi (3 o 5 al giorno secondo la regione [README P]); i fallimenti ripetuti possono bloccare il login per un giorno. Thread 2025 riportano login falliti dell'extractor [S]. Provare la regione giusta (quella dell'account) invece di tentare in raffica.
- **Non incollare** la chiave (né la password) in chat con AI, issue GitHub, forum, screenshot, né in file di Sinew sincronizzati: in Sinew va solo nel campo «Chiave», che la tiene sul dispositivo (non nel backup, nell'esportazione o nella sincronizzazione). Chi ha la chiave **e** è nel raggio Bluetooth può leggere i pesi della bilancia (non muoverla né controllarla: Sinew ascolta soltanto).
- Se la chiave si espone, si rimuove la bilancia dall'app Xiaomi e la si riassocia: il comportamento dopo la riassociazione (chiave nuova) è plausibile ma **non verificato**.

## 4. Coerenza del decoder `packages/domain/src/s400.ts`
Confrontato con `xiaomi-ble` (`parser.py`, MIT, letto dal sorgente su GitHub): 
| Aspetto | xiaomi-ble | s400.ts | Esito |
|---|---|---|---|
| Nonce AES-CCM | MAC invertito (6) + `data[2:5]` + `data[-7:-4]` = 12 byte | stesso | coerente |
| Dati associati / MIC | `0x11` / ultimi 4 byte, testo cifrato `data[i:-7]` | stesso | coerente |
| MAC | dal frame se il bit «MAC» è acceso, altrimenti l'indirizzo dell'annuncio | dal frame, altrimenti `secrets.mac` (errore `needs-mac`) | coerente (il browser non espone l'indirizzo: perciò il campo MAC) |
| Oggetto `0x6E16` | profilo (1 B) + uint32: massa 11 bit ÷10, battito 7 bit, impedenza `>>18` ÷10; massa `0x7FF` = nessun peso; frame finale senza massa/battito = 250 kHz | stesso (il battito è letto solo per distinguere i frame e non esposto) | coerente |
Quindi: la S400 **non** trasmette in chiaro nelle fonti lette; il nostro decoder segue lo schema pubblicato. Resta **non verificato su una bilancia vera** (SNW-900). Diversità: xiaomi-ble espone il battito (+50); Sinew no, per scelta.

## 5. Alternative valutate
| Alternativa | Esito |
|---|---|
| Lettura senza chiave | Non possibile: annunci cifrati [ESPHome P, Gadgetbridge S]. |
| Leggere la chiave dal database dell'app Xiaomi Home (Android con root) | La documentazione trovata (python-miio, «legacy token extraction») riguarda i **token miio**, non le BLE key; per le BLE key **N**. Richiede root o backup dell'app e le versioni recenti dell'app possono non esporre i dati. **Sconsigliato**: rischio alto (sblocco bootloader cancella i dati, root compromette la sicurezza del telefono), beneficio non dimostrato. |
| Accoppiamento (bonding) BLE con la bilancia | Non risolve: la S400 non espone le misure via GATT come le vecchie bilance (Gadgetbridge PR #6036 S); i valori vengono dagli annunci cifrati. |
| Generare una chiave propria (come con i flasher Telink per i sensori) | Documentato da HA per altri sensori, **non** per la S400; N. |
| Account Xiaomi secondario dedicato | Idea di buon senso per limitare il danno di un furto di credenziali; **non** trovata in nessuna fonte né verificata (la condivisione del dispositivo tra account non è stata provata). Da valutare dall'utente. |

## 6. Fonti
- Home Assistant, integrazione Xiaomi BLE — https://www.home-assistant.io/integrations/xiaomi_ble/ (P; non cita la S400)
- Home Assistant 2025.5 release notes — https://www.home-assistant.io/blog/2025/05/07/release-20255/ (P: supporto S400)
- ESPHome `xiaomi_body_scale` — https://esphome.io/components/sensor/xiaomi_body_scale/ (P: bindkey obbligatorio, procedura, modelli interni)
- Xiaomi-cloud-tokens-extractor — https://github.com/PiotrMachowski/Xiaomi-cloud-tokens-extractor (P: README)
- Xiaomi FAQ associazione S400 — https://www.mi.com/global/support/faq/details/KA-235621/ (P)
- `xiaomi-ble` parser — https://github.com/Bluetooth-Devices/xiaomi-ble (P: sorgente, `obj6e16`, `_decrypt_mibeacon_v4_v5`)
- Gadgetbridge PR #6036 — https://codeberg.org/Freeyourgadget/Gadgetbridge/pulls/6036 (S: pull request, non documentazione)
- Forum HA, thread S400 — https://community.home-assistant.io/t/how-to-add-xiaomi-mijia-scale-s400-model-mjtzc01ym-into-home-assisstant/662778 (S)
- HA core issue #142364 (S400 non supportato prima del 2025.5) — https://github.com/home-assistant/core/issues/142364 (S)
- python-miio, estrazione token legacy — https://python-miio.readthedocs.io/en/latest/legacy_token_extraction.html (S: solo risultato di ricerca, pagina non letta)

## 7. Non verificato
Nessuna prova con account/bilancia reali; output reale dell'extractor per la S400 (formato, presenza del MAC); se la password/QR vengano inviate solo a Xiaomi (il README non lo dice: sorgente non letto); comportamento dopo la riassociazione; scomparsa o cambio dei server regionali.
