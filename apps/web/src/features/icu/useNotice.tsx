import { Button, Snackbar } from "@sinew/ui";
import { useState, type ReactNode } from "react";
import { useCatalog } from "../../i18n/catalog";
import { SESSION_MESSAGES } from "./session-messages";

type Notice = { readonly text: string; readonly undo?: () => Promise<boolean>; readonly undone?: string; readonly error?: true };

/** The result of the last action on a session, with «Undo» when there is a way back. */
export function useNotice(): { readonly say: (notice: Notice) => void; readonly fail: () => void; readonly snackbar: ReactNode } {
  const t = useCatalog(SESSION_MESSAGES);
  const [notice, setNotice] = useState<Notice | null>(null);
  const fail = (): void => setNotice({ text: t("ss.failed"), error: true });
  const undo = notice?.undo;
  const back = async (): Promise<void> => {
    if (undo === undefined) return;
    if (await undo()) setNotice(notice?.undone === undefined ? null : { text: notice.undone });
    else fail();
  };
  const snackbar =
    notice === null ? null : (
      <Snackbar error={notice.error === true} action={undo === undefined ? undefined : <Button variant="text" onClick={() => void back()}>{t("ss.undo")}</Button>}>
        {notice.text}
      </Snackbar>
    );
  return { say: setNotice, fail, snackbar };
}
