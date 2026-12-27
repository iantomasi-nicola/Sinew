import { foodFromData, recipeFromData } from "@sinew/data";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTestRuntime } from "../../../test-support/runtime";
import { fakeAi, fakeEnv, openCapture, photo } from "../capture/test-support";
import { food, seedFood } from "../test-support";

/*
  Importing a recipe from a text, photos and a link, and checking it line by line. The AI, the camera and the pages are invented:
  no network, no key, no personal data.
*/

const PASTA = food({ name: "Pasta", per100: { kcal: 350, protein: 12, carbs: 72, fat: 1.5 } });
const TOMATO = food({ name: "Pomodoro pelato", per100: { kcal: 20, protein: 1, carbs: 3, fat: 0.2 } });
const TOMATO_PUREE = food({ name: "Pomodoro passato", per100: { kcal: 30, protein: 1, carbs: 5, fat: 0.2 } });

const ANSWER = JSON.stringify({
  title: { value: "Pasta al pomodoro", state: "read" },
  servings: { value: 2, state: "read" },
  timeMinutes: { value: 20, state: "read" },
  ingredients: [
    { text: "200 g di pasta", name: "pasta", amount: 200, unit: "g", state: "read" },
    { text: "1 cucchiaio di olio", name: "olio", amount: 15, unit: "ml", state: "estimated" },
    { text: "pomodoro", name: "pomodoro", amount: 300, unit: "g", state: "read" },
    { text: "basilico q.b.", name: "basilico", toTaste: true, state: "read" },
  ],
  steps: ["Cuoci la pasta.", "Condisci."],
  confidence: "high",
  reason: "testo chiaro",
});

const RECIPE = "Pasta al pomodoro per 2: 200 g di pasta, olio, pomodoro 300 g, basilico q.b. Cuoci e condisci.";

async function open(options: { ai?: ReturnType<typeof fakeAi>; env?: ReturnType<typeof fakeEnv>; foods?: readonly ReturnType<typeof food>[]; runtime?: Parameters<typeof createTestRuntime>[0] } = {}) {
  const test = await createTestRuntime(options.runtime);
  for (const f of options.foods ?? [PASTA, TOMATO, TOMATO_PUREE]) await seedFood(test, f);
  const ai = options.ai ?? fakeAi();
  if (options.ai === undefined) ai.script = [ANSWER];
  const opened = await openCapture("/recipes/import", test, { ai, ...(options.env === undefined ? {} : { env: options.env }) });
  await screen.findByRole("radiogroup", { name: "Da dove la prendo" });
  return { test, ...opened };
}

afterEach(() => vi.unstubAllGlobals());

/** The server function that reads pages, invented: the answer is what the test says, and the call is recorded. */
function fakeFunctions(answer: { readonly data?: unknown; readonly error?: { readonly message: string; readonly context?: unknown } }) {
  return { invoke: vi.fn(async () => ({ data: answer.data ?? null, error: answer.error ?? null })) };
}
const PAGE_REPLY = { kind: "schema", text: JSON.stringify({ name: "Torta finta", recipeYield: "8", recipeIngredient: ["200 g farina", "3 uova"], recipeInstructions: "Mescola." }), host: "ricette.example.com" };

describe("importing a recipe", () => {
  it("reads a pasted text, matches the foods you have, asks about the ambiguous one, and saves only when you say so", async () => {
    const user = userEvent.setup();
    const { test, ai } = await open();
    expect((screen.getByRole("button", { name: "Leggi la ricetta" }) as HTMLButtonElement).disabled).toBe(true);
    await user.type(screen.getByLabelText("Testo della ricetta"), RECIPE);
    await user.click(screen.getByRole("button", { name: "Leggi la ricetta" }));

    // The text went as data, with the fixed instructions; no picture.
    expect(await screen.findByText(/Risposta di gemini-test-001 in [\d,.]+ s/)).toBeTruthy();
    expect(ai.requests[0]?.text).toContain("Pasta al pomodoro per 2");
    expect(ai.requests[0]?.images).toEqual([]);
    expect((screen.getByLabelText("Nome") as HTMLInputElement).value).toBe("Pasta al pomodoro");
    expect((screen.getByLabelText("Porzioni") as HTMLInputElement).value).toBe("2");

    // «pomodoro» fits two foods: nothing is chosen for the person, and the button waits.
    const create = screen.getByRole("button", { name: "Crea la ricetta" }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);
    expect(screen.getByText(/Righe che aspettano la tua scelta dell'alimento: 1/)).toBeTruthy();
    expect(screen.getByText(/quantità stimata dall'AI/)).toBeTruthy();
    expect(screen.getByText(/q\.b\.: nessuna quantità/)).toBeTruthy();

    const row = screen.getByText("pomodoro", { selector: "span" }).closest("li") as HTMLElement;
    await user.selectOptions(within(row).getByLabelText("Alimento"), `food:${TOMATO.id}`);
    await waitFor(() => expect((screen.getByRole("button", { name: "Crea la ricetta" }) as HTMLButtonElement).disabled).toBe(false));

    // Nothing has been saved yet.
    expect(await test.store.list("recipes")).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "Crea la ricetta" }));
    await waitFor(async () => expect(await test.store.list("recipes")).toHaveLength(1));

    const saved = recipeFromData((await test.store.list("recipes"))[0]?.data);
    if (!saved.ok) throw new Error("recipe not saved");
    expect(saved.value.name).toBe("Pasta al pomodoro");
    expect(saved.value.servings).toBe(2);
    expect(saved.value.method).toBe("Cuoci la pasta.\nCondisci.");
    expect(saved.value.ingredients).toHaveLength(3);
    expect(saved.value.ingredients.map((i) => i.foodId)).toContain(PASTA.id);
    expect(saved.value.ingredients.map((i) => i.foodId)).toContain(TOMATO.id);

    // The oil is a NEW food with no values: unknown, never zero, and an estimate nobody confirmed.
    const foods = (await test.store.list("foods")).map((r) => foodFromData(r.data)).flatMap((f) => (f.ok ? [f.value] : []));
    expect(foods).toHaveLength(4);
    const oil = foods.find((f) => f.name.toLowerCase() === "olio");
    expect(oil?.per100.kcal).toBeNull();
    expect(oil?.confirmed).toBe(false);
    expect(oil?.source).toBe("ai-estimate");
  });

  it("lets you leave a line out and turns a quantity you type into the line's value", async () => {
    const user = userEvent.setup();
    await open({ foods: [PASTA] });
    await user.type(screen.getByLabelText("Testo della ricetta"), RECIPE);
    await user.click(screen.getByRole("button", { name: "Leggi la ricetta" }));
    await screen.findByText(/Risposta di/);
    // With only one pasta in the store «pomodoro» has no food: it proposes a new one, and the person unticks it.
    expect(screen.getAllByText("Nuovo, senza valori").length).toBeGreaterThan(0);
    const row = screen.getByText("pomodoro", { selector: "span" }).closest("li") as HTMLElement;
    await user.click(within(row).getByRole("switch", { name: "Includi" }));
    expect(within(row).queryByLabelText("Alimento")).toBeNull();
    expect((screen.getByRole("button", { name: "Crea la ricetta" }) as HTMLButtonElement).disabled).toBe(false);
    const pasta = screen.getByText("200 g di pasta", { selector: "span" }).closest("li") as HTMLElement;
    const amount = within(pasta).getByLabelText("Quantità");
    await user.clear(amount);
    await user.type(amount, "250");
    expect((within(pasta).getByLabelText("Quantità") as HTMLInputElement).value).toBe("250");
  });

  it("lets you correct the method and the time on the review; what you typed is what is saved (SNW-863)", async () => {
    const user = userEvent.setup();
    const { test } = await open({ foods: [PASTA, TOMATO] });
    await user.type(screen.getByLabelText("Testo della ricetta"), RECIPE);
    await user.click(screen.getByRole("button", { name: "Leggi la ricetta" }));
    await screen.findByText(/Risposta di/);
    const row = screen.getByText("pomodoro", { selector: "span" }).closest("li") as HTMLElement;
    await user.selectOptions(within(row).getByLabelText("Alimento"), `food:${TOMATO.id}`);
    await user.click(screen.getByText("Procedimento e tempo"));
    expect((screen.getByLabelText("Procedimento") as HTMLTextAreaElement).value).toBe("Cuoci la pasta.\nCondisci.");
    expect((screen.getByLabelText("Tempo (minuti)") as HTMLInputElement).value).toBe("20");
    await user.clear(screen.getByLabelText("Procedimento"));
    await user.type(screen.getByLabelText("Procedimento"), "Scola.{Enter}Servi.");
    await user.clear(screen.getByLabelText("Tempo (minuti)"));
    await user.type(screen.getByLabelText("Tempo (minuti)"), "35");
    await user.click(screen.getByRole("button", { name: "Crea la ricetta" }));
    await waitFor(async () => expect(await test.store.list("recipes")).toHaveLength(1));
    const saved = recipeFromData((await test.store.list("recipes"))[0]?.data);
    if (!saved.ok) throw new Error("recipe not saved");
    expect(saved.value.method).toBe("Scola.\nServi.");
    expect(saved.value.timeMinutes).toBe(35);
  });

  it("completes a new food with the AI without leaving the review; the values are saved as an unconfirmed estimate (SNW-861)", async () => {
    const user = userEvent.setup();
    const ai = fakeAi();
    ai.script = [ANSWER, JSON.stringify({ kcal: 120, protein: 6.5, carbs: 20, fat: 1.2, corrections: {}, confidence: "medium", reason: "olio" })];
    const { test } = await open({ ai, foods: [PASTA] });
    await user.type(screen.getByLabelText("Testo della ricetta"), RECIPE);
    await user.click(screen.getByRole("button", { name: "Leggi la ricetta" }));
    await screen.findByText(/Risposta di/);
    const tomato = screen.getByText("pomodoro", { selector: "span" }).closest("li") as HTMLElement;
    await user.click(within(tomato).getByRole("switch", { name: "Includi" }));

    const row = screen.getByText("1 cucchiaio di olio", { selector: "span" }).closest("li") as HTMLElement;
    await user.click(within(row).getByRole("button", { name: "Compila con AI" }));
    const sheet = within(await screen.findByRole("dialog", { name: "Compila con AI" }));
    // The ingredient's name goes as the food's name; the price is not asked here (a new food of an import has none).
    expect(sheet.getByText("olio")).toBeTruthy();
    expect(sheet.queryByRole("switch", { name: "Stima il prezzo" })).toBeNull();
    await user.click(sheet.getByRole("button", { name: "Genera con IA Gemini (stima)" }));
    await sheet.findByRole("button", { name: "Applica" });
    await user.click(sheet.getByRole("button", { name: "Applica" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(within(row).getByText("Valori proposti, da verificare")).toBeTruthy();
    expect(within(row).queryByText("Nuovo, senza valori")).toBeNull();
    // Still on the review, and nothing was saved yet.
    expect(await test.store.list("recipes")).toHaveLength(0);

    await user.click(screen.getByRole("button", { name: "Crea la ricetta" }));
    await waitFor(async () => expect(await test.store.list("recipes")).toHaveLength(1));
    const foods = (await test.store.list("foods")).map((r) => foodFromData(r.data)).flatMap((f) => (f.ok ? [f.value] : []));
    const oil = foods.find((f) => f.name.toLowerCase() === "olio");
    expect(oil?.per100.kcal).toBe(120);
    expect(oil?.per100.fibre).toBeNull();
    expect(oil?.confirmed).toBe(false);
    expect(oil?.source).toBe("ai-estimate");
  });

  it("without a key says so and does not ask", async () => {
    const ai = fakeAi({ key: false });
    await open({ ai });
    expect(await screen.findByText("Serve una chiave AI")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Aggiungi la chiave" })).toBeTruthy();
    expect(ai.requests).toHaveLength(0);
  });

  it("reports an overloaded service with a retry, and a stop with its own message", async () => {
    const user = userEvent.setup();
    const ai = fakeAi();
    ai.script = [{ kind: "server", status: 503, message: "x" }];
    await open({ ai });
    await user.type(screen.getByLabelText("Testo della ricetta"), RECIPE);
    await user.click(screen.getByRole("button", { name: "Leggi la ricetta" }));
    expect(await screen.findByText("Non sono riuscito a leggere la ricetta")).toBeTruthy();
    expect(screen.getByText(/sovraccarico o non risponde/)).toBeTruthy();
    ai.script = [ANSWER];
    await user.click(screen.getByRole("button", { name: "Riprova" }));
    expect(await screen.findByText(/Risposta di/)).toBeTruthy();
  });

  it("sends the photos (several) to the AI and opens the review", async () => {
    const user = userEvent.setup();
    const env = fakeEnv();
    env.photos.set("a.jpg", photo("p1"));
    env.photos.set("b.jpg", photo("p2"));
    const { ai } = await open({ env });
    await user.click(screen.getByRole("radio", { name: "Foto" }));
    expect((screen.getByRole("button", { name: "Leggi le foto" }) as HTMLButtonElement).disabled).toBe(true);
    await user.upload(screen.getByTestId("recipe-gallery"), [new File(["x"], "a.jpg", { type: "image/jpeg" }), new File(["x"], "b.jpg", { type: "image/jpeg" })]);
    expect(await screen.findByText("2 foto")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Leggi le foto" }));
    expect(await screen.findByText(/Risposta di/)).toBeTruthy();
    expect(ai.requests[0]?.images).toHaveLength(2);
    expect(ai.requests[0]?.text).toContain('"source":"photo"');
  });

  it("reads a link through the server function and sends the AI only what it found, not the address", async () => {
    const user = userEvent.setup();
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    const functions = fakeFunctions({ data: PAGE_REPLY });
    const { ai } = await open({ runtime: { signedIn: true, functions } });
    await user.click(screen.getByRole("radio", { name: "Link" }));
    await user.type(screen.getByLabelText("Indirizzo della pagina"), "https://ricette.example.com/torta?utm_source=x");
    await user.click(screen.getByRole("button", { name: "Leggi la pagina" }));
    expect(await screen.findByText(/Risposta di/)).toBeTruthy();
    expect(functions.invoke).toHaveBeenCalledWith("recipe-import", expect.objectContaining({ body: { url: "https://ricette.example.com/torta" } }));
    // The page is no longer fetched by the browser at all.
    expect(fetcher).not.toHaveBeenCalled();
    expect(ai.requests[0]?.text).toContain("Torta finta");
    expect(ai.requests[0]?.text).toContain("200 g farina");
    expect(ai.requests[0]?.text).not.toContain("ricette.example.com");
    expect(screen.getByText(/ricette\.example\.com/)).toBeTruthy();
  });

  it("says why when the server cannot read the page, and offers to paste the text", async () => {
    const user = userEvent.setup();
    const functions = fakeFunctions({ error: { message: "non-2xx", context: new Response(JSON.stringify({ error: "forbidden-host" }), { status: 400 }) } });
    const { ai } = await open({ runtime: { signedIn: true, functions } });
    await user.click(screen.getByRole("radio", { name: "Link" }));
    await user.type(screen.getByLabelText("Indirizzo della pagina"), "ricette.example.com/torta");
    await user.click(screen.getByRole("button", { name: "Leggi la pagina" }));
    expect(await screen.findByText(/non è una pagina pubblica che posso leggere/)).toBeTruthy();
    expect(ai.requests).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "Incolla il testo" }));
    expect(screen.getByLabelText("Testo della ricetta")).toBeTruthy();
  });

  it("without an account, or on a copy that is local only, it says so and does not call anything", async () => {
    const user = userEvent.setup();
    for (const [runtime, words] of [[{ signedIn: false }, /devi accedere all'account/], [{ configured: false }, /funziona solo su questo dispositivo/]] as const) {
      const functions = fakeFunctions({ data: PAGE_REPLY });
      const { ai, unmount } = await open({ runtime: { ...runtime, functions } });
      await user.click(screen.getByRole("radio", { name: "Link" }));
      await user.type(screen.getByLabelText("Indirizzo della pagina"), "https://ricette.example.com/torta");
      await user.click(screen.getByRole("button", { name: "Leggi la pagina" }));
      expect(await screen.findByText(words)).toBeTruthy();
      expect(functions.invoke).not.toHaveBeenCalled();
      expect(ai.requests).toHaveLength(0);
      unmount();
    }
  });

  it("offline it says so without calling the function; a lost connection during the call is told as such", async () => {
    const user = userEvent.setup();
    const functions = fakeFunctions({ data: PAGE_REPLY });
    const env = fakeEnv();
    env.isOnline = () => false;
    await open({ env, runtime: { signedIn: true, functions } });
    await user.click(screen.getByRole("radio", { name: "Link" }));
    await user.type(screen.getByLabelText("Indirizzo della pagina"), "https://ricette.example.com/torta");
    await user.click(screen.getByRole("button", { name: "Leggi la pagina" }));
    expect(await screen.findByText(/Sei offline/)).toBeTruthy();
    expect(functions.invoke).not.toHaveBeenCalled();
  });

  it("a lost connection during the call says the service cannot be reached", async () => {
    const user = userEvent.setup();
    const functions = fakeFunctions({ error: { message: "Failed to send a request to the Edge Function" } });
    await open({ runtime: { signedIn: true, functions } });
    await user.click(screen.getByRole("radio", { name: "Link" }));
    await user.type(screen.getByLabelText("Indirizzo della pagina"), "https://ricette.example.com/torta");
    await user.click(screen.getByRole("button", { name: "Leggi la pagina" }));
    expect(await screen.findByText(/Non riesco a raggiungere il servizio/)).toBeTruthy();
  });

  it("refuses an address that is not a public web page without calling the server", async () => {
    const user = userEvent.setup();
    const functions = fakeFunctions({ data: PAGE_REPLY });
    await open({ runtime: { signedIn: true, functions } });
    await user.click(screen.getByRole("radio", { name: "Link" }));
    await user.type(screen.getByLabelText("Indirizzo della pagina"), "http://192.168.1.5/ricetta");
    await user.click(screen.getByRole("button", { name: "Leggi la pagina" }));
    expect(await screen.findByText(/non indirizzi numerici/)).toBeTruthy();
    expect(functions.invoke).not.toHaveBeenCalled();
  });

  it("opening the review by its address alone says there is nothing to check", async () => {
    const test = await createTestRuntime();
    await openCapture("/recipes/import/review", test);
    expect(await screen.findByText("Niente da controllare")).toBeTruthy();
  });
});
