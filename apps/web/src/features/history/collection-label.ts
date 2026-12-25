import { useCatalog } from "../../i18n/catalog";
import { IMPORT_MESSAGES, labelOf } from "../import/messages";

/** A readable name for a collection code: the known label, else the code with spaces. */
export function useCollectionLabel(): (code: string) => string {
  const t = useCatalog(IMPORT_MESSAGES);
  return (code) => {
    const known = labelOf(t, "col", code);
    return known === code ? code.replaceAll("_", " ") : known;
  };
}
