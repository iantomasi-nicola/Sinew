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

/** The same control as a row of «More» (SNW-5900): drawn at any width, with its words. */
export function UpdatePageControl() {
  useEffect(() => {
    updateStore.start();
  }, []);
  return <UpdateButton store={updateStore} inPage />;
}
