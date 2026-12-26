import { startTransition, useEffect, useRef, useState } from "react";

/**
 * A search field whose text also lives in the address (`?q=`). The field keeps its own text, so a key shows at once and is never lost;
 * the address is written afterwards, without blocking (a transition). The address can answer late and with an older text (the keys
 * «p», «pa» typed before the answer to «p» arrives): an answer to something this field wrote is not taken as news. Only an address
 * the field did not write (the back button, a link) replaces the text.
 */
export function useTypedQuery(query: string, write: (next: string) => void): readonly [text: string, typed: (next: string) => void] {
  const [text, setText] = useState(query);
  const seen = useRef(query);
  const sent = useRef(new Set<string>());
  if (query !== seen.current) {
    seen.current = query;
    if (!sent.current.has(query)) setText(query);
  }
  // Once the address and the field agree, nothing is in flight any more.
  useEffect(() => {
    if (query === text) sent.current.clear();
  }, [query, text]);
  const typed = (next: string): void => {
    sent.current.add(next);
    setText(next);
    startTransition(() => write(next));
  };
  return [text, typed];
}
