import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocaleProvider } from "../i18n/LocaleProvider";
import { UpdateButton } from "./UpdateButton";
import { createUpdateStore, type UpdateHooks } from "./update-store";

function setup(options: { readonly update?: () => Promise<void> } = {}) {
  let hooks: UpdateHooks | undefined;
  const apply = vi.fn(async () => {});
  const store = createUpdateStore((h) => {
    hooks = h;
    return apply;
  });
  const update = options.update ?? (async () => {});
  store.start();
  hooks?.onRegisteredSW("/sw.js", { update } as unknown as ServiceWorkerRegistration);
  return { store, apply, hooks: hooks as UpdateHooks };
}

const renderButton = (store: ReturnType<typeof setup>["store"]) =>
  render(
    <LocaleProvider initial="it">
      <UpdateButton store={store} />
    </LocaleProvider>,
  );

afterEach(() => vi.useRealTimers());

describe("update store", () => {
  it("registers the service worker when started, once, and not when it is created", () => {
    const register = vi.fn(() => async () => {});
    const store = createUpdateStore(register);
    expect(register).not.toHaveBeenCalled();
    store.start();
    store.start();
    expect(register).toHaveBeenCalledTimes(1);
  });

  it("says it is up to date after a check with nothing new, then goes back to idle", async () => {
    vi.useFakeTimers();
    const { store } = setup();
    await store.check();
    expect(store.getSnapshot()).toBe("uptodate");
    await vi.advanceTimersByTimeAsync(3000);
    expect(store.getSnapshot()).toBe("idle");
  });

  it("becomes ready when a new version is waiting, and applying reloads", async () => {
    const { store, apply, hooks } = setup();
    hooks.onNeedRefresh();
    expect(store.getSnapshot()).toBe("ready");
    await store.apply();
    expect(apply).toHaveBeenCalledWith(true);
  });

  it("a check that finds the update ready ends in ready, not up to date", async () => {
    const setupWith = setup({ update: async () => {} });
    const { store, hooks } = setupWith;
    const pending = store.check();
    hooks.onNeedRefresh();
    await pending;
    expect(store.getSnapshot()).toBe("ready");
  });

  it("reports a failed check instead of staying silent", async () => {
    const { store } = setup({ update: async () => Promise.reject(new Error("offline")) });
    await store.check();
    expect(store.getSnapshot()).toBe("error");
  });
});

describe("UpdateButton", () => {
  it("is a quiet icon button until an update is waiting", async () => {
    const { store } = setup();
    renderButton(store);
    const button = screen.getByRole("button", { name: "Controlla aggiornamenti" });
    expect(button.textContent).toBe("");
  });

  it("expands to 'Aggiorna' when an update is waiting and applies it on tap", async () => {
    const { store, apply, hooks } = setup();
    renderButton(store);
    act(() => hooks.onNeedRefresh());
    const button = screen.getByRole("button", { name: "Aggiorna" });
    expect(button.textContent).toContain("Aggiorna");
    await userEvent.click(button);
    expect(apply).toHaveBeenCalledWith(true);
  });

  it("tells the user when there is nothing new", async () => {
    const { store } = setup();
    renderButton(store);
    await userEvent.click(screen.getByRole("button", { name: "Controlla aggiornamenti" }));
    expect(await screen.findByText("Sei aggiornato")).toBeTruthy();
  });
});
