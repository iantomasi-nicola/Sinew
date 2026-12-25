import { Disclosure } from "@sinew/ui";
import { useLocale } from "../i18n/LocaleProvider";

const TITLE = { it: "Dettaglio per l'assistenza", en: "Detail for support" } as const;

/**
 * The technical cause of a failure, kept for whoever helps (a code, a validator's sentence, a collection name) but out of the
 * way: the person reads what happened and what to do, this stays in a closed section. Never the first thing on screen.
 */
export function SupportDetail({ detail }: { readonly detail: string }) {
  const { locale } = useLocale();
  return (
    <Disclosure title={TITLE[locale]} flush>
      <p>{detail}</p>
    </Disclosure>
  );
}
