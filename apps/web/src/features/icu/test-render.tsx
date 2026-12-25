import { render, screen } from "@testing-library/react";
import { DataProvider } from "../../data/AppData";
import type { AppRuntime } from "../../data/types";
import { LocaleProvider } from "../../i18n/LocaleProvider";
import type { TestRuntime } from "../../test-support/runtime";
import { PaletteProvider } from "../../theme/PaletteProvider";
import { createFetchIcuClient } from "./client";
import { IcuClientProvider } from "./IcuClientContext";
import { fakeFetch, type FakeCall } from "./test-support";
import type { IcuRead } from "./client";
import { memoryRouter } from "../../test-support/router";

/** Opens the app at a route over a test runtime, with an intervals.icu client that answers from a fake fetch (never the network). */
export async function openIcu(path: string, test: TestRuntime, read: () => IcuRead | Response | Error, locale: "it" | "en" = "it") {
  return openIcuWith(path, test, fakeFetch(read), locale);
}

/** The same with a fetch of the test's own (it must record its calls: `{ fetch, calls }`). */
export async function openIcuWith(path: string, test: TestRuntime, fake: { readonly fetch: typeof fetch; readonly calls: FakeCall[] }, locale: "it" | "en" = "it") {
  const client = createFetchIcuClient({ fetch: fake.fetch });
  const boot = async (): Promise<AppRuntime> => test.runtime;
  const { router, routed } = memoryRouter(path);
  const view = render(
    <PaletteProvider>
      <LocaleProvider initial={locale}>
        <DataProvider boot={boot}>
          <IcuClientProvider client={client}>
            {routed}
          </IcuClientProvider>
        </DataProvider>
      </LocaleProvider>
    </PaletteProvider>,
  );
  await screen.findByRole("heading", { level: 1 });
  return { router, calls: fake.calls as readonly FakeCall[], ...view };
}
