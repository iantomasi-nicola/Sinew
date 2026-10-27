import { MESSAGES, pickLocale, type MessageKey } from "./messages";

const messages = MESSAGES[pickLocale(navigator.languages)];

export function useT(): (key: MessageKey) => string {
  return (key) => messages[key];
}
