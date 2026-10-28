import { render, screen } from "@testing-library/react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { DataProvider } from "../../data/AppData";
import type { AppRuntime } from "../../data/types";
import { LocaleProvider } from "../../i18n/LocaleProvider";
import { routes } from "../../routes";
import type { TestRuntime } from "../../test-support/runtime";
import { PaletteProvider } from "../../theme/PaletteProvider";
import { createFetchIcuClient } from "./client";
import { IcuClientProvider } from "./IcuClientContext";
import { fakeFetch, type FakeCall } from "./test-support";
import type { IcuRead } from "./client";

/** Opens the app at a route over a test runtime, with an intervals.icu client that answers from a fake fetch (never the network). */
export async function openIcu(path: string, test: TestRuntime, read: () => IcuRead | Response | Error, locale: "it" | "en" = "it") {
  const fake = fakeFetch(read);
  const client = createFetchIcuClient({ fetch: fake.fetch });
  const boot = async (): Promise<AppRuntime> => test.runtime;
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const view = render(
    <PaletteProvider>
      <LocaleProvider initial={locale}>
        <DataProvider boot={boot}>
          <IcuClientProvider client={client}>
            <RouterProvider router={router} />
          </IcuClientProvider>
        </DataProvider>
      </LocaleProvider>
    </PaletteProvider>,
  );
  await screen.findByRole("heading", { level: 1 });
  return { router, calls: fake.calls as readonly FakeCall[], ...view };
}
