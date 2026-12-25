import type { Catalog } from "../../i18n/catalog";

/** Texts of the account deletion screen (`/settings/delete-account`). They load with the page (a lazy route). */
const it = {
  "del.title": "Elimina l'account",
  "del.back": "Account",
  "del.lead": "Elimina il tuo account e tutto ciò che il cloud conserva di te, in un solo passo.",
  "del.warnTitle": "Cosa succede",
  "del.warnCloud": "Nel cloud vengono eliminati: l'account, tutti i tuoi dati sincronizzati, lo storico delle modifiche e le foto dei prodotti. Non si può annullare e nessuno può recuperarli.",
  "del.warnLocal": "Su questo dispositivo i dati restano, ma smettono di sincronizzarsi. Prima di continuare puoi scaricare un backup da Impostazioni.",
  "del.warnOther": "Gli altri dispositivi collegati restano con la loro copia locale: esci anche da lì.",
  "del.continue": "Continuo",
  "del.cancel": "Annulla",
  "del.confirmTitle": "Conferma finale",
  "del.confirmBody": "Per eliminare davvero l'account scrivi la parola qui sotto.",
  "del.word": "ELIMINA",
  "del.fieldLabel": "Scrivi ELIMINA",
  "del.go": "Elimina l'account per sempre",
  "del.busy": "Eliminazione in corso…",
  "del.offline": "Sei offline: per eliminare l'account serve la connessione.",
  "del.notLinked": "Per eliminare un account del cloud devi essere collegato. Se non hai mai attivato il cloud non c'è nulla da eliminare.",
  "del.toAccount": "Vai all'account",
  "del.doneTitle": "Account eliminato",
  "del.doneBody": "Il cloud non conserva più nulla di te. I dati su questo dispositivo sono ancora qui.",
  "del.doneHome": "Torna a Oggi",
  "del.err.signed-out": "L'accesso non è più valido. Accedi di nuovo e riprova.",
  "del.err.network": "Nessuna risposta dal cloud. Non è stato eliminato nulla di certo: riprova tra poco.",
  "del.err.photos-failed": "Non sono riuscito a eliminare le foto. L'account è ancora attivo e non hai perso nulla: riprova tra poco.",
  "del.err.delete-failed": "Le foto sono state eliminate ma l'account no. Riprova: il secondo tentativo termina il lavoro.",
  "del.err.unavailable": "Il servizio non è disponibile. L'account è ancora attivo: riprova più tardi.",
} as const;

export type DeleteKey = keyof typeof it;

const en: Record<DeleteKey, string> = {
  "del.title": "Delete the account",
  "del.back": "Account",
  "del.lead": "Deletes your account and everything the cloud keeps about you, in one step.",
  "del.warnTitle": "What happens",
  "del.warnCloud": "Deleted from the cloud: the account, all your synced data, the history of changes and the product photos. It cannot be undone and nobody can recover them.",
  "del.warnLocal": "On this device your data stays, but stops syncing. Before you continue you can download a backup from Settings.",
  "del.warnOther": "Other linked devices keep their local copy: sign out there too.",
  "del.continue": "Continue",
  "del.cancel": "Cancel",
  "del.confirmTitle": "Final confirmation",
  "del.confirmBody": "To really delete the account, type the word below.",
  "del.word": "DELETE",
  "del.fieldLabel": "Type DELETE",
  "del.go": "Delete the account for good",
  "del.busy": "Deleting…",
  "del.offline": "You are offline: deleting the account needs a connection.",
  "del.notLinked": "To delete a cloud account you have to be linked. If you never turned the cloud on there is nothing to delete.",
  "del.toAccount": "Go to the account",
  "del.doneTitle": "Account deleted",
  "del.doneBody": "The cloud no longer keeps anything about you. The data on this device is still here.",
  "del.doneHome": "Back to Today",
  "del.err.signed-out": "The sign-in is no longer valid. Sign in again and retry.",
  "del.err.network": "No answer from the cloud. Nothing was certainly deleted: try again shortly.",
  "del.err.photos-failed": "I could not delete the photos. The account is still active and you lost nothing: try again shortly.",
  "del.err.delete-failed": "The photos were deleted but the account was not. Try again: the second attempt finishes the job.",
  "del.err.unavailable": "The service is not available. The account is still active: try again later.",
};

export const DELETE_MESSAGES: Catalog<DeleteKey> = { it, en };
