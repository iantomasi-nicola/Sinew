import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createTestRuntime } from "../../../test-support/runtime";
import { emptyForm } from "../lib/food-form";
import { fakeAi, fakeEnv, openCapture, photo, type FakeAi, type FakeEnv } from "./test-support";

/*
  The three modes of the photo screen (bar code, label, product) and the wait for the AI: the hedged pair of pinned models,
  the overloaded message, the answer's model and time. The pictures and the answers are invented.
*/

const file = (name: string): File => new File(["x"], name, { type: "image/jpeg" });
const CODE = "8001234567897";
const ANSWER = JSON.stringify({
  visibility: { nutritionTable: "full", barcode: "unreadable", front: "visible" },
  name: { value: "Biscotti Frollini", state: "read" },
  basis: { value: "g", state: "read" },
  per100: { kcal: { value: 452, state: "read" }, protein: { value: 7.1, state: "read" } },
  confidence: "high",
});

const entry = () => ({ entry: { from: "/foods/new", id: null, form: emptyForm() } });

async function openPhoto(options: { env?: FakeEnv; ai?: FakeAi; state?: unknown } = {}) {
  const env = options.env ?? fakeEnv();
  const ai = options.ai ?? fakeAi();
  const opened = await openCapture("/foods/photo", await createTestRuntime(), { env, ai, state: options.state ?? entry() });
  await screen.findByRole("button", { name: "Dalla galleria" });
  return { ...opened, env, ai };
}

describe("the three modes of the photo screen", () => {
  it("starts on the bar code, says in one sentence what each mode is for, and changes the help with the choice", async () => {
    const user = userEvent.setup();
    await openPhoto();
    const group = await screen.findByRole("radiogroup", { name: "Cosa stai fotografando" });
    expect(within(group).getAllByRole("radio").map((r) => (r as HTMLInputElement).labels?.[0]?.textContent)).toEqual(["Codice a barre", "Etichetta", "Prodotto"]);
    expect((within(group).getByRole("radio", { name: "Codice a barre" }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText(/Inquadra il codice a barre: lo leggo da solo/)).toBeTruthy();
    await user.click(within(group).getByRole("radio", { name: "Etichetta" }));
    expect(screen.getByText(/Fotografa la tabella dei valori nutrizionali/)).toBeTruthy();
    await user.click(within(group).getByRole("radio", { name: "Prodotto" }));
    expect(screen.getByText(/Fotografa il fronte della confezione/)).toBeTruthy();
  });

  it("opens on the label when the editor's «Photo of the label» button sent the person here", async () => {
    await openPhoto({ state: { ...entry(), mode: "label" } });
    expect(((await screen.findByRole("radio", { name: "Etichetta" })) as HTMLInputElement).checked).toBe(true);
  });

  it("keeps the shutter and the gallery side by side, and the typed code only in the bar code mode", async () => {
    const user = userEvent.setup();
    await openPhoto();
    const shutter = await screen.findByRole("button", { name: "Scatta" });
    const gallery = screen.getByRole("button", { name: "Dalla galleria" });
    expect(shutter.parentElement).toBe(gallery.parentElement);
    expect(screen.getByLabelText("Scrivi il codice")).toBeTruthy();
    await user.click(screen.getByRole("radio", { name: "Etichetta" }));
    expect(screen.queryByLabelText("Scrivi il codice")).toBeNull();
  });

  it("types a code inside the photo screen: a wrong check digit is explained, a valid one (leading zero kept) is looked up on Open Food Facts", async () => {
    const user = userEvent.setup();
    const { off } = await openPhoto();
    const typed = await screen.findByLabelText("Scrivi il codice");
    // Nothing to search yet: no disabled bar floating over the field.
    expect(screen.queryByRole("button", { name: "Cerca il codice" })).toBeNull();
    await user.type(typed, "8001234567890");
    await user.click(screen.getByRole("button", { name: "Cerca il codice" }));
    expect(screen.getByText(/L'ultima cifra non torna/)).toBeTruthy();
    expect(off.calls).toHaveLength(0);
    await user.clear(typed);
    await user.type(typed, CODE);
    await user.click(screen.getByRole("button", { name: "Cerca il codice" }));
    expect(await screen.findByText("Open Food Facts non conosce questo codice")).toBeTruthy();
    expect(off.calls[0]).toBe(`product:${CODE}`);
  });

  it("mixes photos: each thumbnail says what it is, and the one main button follows what is there", async () => {
    const user = userEvent.setup();
    const ai = fakeAi();
    ai.script = [ANSWER];
    const { env } = await openPhoto({ ai });
    env.photos.set("c.jpg", photo("p1"));
    env.photos.set("f.jpg", photo("p2"));
    env.photos.set("l.jpg", photo("p3"));
    await user.upload(screen.getByTestId("photo-gallery"), file("c.jpg"));
    expect(await screen.findByText(/Non trovo un codice a barre in queste foto/)).toBeTruthy();
    await user.click(screen.getByRole("radio", { name: "Prodotto" }));
    await user.upload(screen.getByTestId("photo-gallery"), file("f.jpg"));
    await screen.findByText("2 foto pronte");
    expect(screen.getByRole("button", { name: "Riconosci il prodotto" })).toBeTruthy();
    await user.click(screen.getByRole("radio", { name: "Etichetta" }));
    await user.upload(screen.getByTestId("photo-gallery"), file("l.jpg"));
    await screen.findByText("3 foto pronte");
    const rows = screen.getAllByRole("listitem").filter((row) => row.querySelector("img") !== null);
    expect(rows.map((row) => (within(row).getByRole("combobox") as HTMLSelectElement).selectedOptions[0]?.textContent)).toEqual(["Codice a barre", "Prodotto", "Etichetta"]);
    expect(screen.getAllByRole("button", { name: /^(Cerca il codice|Leggi l'etichetta|Riconosci il prodotto)$/ })).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Leggi l'etichetta" }));
    await screen.findByRole("heading", { name: "Controlla cosa ho letto" });
    expect(ai.requests[0]?.text).toContain('"photoKinds":["barcode","product","label"]');
  });

  it("in product mode the question says the photo is the front of the pack", async () => {
    const user = userEvent.setup();
    const ai = fakeAi();
    ai.script = [ANSWER];
    const { env } = await openPhoto({ ai });
    await user.click(screen.getByRole("radio", { name: "Prodotto" }));
    env.photos.set("f.jpg", photo("p1"));
    await user.upload(screen.getByTestId("photo-gallery"), file("f.jpg"));
    await user.click(await screen.findByRole("button", { name: "Riconosci il prodotto" }));
    await screen.findByRole("heading", { name: "Controlla cosa ho letto" });
    expect(ai.requests[0]?.text).toContain("FRONT of the product");
  });
});

describe("the wait for the AI", () => {
  async function readOnePhoto(ai: FakeAi) {
    const user = userEvent.setup();
    const opened = await openPhoto({ ai });
    await user.click(screen.getByRole("radio", { name: "Etichetta" }));
    opened.env.photos.set("a.jpg", photo("p1"));
    await user.upload(screen.getByTestId("photo-gallery"), file("a.jpg"));
    await user.click(await screen.findByRole("button", { name: "Leggi l'etichetta" }));
    return { ...opened, user };
  }

  it("hands over to the other model when the first is overloaded, and says who answered and how fast", async () => {
    const ai = fakeAi();
    ai.script = [{ kind: "server", status: 503, message: "x" }, ANSWER];
    await readOnePhoto(ai);
    await screen.findByRole("heading", { name: "Controlla cosa ho letto" });
    expect(ai.requests).toHaveLength(2);
    expect(screen.getByText(/^Risposta di gemini-test-001 in \d+(,\d)? s$/)).toBeTruthy();
  });

  it("when both models fail it never hangs: it says the AI is overloaded and offers to retry or to enter the values by hand", async () => {
    const ai = fakeAi();
    ai.script = [{ kind: "server", status: 503, message: "x" }];
    const { user, router } = await readOnePhoto(ai);
    expect(await screen.findByText(/L'AI è sovraccarica o non risponde/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Riprova" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Inserisci a mano" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/foods/new"));
  });

  it("asks the pinned fast model with little thinking and a short answer", async () => {
    const ai = fakeAi();
    ai.script = [ANSWER];
    await readOnePhoto(ai);
    await screen.findByRole("heading", { name: "Controlla cosa ho letto" });
    expect(ai.requests[0]?.thinkingLevel).toBe("low");
    expect(ai.requests[0]?.maxOutputTokens).toBe(2048);
  });
});
