/**
 * react-dom's client is the largest single script of the first screen (about 200 KB). It is its own entry so the browser evaluates
 * it in a task of its own instead of inside the app's, and so the first render can wait for it without blocking anything else.
 */
export { createRoot } from "react-dom/client";
