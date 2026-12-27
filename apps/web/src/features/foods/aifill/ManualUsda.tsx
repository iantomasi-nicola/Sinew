import { Button, Card, Field, List, ListItem } from "@sinew/ui";
import { useState } from "react";
import { useCatalog } from "../../../i18n/catalog";
import { useLocale } from "../../../i18n/LocaleProvider";
import capture from "../capture/Capture.module.css";
import { formatAmount } from "../lib/numbers";
import { REFERENCE_MESSAGES } from "../reference/messages";
import { referenceErrorKey, type ReferenceCandidate, type ReferenceClient } from "../reference/usda";
import { FILL_MESSAGES } from "./messages";

type Found = { readonly kind: "idle" } | { readonly kind: "searching" } | { readonly kind: "list"; readonly items: readonly ReferenceCandidate[] } | { readonly kind: "failed"; readonly text: string };

/**
 * Looking a food up on USDA without any AI: the person types the English search text, the records come back as a list and one is
 * chosen by hand. The numbers are the record's, as with the AI's choice, so this works without a Gemini key (SNW-727).
 */
export function ManualUsda({ reference, initial, online, onChoose }: { readonly reference: ReferenceClient; readonly initial: string; readonly online: boolean; readonly onChoose: (candidate: ReferenceCandidate, query: string) => void }) {
  const t = useCatalog(FILL_MESSAGES);
  const tr = useCatalog(REFERENCE_MESSAGES);
  const { locale } = useLocale();
  const [query, setQuery] = useState(initial);
  const [found, setFound] = useState<Found>({ kind: "idle" });
  const text = query.trim();

  async function search(): Promise<void> {
    if (text === "") return;
    setFound({ kind: "searching" });
    const answer = await reference.search(text);
    setFound(answer.ok ? { kind: "list", items: answer.value } : { kind: "failed", text: tr(referenceErrorKey(answer.error)) });
  }

  return (
    <Card aria-labelledby="fill-manual">
      <h3 id="fill-manual" className={capture["cardTitle"]}>
        {t("ask.manual.title")}
      </h3>
      <p className={capture["note"]}>{t("ask.manual.body")}</p>
      <Field label={t("ask.manual.field")} name="usda-query" autoComplete="off" enterKeyHint="search" value={query} onChange={(event) => setQuery(event.target.value)} />
      {!online && <p className={capture["note"]}>{t("ask.manual.offline")}</p>}
      <Button variant="tonal" busy={found.kind === "searching"} disabled={text === "" || !online} onClick={() => void search()}>
        {t("ask.manual.go")}
      </Button>
      {found.kind === "failed" && (
        <p className={capture["note"]} role="alert">
          {found.text}
        </p>
      )}
      {found.kind === "list" && found.items.length === 0 && <p className={capture["note"]}>{t("ask.manual.none")}</p>}
      {found.kind === "list" && found.items.length > 0 && (
        <List label={t("ask.manual.list")}>
          {found.items.map((item) => (
            <ListItem
              key={item.id}
              title={item.name}
              description={item.per100.kcal === undefined ? tr(`ref.type.${item.dataType}`) : `${tr(`ref.type.${item.dataType}`)} · ${t("ask.manual.kcal").replace("{kcal}", formatAmount(item.per100.kcal, locale, 1))}`}
              action={
                <Button variant="text" onClick={() => onChoose(item, text)}>
                  {t("ask.manual.use")}
                </Button>
              }
            />
          ))}
        </List>
      )}
    </Card>
  );
}
