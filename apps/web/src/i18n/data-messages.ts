import type { Catalog } from "./catalog";

/*
  Texts of the Account, first-link, Data and Restore screens. They load with those screens, not with the app, so the
  initial bundle stays inside its budget. The «data safe» indicator in the shell keeps its few words in messages.ts.
*/

const it = {
  "account.title": "Account e sincronizzazione",
  "account.checking": "Controllo dell'accesso…",
  "account.failed": "I dati non si sono aperti",
  "account.failedBody": "L'archivio locale non è partito. Ricarica la pagina; se succede ancora, esporta un backup da un altro browser prima di cancellare i dati del sito.",

  "account.localTitle": "Solo su questo dispositivo",
  "account.localBody": "Questa versione non è collegata a nessun cloud: i tuoi dati restano qui e l'app funziona lo stesso. Per tenerne una copia, esporta un backup dalle Impostazioni.",
  "account.openSettings": "Vai alle Impostazioni",

  "account.signInTitle": "Accedi",
  "account.signInBody": "Con l'accesso i dati vengono copiati nel cloud e restano al sicuro anche se perdi il dispositivo. Le registrazioni sono chiuse: l'account è personale.",
  "account.email": "E-mail",
  "account.password": "Password",
  "account.signIn": "Accedi",
  "account.signInBusy": "Accesso in corso…",
  "account.signInMissing": "Scrivi e-mail e password",
  "account.whyTitle": "Cosa succede ai miei dati?",
  "account.whyBody": "Nulla viene inviato finché non scegli tu come collegare questo dispositivo. L'accesso da solo non cambia i dati di nessuna delle due parti. Uscire non cancella niente da questo dispositivo.",

  "account.signedInTitle": "Account",
  "account.signedInAs": "Hai effettuato l'accesso come",
  "account.signOut": "Esci",
  "account.signOutHint": "Esci solo da questo dispositivo: i dati qui restano, gli altri dispositivi non sono toccati.",

  "account.linkTitle": "Collega questo dispositivo",
  "account.linkBody": "Prima di sincronizzare scegli cosa fare dei dati già presenti qui e nel cloud. Finché non scegli non viene inviato niente.",
  "account.linkAction": "Controlla i dati",

  "account.syncTitle": "Sincronizzazione",
  "account.syncNow": "Sincronizza ora",
  "account.syncBusy": "Sincronizzazione…",
  "account.lastSync": "Ultima sincronizzazione",
  "account.never": "mai",
  "account.pendingLabel": "Modifiche da inviare",
  "account.retryLater": "Riproverà da sola appena la rete torna.",

  "account.appliedTitle": "Collegamento fatto",
  "account.appliedMerge": "Hai scelto di unire: i dati di entrambe le parti sono stati tenuti.",
  "account.appliedCloud": "Hai scelto di usare il cloud: i dati di questo dispositivo ora sono quelli del cloud.",
  "account.appliedLocal": "Hai scelto di usare questo dispositivo: il cloud ora è uguale a questo dispositivo.",
  "account.appliedSyncFailed": "La scelta è salvata, ma il primo invio non è riuscito. Riproverà da solo.",
  "account.undo": "Annulla l'ultima scelta",
  "account.undoHint": "Riporta questo dispositivo ai dati di prima. Quello che è già stato inviato al cloud resta nel cloud.",
  "account.undoConfirm": "Sì, torna ai dati di prima",
  "account.undone": "Fatto: questo dispositivo è tornato ai dati di prima e va collegato di nuovo.",
  "account.cancel": "Annulla",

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
  "link.cloudBody": "Sostituisce i dati di questo dispositivo con quelli del cloud. Le modifiche non ancora inviate si perdono, ma un punto di ripristino resta qui.",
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
  "data.storageProtected": "Protetta: il browser non la cancella da solo.",
  "data.storageUnprotected": "Non garantita: il browser potrebbe cancellarla se manca spazio o dopo molto tempo senza usare l'app.",
  "data.storageUnknown": "Il browser non dice se è protetta.",
  "data.protect": "Proteggi i dati",
  "data.protectDenied": "Il browser non ha concesso la protezione. Installare l'app o aggiungerla alla schermata Home di solito aiuta.",
  "data.usage": "Spazio usato",
  "data.memoryTitle": "Dati solo in memoria",
  "data.memoryBody": "Questo browser non permette di salvare i dati sul dispositivo: si perdono quando chiudi la pagina. Esporta un backup, oppure accedi e collega il cloud.",
  "data.export": "Esporta backup",
  "data.exportBusy": "Preparo il file…",
  "data.exportHint": "Un file con tutti i tuoi dati, senza chiavi segrete. Tienilo in un posto sicuro.",
  "data.exportFailed": "Non sono riuscito a creare il file. Nessun dato è stato toccato.",
  "data.exported": "File scaricato.",
  "data.import": "Importa o ripristina un backup",
  "data.quarantine": "Dati scartati perché non validi",
  "data.quarantineBody": "Sono conservati, non cancellati. Qui sotto vedi perché sono stati scartati.",
  "data.quarantineFile": "File intero",
  "data.quarantineRow": "Riga",
  "data.quarantineCloud": "dal cloud",
  "data.quarantineBackup": "da un backup",

  "restore.title": "Importa un backup",
  "restore.intro": "Scegli un file di backup di Sinew. Prima di cambiare qualsiasi cosa vedi cosa contiene.",
  "restore.choose": "Scegli il file",
  "restore.readFailed": "Non riesco a leggere questo file.",
  "restore.notBackup": "Questo non sembra un backup di Sinew. Nessun dato è stato modificato.",
  "restore.fileTitle": "Il file",
  "restore.fileName": "Nome",
  "restore.fileSize": "Dimensione",
  "restore.fileDate": "Creato il",
  "restore.fileRecords": "Record nel file",
  "restore.checkedLater": "Le righe vengono controllate una per una quando importi; quelle non valide vanno in quarantena e non bloccano le altre.",
  "restore.mergeTitle": "Unisci al mio archivio",
  "restore.mergeBody": "Aggiunge i record del file solo se sono più recenti di quelli che hai. Non cancella niente.",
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
  "restore.back": "Torna alle Impostazioni",
  "restore.code.malformed-json": "Il file non è un JSON valido.",
  "restore.code.unsupported-version": "Questa versione del file non è supportata da questa app.",
  "restore.code.invalid-structure": "Il file non ha la struttura di un backup di Sinew.",
  "restore.code.checksum-mismatch": "Il file è stato modificato o danneggiato dopo il salvataggio.",

  "err.network": "Non riesco a raggiungere il cloud. Controlla la connessione.",
  "err.unauthorized": "L'accesso non è più valido. Esci e accedi di nuovo.",
  "err.server": "Il cloud ha risposto con un errore. Riproverà da solo.",
  "err.malformed": "Il cloud ha dato una risposta che non capisco. Riproverà da solo.",
  "err.rejected": "Il cloud ha rifiutato i dati inviati. Nessun dato è stato perso.",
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
  "account.title": "Account and sync",
  "account.checking": "Checking sign-in…",
  "account.failed": "The data did not open",
  "account.failedBody": "The local archive did not start. Reload the page; if it keeps happening, export a backup from another browser before clearing the site's data.",

  "account.localTitle": "Only on this device",
  "account.localBody": "This version is not linked to any cloud: your data stays here and the app works all the same. To keep a copy, export a backup from Settings.",
  "account.openSettings": "Go to Settings",

  "account.signInTitle": "Sign in",
  "account.signInBody": "Signing in copies your data to the cloud, so it stays safe even if you lose this device. Sign-ups are closed: the account is personal.",
  "account.email": "Email",
  "account.password": "Password",
  "account.signIn": "Sign in",
  "account.signInBusy": "Signing in…",
  "account.signInMissing": "Enter your email and password",
  "account.whyTitle": "What happens to my data?",
  "account.whyBody": "Nothing is sent until you choose how to link this device. Signing in alone changes nobody's data. Signing out deletes nothing from this device.",

  "account.signedInTitle": "Account",
  "account.signedInAs": "You are signed in as",
  "account.signOut": "Sign out",
  "account.signOutHint": "Signs out of this device only: the data here stays, other devices are not touched.",

  "account.linkTitle": "Link this device",
  "account.linkBody": "Before syncing, choose what to do with the data already here and in the cloud. Nothing is sent until you choose.",
  "account.linkAction": "Check the data",

  "account.syncTitle": "Sync",
  "account.syncNow": "Sync now",
  "account.syncBusy": "Syncing…",
  "account.lastSync": "Last sync",
  "account.never": "never",
  "account.pendingLabel": "Changes to send",
  "account.retryLater": "It will retry by itself as soon as the network is back.",

  "account.appliedTitle": "Linked",
  "account.appliedMerge": "You chose to merge: the data from both sides was kept.",
  "account.appliedCloud": "You chose to use the cloud: this device's data is now the cloud's.",
  "account.appliedLocal": "You chose to use this device: the cloud is now the same as this device.",
  "account.appliedSyncFailed": "Your choice is saved, but the first send failed. It will retry by itself.",
  "account.undo": "Undo the last choice",
  "account.undoHint": "Returns this device to the data it had before. What was already sent to the cloud stays in the cloud.",
  "account.undoConfirm": "Yes, go back to the earlier data",
  "account.undone": "Done: this device is back to the earlier data and needs to be linked again.",
  "account.cancel": "Cancel",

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
  "link.cloudBody": "Replaces this device's data with the cloud's. Changes not yet sent are lost, but a restore point stays here.",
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
  "data.storageProtected": "Protected: the browser does not clear it on its own.",
  "data.storageUnprotected": "Not guaranteed: the browser may clear it when space runs low or after a long time without using the app.",
  "data.storageUnknown": "The browser does not say whether it is protected.",
  "data.protect": "Protect the data",
  "data.protectDenied": "The browser did not grant protection. Installing the app or adding it to the Home screen usually helps.",
  "data.usage": "Space used",
  "data.memoryTitle": "Data in memory only",
  "data.memoryBody": "This browser does not allow saving data on the device: it is lost when you close the page. Export a backup, or sign in and link the cloud.",
  "data.export": "Export backup",
  "data.exportBusy": "Preparing the file…",
  "data.exportHint": "One file with all your data, without secret keys. Keep it somewhere safe.",
  "data.exportFailed": "I could not create the file. Nothing was touched.",
  "data.exported": "File downloaded.",
  "data.import": "Import or restore a backup",
  "data.quarantine": "Data discarded as invalid",
  "data.quarantineBody": "It is kept, not deleted. Below you can see why it was discarded.",
  "data.quarantineFile": "Whole file",
  "data.quarantineRow": "Row",
  "data.quarantineCloud": "from the cloud",
  "data.quarantineBackup": "from a backup",

  "restore.title": "Import a backup",
  "restore.intro": "Choose a Sinew backup file. Before anything changes you see what it contains.",
  "restore.choose": "Choose the file",
  "restore.readFailed": "I cannot read this file.",
  "restore.notBackup": "This does not look like a Sinew backup. Nothing was changed.",
  "restore.fileTitle": "The file",
  "restore.fileName": "Name",
  "restore.fileSize": "Size",
  "restore.fileDate": "Created on",
  "restore.fileRecords": "Records in the file",
  "restore.checkedLater": "Rows are checked one by one when you import; invalid ones go to quarantine and do not block the others.",
  "restore.mergeTitle": "Merge into my archive",
  "restore.mergeBody": "Adds the file's records only if they are more recent than yours. Deletes nothing.",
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
  "restore.back": "Back to Settings",
  "restore.code.malformed-json": "The file is not valid JSON.",
  "restore.code.unsupported-version": "This version of the file is not supported by this app.",
  "restore.code.invalid-structure": "The file does not have the structure of a Sinew backup.",
  "restore.code.checksum-mismatch": "The file was altered or damaged after it was saved.",

  "err.network": "I cannot reach the cloud. Check your connection.",
  "err.unauthorized": "The sign-in is no longer valid. Sign out and sign in again.",
  "err.server": "The cloud answered with an error. It will retry by itself.",
  "err.malformed": "The cloud gave an answer I do not understand. It will retry by itself.",
  "err.rejected": "The cloud refused the data sent. No data was lost.",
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
