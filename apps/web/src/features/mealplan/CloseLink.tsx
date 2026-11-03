import { buttonClassName } from "@sinew/ui";
import { Link } from "react-router";
import type { Controls } from "./controls";

/** The way out of a sheet, always the tertiary button of its action bar, the first stop before the primary one. */
export function CloseLink({ controls }: { readonly controls: Controls }) {
  return (
    <Link className={buttonClassName("text")} to={controls.closeHref}>
      {controls.format.t("mp.close")}
    </Link>
  );
}
