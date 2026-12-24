import { QuietRow } from "@sinew/ui";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { useCatalog } from "../../i18n/catalog";
import { GESTURE_MESSAGES } from "./messages";

const KEY = "sinew.gesture-hint";

const seen = (): boolean => {
  try {
    return localStorage.getItem(KEY) !== null;
  } catch {
    return true;
  }
};
const touch = (): boolean => typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

/**
 * The one-time line under the first swipeable list: it says rows can be swiped and leads to the list of gestures. Only on a touch screen
 * (a mouse never swipes), and shown ONCE per device: it is marked as seen when it appears, so it never comes back, whether it was opened or
 * not. Blocked storage means it is not shown at all.
 */
export function GestureHint() {
  const t = useCatalog(GESTURE_MESSAGES);
  const [shown] = useState(() => touch() && !seen());
  useEffect(() => {
    if (!shown) return;
    try {
      localStorage.setItem(KEY, "1");
    } catch {
      /* blocked storage: seen() already said so */
    }
  }, [shown]);
  if (!shown) return null;
  return (
    <div role="note">
      <QuietRow>
        <Link to="/settings/gestures">{t("g.hint")}</Link>
      </QuietRow>
    </div>
  );
}
