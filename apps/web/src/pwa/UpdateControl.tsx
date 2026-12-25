import { useEffect } from "react";
import { updateStore } from "./browser";
import { UpdateButton } from "./UpdateButton";

/** The update button bound to the real service worker; it is what starts the worker, after the first screen (it is mounted then). */
export default function UpdateControl() {
  useEffect(() => {
    updateStore.start();
  }, []);
  return <UpdateButton store={updateStore} />;
}
