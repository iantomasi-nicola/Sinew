import type { Catalog } from "./catalog";
import { DATA_CORE_EN, DATA_CORE_IT } from "./data-messages-core";

/*
  Texts of the data layer's screens and of the «data safe» indicator in the shell. They load with those screens, not
  with the app, so the initial bundle stays inside its budget (apps/web/scripts/budget.mjs).
*/

const it = {
  ...DATA_CORE_IT,








  "link.title": "Primo collegamento",
  "link.reading": "Sto contando i dati qui e nel cloud…",
  "link.readFailedTitle": "Non riesco a leggere il cloud",
  "link.retry": "Riprova",
  "link.already": "Questo dispositivo è già collegato.",
  "link.back": "Torna ad Account",
  "link.found": "Dati trovati",
  "link.here": "Su questo dispositivo",
  "link.cloud": "Nel cloud",
  "link.records": "record",
  "link.notSent": "non ancora nel cloud",
  "link.differing": "record esistono da entrambe le parti con versioni diverse",
  "link.invalid": "righe del cloud non sono valide e sono in quarantena: «Usa il cloud» non è disponibile finché non sono risolte.",
  "link.choose": "Cosa vuoi fare?",
  "link.recommended": "Consigliato",
  "link.whyBothEmpty": "Non c'è niente da una parte né dall'altra: unire va bene.",
  "link.whyLocalEmpty": "Questo dispositivo è vuoto: unire scarica semplicemente i dati del cloud.",
  "link.whyCloudEmpty": "Il cloud è vuoto: unire carica i dati di questo dispositivo.",
  "link.whyBoth": "Hai dati da entrambe le parti: unire non ne perde nessuno.",
  "link.mergeTitle": "Unisci",
  "link.mergeBody": "Tiene tutto. Per ogni record vince la versione più recente; quelle superate restano nella cronologia del cloud.",
  "link.cloudTitle": "Usa il cloud",
  "link.cloudBody": "Sostituisce i dati di questo dispositivo con quelli del cloud. Le modifiche non ancora inviate si perdono, ma un punto di ripristino resta\u00a0qui.",
  "link.localTitle": "Usa questo dispositivo",
  "link.localBody": "Il cloud diventa uguale a questo dispositivo: i record che esistono solo nel cloud vengono eliminati. Un punto di ripristino locale resta qui.",
  "link.merge": "Unisci",
  "link.useCloud": "Usa il cloud…",
  "link.useLocal": "Usa questo dispositivo…",
  "link.confirmTitle": "Confermi?",
  "link.confirmCloud": "Stai per sostituire i dati di questo dispositivo con quelli del cloud. Prima viene salvato un punto di ripristino: da Account potrai tornare indietro.",
  "link.confirmLocal": "Stai per rendere il cloud uguale a questo dispositivo. I record che esistono solo nel cloud saranno eliminati dal cloud. Un punto di ripristino resta solo sul dispositivo.",
  "link.confirmCloudAction": "Sì, usa il cloud",
  "link.confirmLocalAction": "Sì, usa questo dispositivo",
  "link.working": "Sto collegando…",

  "data.title": "Dati",
  "data.records": "Record su questo dispositivo",
  "data.storage": "Archiviazione",
  "data.storageProtected": "Protetta",
  "data.storageWhyProtected": "Il browser non la cancella da solo.",
  "data.storageUnprotected": "Non garantita",
  "data.storageWhyUnprotected": "Il browser potrebbe cancellarla se manca spazio o dopo molto tempo senza usare l'app.",
  "data.storageUnknown": "Non nota",
  "data.storageWhyUnknown": "Il browser non dice se è protetta.",
  "data.protect": "Proteggi i dati",
  "data.protectDenied": "Il browser non ha concesso la protezione. Installare l'app o aggiungerla alla schermata Home di solito aiuta.",
  "data.usage": "Spazio usato",
  "data.photosCloud": "Foto nel cloud",
  "data.memoryTitle": "Dati solo in memoria",
  "data.memoryBody": "Questo browser non permette di salvare i dati sul dispositivo: si perdono quando chiudi la pagina. Esporta un backup, oppure accedi e collega il cloud.",
  "data.export": "Esporta backup",
  "data.exportBusy": "Preparo il file…",
  "data.exportHint": "«Esporta backup»: tutti i tuoi dati, senza chiavi segrete né foto. «Backup completo»: in più le miniature delle foto di alimenti e progressi che sono su questo dispositivo (file più grande). Tieni il file in un posto sicuro.",
  "data.exported": "File scaricato.",
  "data.exportFull": "Backup completo (con foto)",
  "space.title": "Modifica non salvata",
  "space.body": "Spazio del dispositivo esaurito: questa modifica NON è stata salvata. Esporta un backup per mettere al sicuro i dati, libera spazio e riprova.",
  "space.export": "Esporta backup",
  "space.free": "Libera spazio",
  "space.retry": "Riprova",
  "space.exported": "Backup scaricato: i dati sono al sicuro.",
  "space.freed": "Foto già nel cloud tolte da questo dispositivo:",
  "space.nothing": "Niente da liberare: le foto non ancora nel cloud restano qui. Libera spazio dal telefono (app, video, download) e riprova.",
  "space.still": "Lo spazio non basta ancora: la modifica non è stata salvata.",
  "data.exportedFull": "File scaricato. Foto incluse:",
  "data.exportedFullFetched": "prese dal cloud",
  "data.exportedFullMissing": "foto non sono su questo dispositivo e non sono nel file",
  "data.import": "Importa o ripristina un backup",
  "data.history": "Cronologia delle modifiche",
  "data.exportTables": "Esporta in tabelle (CSV)",
  "data.quotaTitle": "Il cloud è pieno",
  "data.quotaBody": "Il cloud ha rifiutato le ultime modifiche perché lo spazio dell'account è esaurito. I tuoi dati sono al sicuro su questo dispositivo e verranno inviati appena ci sarà spazio. Intanto salva un backup.",
  "data.quotaExport": "Salva un backup",
  "data.keys": "Chiavi su un file protetto",
  "restore.inspectAdded": "Record nuovi",
  "restore.inspectReplaced": "Sostituirebbero una versione più vecchia",
  "restore.inspectKept": "Già uguali o più recenti qui",
  "restore.inspectInvalid": "Righe non valide",
  "restore.inspectNote": "Controllato riga per riga, senza scrivere niente. Chi sostituisce una versione la lascia nella cronologia; le righe non valide vanno in quarantena e non bloccano le altre.",
  "restore.inspectCollections": "Collezioni nel file",
  "restore.inspectDeleted": "eliminati",
  "restore.inspectInvalidTitle": "Righe non valide",
  "data.quarantine": "Dati scartati perché non validi",
  "data.quarantineReview": "Rivedi la quarantena dell'importazione",
  "data.quarantineBody": "Sono conservati, non cancellati. Qui sotto vedi perché sono stati scartati.",
  "data.quarantineFile": "File intero",
  "data.quarantineRow": "Riga",
  "data.quarantineCloud": "dal cloud",
  "data.quarantineBackup": "da un backup",
  "data.erase": "Cancella tutto da questo dispositivo",
  "data.eraseBody": "Toglie da qui record, foto, chiavi, bozze e impostazioni, ed esce dall'account: utile prima di vendere o prestare il dispositivo. Quello che è già nel cloud e sugli altri dispositivi resta. Chiudi prima le altre schede di Sinew.",
  "data.eraseUnsynced": "Modifiche che esistono solo qui e andrebbero perse:",
  "data.eraseStart": "Cancella tutto…",
  "data.erasePrompt": "Cancello tutto da questo dispositivo? Non si può annullare: se ti serve una copia, esporta prima un backup.",
  "data.eraseConfirm": "Sì, cancella tutto",
  "data.eraseCancel": "Annulla",
  "data.eraseBusy": "Cancello…",
  "data.eraseFailed": "Non sono riuscito a cancellare tutto. Chiudi le altre schede di Sinew e riprova.",

  "restore.title": "Importa un backup",
  "restore.intro": "Scegli un file di backup di Sinew. Prima di cambiare qualsiasi cosa vedi cosa contiene.",
  "restore.choose": "Scegli il file",
  "restore.readFailed": "Non riesco a leggere questo file: è rovinato o supera i 256 MB.",
  "restore.notBackup": "Questo non sembra un backup di Sinew. Nessun dato è stato modificato.",
  "restore.fileTitle": "Il file",
  "restore.fileName": "Nome",
  "restore.fileSize": "Dimensione",
  "restore.fileDate": "Creato il",
  "restore.fileRecords": "Record nel file",
  "restore.fileImages": "Foto nel file",
  "restore.fileImagesRefused": "Foto danneggiate, scartate",
  "restore.fullNote": "Backup completo: una foto del file non sostituisce mai una più recente già su questo dispositivo.",
  "restore.imagesDone": "Foto aggiunte",
  "restore.imagesKept": "già presenti e più recenti",
  "restore.imagesRefused": "foto scartate e messe in quarantena",
  "restore.mergeTitle": "Unisci al mio archivio",
  "restore.mergeBody": "Aggiunge i record del file solo se sono più recenti di quelli che hai; la versione sostituita resta nella cronologia.",
  "restore.merge": "Unisci",
  "restore.replaceTitle": "Sostituisci tutto",
  "restore.replaceBody": "I dati di questo dispositivo diventano quelli del file. Prima viene salvato un punto di ripristino.",
  "restore.replace": "Sostituisci tutto…",
  "restore.replaceConfirm": "Stai per sostituire tutti i dati di questo dispositivo con quelli del file. Potrai annullare subito dopo.",
  "restore.replaceYes": "Sì, sostituisci",
  "restore.working": "Sto importando…",
  "restore.doneTitle": "Fatto",
  "restore.mergeDone": "Aggiunti",
  "restore.mergeStale": "già aggiornati",
  "restore.replaceDone": "Ripristinati",
  "restore.quarantined": "righe non valide messe in quarantena",
  "restore.seeQuarantine": "Vedi le righe scartate",
  "restore.undo": "Annulla il ripristino",
  "restore.undone": "Annullato: i dati sono tornati com'erano prima.",
  "restore.failedTitle": "Backup non importato",
  "restore.failedKept": "Il file è stato messo in quarantena e nessun dato è stato modificato.",
  "restore.code.malformed-json": "Il file non è un JSON valido.",
  "restore.code.unsupported-version": "Questa versione del file non è supportata da questa app.",
  "restore.code.invalid-structure": "Il file non ha la struttura di un backup di Sinew.",
  "restore.code.checksum-mismatch": "Il file è stato modificato o danneggiato dopo il salvataggio.",

  "err.network": "Non riesco a raggiungere il cloud. Controlla la connessione.",
  "err.unauthorized": "L'accesso non è più valido. Esci e accedi di nuovo.",
  "err.server": "Il cloud ha risposto con un errore. Riproverà da solo.",
  "err.malformed": "Il cloud ha dato una risposta che non capisco. Riproverà da solo.",
  "err.rejected": "Il cloud ha rifiutato i dati inviati. Nessun dato è stato perso.",
  "err.quotaExceeded": "Il tuo spazio nel cloud è pieno (limite di record per account). I dati restano su questo dispositivo: esporta un backup ed elimina ciò che non serve.",
  "err.noProgress": "L'invio non avanza. Nessun dato è stato perso: riprova più tardi.",
  "err.unsendable": "Alcune modifiche non possono essere inviate. Restano su questo dispositivo.",
  "err.disposed": "La sincronizzazione è stata fermata.",
  "err.invalidCredentials": "E-mail o password non corrette.",
  "err.rateLimited": "Troppi tentativi. Aspetta un minuto e riprova.",
  "err.unconfigured": "Questa versione non è collegata a nessun cloud.",
  "err.unknown": "Qualcosa è andato storto.",
  "err.cloudIncomplete": "Alcune righe del cloud non sono valide: questa scelta non è disponibile.",
  "err.notConfirmed": "Serve la tua conferma.",
  "err.restorePointMissing": "Il punto di ripristino non c'è più.",
  "err.wrongPhase": "Questo passaggio non è disponibile ora.",
} as const;

export type DataKey = keyof typeof it;

const en: Record<DataKey, string> = {
  ...DATA_CORE_EN,








  "link.title": "First link",
  "link.reading": "Counting the data here and in the cloud…",
  "link.readFailedTitle": "I cannot read the cloud",
  "link.retry": "Try again",
  "link.already": "This device is already linked.",
  "link.back": "Back to Account",
  "link.found": "Data found",
  "link.here": "On this device",
  "link.cloud": "In the cloud",
  "link.records": "records",
  "link.notSent": "not in the cloud yet",
  "link.differing": "records exist on both sides with different versions",
  "link.invalid": "cloud rows are not valid and are in quarantine: «Use the cloud» is unavailable until they are resolved.",
  "link.choose": "What do you want to do?",
  "link.recommended": "Recommended",
  "link.whyBothEmpty": "There is nothing on either side: merging is fine.",
  "link.whyLocalEmpty": "This device is empty: merging simply downloads the cloud's data.",
  "link.whyCloudEmpty": "The cloud is empty: merging uploads this device's data.",
  "link.whyBoth": "You have data on both sides: merging loses none of it.",
  "link.mergeTitle": "Merge",
  "link.mergeBody": "Keeps everything. For each record the most recent version wins; the superseded ones stay in the cloud's history.",
  "link.cloudTitle": "Use the cloud",
  "link.cloudBody": "Replaces this device's data with the cloud's. Changes not yet sent are lost, but a restore point stays\u00a0here.",
  "link.localTitle": "Use this device",
  "link.localBody": "The cloud becomes the same as this device: records that exist only in the cloud are deleted. A local restore point stays here.",
  "link.merge": "Merge",
  "link.useCloud": "Use the cloud…",
  "link.useLocal": "Use this device…",
  "link.confirmTitle": "Are you sure?",
  "link.confirmCloud": "You are about to replace this device's data with the cloud's. A restore point is saved first: from Account you can go back.",
  "link.confirmLocal": "You are about to make the cloud the same as this device. Records that exist only in the cloud will be deleted from the cloud. A restore point stays on this device only.",
  "link.confirmCloudAction": "Yes, use the cloud",
  "link.confirmLocalAction": "Yes, use this device",
  "link.working": "Linking…",

  "data.title": "Data",
  "data.records": "Records on this device",
  "data.storage": "Storage",
  "data.storageProtected": "Protected",
  "data.storageWhyProtected": "The browser does not clear it on its own.",
  "data.storageUnprotected": "Not guaranteed",
  "data.storageWhyUnprotected": "The browser may clear it when space runs low or after a long time without using the app.",
  "data.storageUnknown": "Unknown",
  "data.storageWhyUnknown": "The browser does not say whether it is protected.",
  "data.protect": "Protect the data",
  "data.protectDenied": "The browser did not grant protection. Installing the app or adding it to the Home screen usually helps.",
  "data.usage": "Space used",
  "data.photosCloud": "Photos in the cloud",
  "data.memoryTitle": "Data in memory only",
  "data.memoryBody": "This browser does not allow saving data on the device: it is lost when you close the page. Export a backup, or sign in and link the cloud.",
  "data.export": "Export backup",
  "data.exportBusy": "Preparing the file…",
  "data.exportHint": "«Export backup»: all your data, without secret keys or photos. «Full backup»: also the thumbnails of the food and progress photos held on this device (larger file). Keep the file somewhere safe.",
  "data.exported": "File downloaded.",
  "data.exportFull": "Full backup (with photos)",
  "space.title": "Change not saved",
  "space.body": "Device storage is full: this change was NOT saved. Export a backup to keep your data safe, free some space and try again.",
  "space.export": "Export backup",
  "space.free": "Free up space",
  "space.retry": "Try again",
  "space.exported": "Backup downloaded: your data is safe.",
  "space.freed": "Photos already in the cloud removed from this device:",
  "space.nothing": "Nothing to free: photos not yet in the cloud stay here. Free space on the phone (apps, videos, downloads) and try again.",
  "space.still": "There is still not enough space: the change was not saved.",
  "data.exportedFull": "File downloaded. Photos included:",
  "data.exportedFullFetched": "fetched from the cloud",
  "data.exportedFullMissing": "photos are not on this device and are not in the file",
  "data.import": "Import or restore a backup",
  "data.history": "Change history",
  "data.exportTables": "Export to tables (CSV)",
  "data.quotaTitle": "The cloud is full",
  "data.quotaBody": "The cloud refused the latest changes because the account's space is used up. Your data is safe on this device and will be sent as soon as there is room. Meanwhile, save a backup.",
  "data.quotaExport": "Save a backup",
  "data.keys": "Keys in a protected file",
  "restore.inspectAdded": "New records",
  "restore.inspectReplaced": "Would replace an older version",
  "restore.inspectKept": "Already the same or newer here",
  "restore.inspectInvalid": "Invalid rows",
  "restore.inspectNote": "Checked row by row, writing nothing. A record that replaces a version leaves it in the history; invalid rows go to quarantine and do not block the others.",
  "restore.inspectCollections": "Collections in the file",
  "restore.inspectDeleted": "deleted",
  "restore.inspectInvalidTitle": "Invalid rows",
  "data.quarantine": "Data discarded as invalid",
  "data.quarantineReview": "Review the import quarantine",
  "data.quarantineBody": "It is kept, not deleted. Below you can see why it was discarded.",
  "data.quarantineFile": "Whole file",
  "data.quarantineRow": "Row",
  "data.quarantineCloud": "from the cloud",
  "data.quarantineBackup": "from a backup",
  "data.erase": "Erase everything from this device",
  "data.eraseBody": "Removes records, photos, keys, drafts and settings from here, and signs out: useful before selling or lending the device. What is already in the cloud and on your other devices stays. Close the other Sinew tabs first.",
  "data.eraseUnsynced": "Changes that exist only here and would be lost:",
  "data.eraseStart": "Erase everything…",
  "data.erasePrompt": "Erase everything from this device? It cannot be undone: if you need a copy, export a backup first.",
  "data.eraseConfirm": "Yes, erase everything",
  "data.eraseCancel": "Cancel",
  "data.eraseBusy": "Erasing…",
  "data.eraseFailed": "I could not erase everything. Close the other Sinew tabs and try again.",

  "restore.title": "Import a backup",
  "restore.intro": "Choose a Sinew backup file. Before anything changes you see what it contains.",
  "restore.choose": "Choose the file",
  "restore.readFailed": "I cannot read this file: it is damaged or larger than 256 MB.",
  "restore.notBackup": "This does not look like a Sinew backup. Nothing was changed.",
  "restore.fileTitle": "The file",
  "restore.fileName": "Name",
  "restore.fileSize": "Size",
  "restore.fileDate": "Created on",
  "restore.fileRecords": "Records in the file",
  "restore.fileImages": "Photos in the file",
  "restore.fileImagesRefused": "Damaged photos, discarded",
  "restore.fullNote": "Full backup: a photo in the file never replaces a more recent one already on this device.",
  "restore.imagesDone": "Photos added",
  "restore.imagesKept": "already here and newer",
  "restore.imagesRefused": "photos discarded and put in quarantine",
  "restore.mergeTitle": "Merge into my archive",
  "restore.mergeBody": "Adds the file's records only if they are more recent than yours; the replaced version stays in the history.",
  "restore.merge": "Merge",
  "restore.replaceTitle": "Replace everything",
  "restore.replaceBody": "This device's data becomes the file's. A restore point is saved first.",
  "restore.replace": "Replace everything…",
  "restore.replaceConfirm": "You are about to replace all of this device's data with the file's. You can undo right after.",
  "restore.replaceYes": "Yes, replace",
  "restore.working": "Importing…",
  "restore.doneTitle": "Done",
  "restore.mergeDone": "Added",
  "restore.mergeStale": "already up to date",
  "restore.replaceDone": "Restored",
  "restore.quarantined": "invalid rows put in quarantine",
  "restore.seeQuarantine": "See the discarded rows",
  "restore.undo": "Undo the restore",
  "restore.undone": "Undone: the data is back as it was.",
  "restore.failedTitle": "Backup not imported",
  "restore.failedKept": "The file was put in quarantine and no data was changed.",
  "restore.code.malformed-json": "The file is not valid JSON.",
  "restore.code.unsupported-version": "This version of the file is not supported by this app.",
  "restore.code.invalid-structure": "The file does not have the structure of a Sinew backup.",
  "restore.code.checksum-mismatch": "The file was altered or damaged after it was saved.",

  "err.network": "I cannot reach the cloud. Check your connection.",
  "err.unauthorized": "The sign-in is no longer valid. Sign out and sign in again.",
  "err.server": "The cloud answered with an error. It will retry by itself.",
  "err.malformed": "The cloud gave an answer I do not understand. It will retry by itself.",
  "err.rejected": "The cloud refused the data sent. No data was lost.",
  "err.quotaExceeded": "Your cloud space is full (record limit per account). Your data stays on this device: export a backup and delete what you no longer need.",
  "err.noProgress": "Sending is not advancing. No data was lost: try again later.",
  "err.unsendable": "Some changes cannot be sent. They stay on this device.",
  "err.disposed": "Sync was stopped.",
  "err.invalidCredentials": "Email or password not correct.",
  "err.rateLimited": "Too many attempts. Wait a minute and try again.",
  "err.unconfigured": "This version is not linked to any cloud.",
  "err.unknown": "Something went wrong.",
  "err.cloudIncomplete": "Some cloud rows are not valid: this choice is unavailable.",
  "err.notConfirmed": "Your confirmation is needed.",
  "err.restorePointMissing": "The restore point is gone.",
  "err.wrongPhase": "This step is not available now.",
};

export const DATA_MESSAGES: Catalog<DataKey> = { it, en };

/** Words for a failure, in the chosen language; the technical text stays available to the person who reads logs. */
export function failureKey(code: string): DataKey {
  switch (code) {
    case "network":
      return "err.network";
    case "unauthorized":
      return "err.unauthorized";
    case "server":
      return "err.server";
    case "malformed-response":
      return "err.malformed";
    case "rejected-request":
      return "err.rejected";
    case "quota-exceeded":
      return "err.quotaExceeded";
    case "no-progress":
      return "err.noProgress";
    case "unsendable":
      return "err.unsendable";
    case "disposed":
      return "err.disposed";
    case "invalid-credentials":
      return "err.invalidCredentials";
    case "rate-limited":
      return "err.rateLimited";
    case "unconfigured":
      return "err.unconfigured";
    case "cloud-incomplete":
      return "err.cloudIncomplete";
    case "not-confirmed":
      return "err.notConfirmed";
    case "restore-point-missing":
      return "err.restorePointMissing";
    case "wrong-phase":
      return "err.wrongPhase";
    default:
      return "err.unknown";
  }
}
