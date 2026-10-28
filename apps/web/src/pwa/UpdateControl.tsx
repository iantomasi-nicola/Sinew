import { updateStore } from "./browser";
import { UpdateButton } from "./UpdateButton";

/** The update button bound to the real service worker (the lazy entry used by the Today screen). */
export default function UpdateControl() {
  return <UpdateButton store={updateStore} />;
}
