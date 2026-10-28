import type { OffError, OffSearchResult } from "@sinew/data";
import { ok, type OffProduct } from "@sinew/domain";
import { useCallback, useEffect, useState } from "react";
import { useLocale } from "../../../i18n/LocaleProvider";
import type { OffAnswer, OffClient } from "./client";
import { useOffClient } from "./OffClientContext";
import type { OffQuery } from "./query";

export type Lookup<T> =
  | { readonly status: "idle" }
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly value: T; readonly stale: boolean }
  | { readonly status: "failed"; readonly error: OffError };

/** Runs one request against the client and follows its answer; `retry` asks again. An answer that arrives after the screen moved on is dropped. */
function useAnswer<T>(run: ((client: OffClient, language: "it" | "en") => Promise<OffAnswer<T>>) | null, key: string): { readonly state: Lookup<T>; readonly retry: () => void } {
  const client = useOffClient();
  const { locale } = useLocale();
  const [state, setState] = useState<Lookup<T>>({ status: run === null ? "idle" : "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (run === null) {
      setState({ status: "idle" });
      return;
    }
    let current = true;
    setState({ status: "loading" });
    run(client, locale).then((answer) => {
      if (!current) return;
      setState(answer.ok ? { status: "ready", value: answer.value.data, stale: answer.value.stale } : { status: "failed", error: answer.error });
    });
    return () => {
      current = false;
    };
    // `key` stands for what `run` asks; `run` itself is rebuilt on every render.
  }, [client, locale, key, attempt]);

  return { state, retry: useCallback(() => setAttempt((n) => n + 1), []) };
}

export function useOffProduct(code: string | null) {
  return useAnswer<OffProduct>(code === null ? null : (client, language) => client.product(code, language), code ?? "");
}

export function useOffSearch(query: OffQuery) {
  const run =
    query.kind === "name"
      ? (client: OffClient, language: "it" | "en") => client.search(query.text, language)
      : query.kind === "barcode"
        ? async (client: OffClient, language: "it" | "en"): Promise<OffAnswer<OffSearchResult>> => {
            const answer = await client.product(query.code, language);
            return answer.ok ? ok({ data: { products: [answer.value.data], skipped: 0 }, stale: answer.value.stale }) : answer;
          }
        : null;
  return useAnswer<OffSearchResult>(run, query.kind === "name" ? `n:${query.text}` : query.kind === "barcode" ? `b:${query.code}` : "");
}
