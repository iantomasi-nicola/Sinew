import { useLocation } from "react-router";
import { useCatalog } from "../../i18n/catalog";
import { fill, IMPORT_MESSAGES, type ImportKey } from "./messages";

const STEPS = [
  { path: "/import/preview", key: "import.step.preview" },
  { path: "/import/confirm", key: "import.step.confirm" },
  { path: "/import/report", key: "import.step.report" },
] as const satisfies readonly { readonly path: string; readonly key: ImportKey }[];

/** «Step 2 of 4: Preview», read from the URL, so it is right after a reload or a Back. */
export function StepTitle() {
  const t = useCatalog(IMPORT_MESSAGES);
  const { pathname } = useLocation();
  const index = STEPS.findIndex((step) => pathname.startsWith(step.path));
  const name = index < 0 ? t("import.step.choose") : t(STEPS[index]?.key ?? "import.step.choose");
  return <>{fill(t("import.step"), { n: index < 0 ? 1 : index + 2, name })}</>;
}
