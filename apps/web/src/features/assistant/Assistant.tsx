import type { AssistantExchange } from "@sinew/data";
import { Button, Snackbar } from "@sinew/ui";
import { useState } from "react";
import { Route, Routes, useNavigate } from "react-router";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { Ask } from "./Ask";
import { Exchange } from "./Exchange";
import { ASSISTANT_MESSAGES } from "./messages";
import { removeExchanges, saveExchange } from "./store";

/** `/assistant` (the question, the preview at `#review`, the history) and `/assistant/:id` (one answer). It reads the archive and writes only its own exchanges. */
export function Assistant() {
  return <WithRuntime>{(runtime) => <Screens runtime={runtime} />}</WithRuntime>;
}

type Notice = { readonly kind: "removed"; readonly items: readonly AssistantExchange[] } | { readonly kind: "failed" };

function Screens({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(ASSISTANT_MESSAGES);
  const navigate = useNavigate();
  const [notice, setNotice] = useState<Notice | null>(null);

  async function remove(items: readonly AssistantExchange[]): Promise<void> {
    const done = await removeExchanges(runtime, items);
    setNotice(done ? { kind: "removed", items } : { kind: "failed" });
    if (done) void navigate("/assistant", { replace: true });
  }

  async function undo(items: readonly AssistantExchange[]): Promise<void> {
    let done = true;
    for (const item of items) done = (await saveExchange(runtime, item)) && done;
    setNotice(done ? null : { kind: "failed" });
  }

  return (
    <>
      <Routes>
        <Route index element={<Ask runtime={runtime} onRemove={(items) => void remove(items)} />} />
        <Route path=":id" element={<Exchange runtime={runtime} onRemove={(item) => void remove([item])} />} />
      </Routes>
      {notice?.kind === "failed" && <Snackbar error>{t("as.writeFailed")}</Snackbar>}
      {notice?.kind === "removed" && (
        <Snackbar
          action={
            <Button variant="text" onClick={() => void undo(notice.items)}>
              {t("as.undo")}
            </Button>
          }
        >
          {t("as.deleted")}
        </Snackbar>
      )}
    </>
  );
}
