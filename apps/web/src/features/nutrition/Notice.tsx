import { Button, Snackbar } from "@sinew/ui";
import { useState } from "react";

export interface Notice {
  readonly text: string;
  readonly error?: boolean;
  readonly undo?: () => Promise<void>;
}

/** The one snackbar of a screen: what the last action did, with «Undo» when it can be taken back. */
export function useNotice(): readonly [Notice | null, (notice: Notice | null) => void] {
  return useState<Notice | null>(null);
}

export function NoticeBar({ notice, undoLabel }: { readonly notice: Notice | null; readonly undoLabel: string }) {
  if (notice === null) return null;
  const { undo } = notice;
  return (
    <Snackbar
      {...(notice.error === true ? { error: true } : {})}
      {...(undo === undefined
        ? {}
        : {
            action: (
              <Button variant="text" onClick={() => void undo()}>
                {undoLabel}
              </Button>
            ),
          })}
    >
      {notice.text}
    </Snackbar>
  );
}
