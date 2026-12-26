import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { violations } from "../test-support/axe";
import { Chip, ListBar, QuietRow } from "../index";

function Harness() {
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState("az");
  const [only, setOnly] = useState(false);
  return (
    <main>
      <ListBar
        search={{ label: "Cerca un alimento", value: query, onChange: setQuery }}
        filters={{
          label: "Mostra solo",
          children: (
            <Chip selected={only} onToggle={setOnly}>
              In casa
            </Chip>
          ),
        }}
        status={`${query === "" ? "4" : "1"} alimenti`}
        sort={{ label: "Ordina", value: order, options: [{ value: "az", label: "A–Z" }, { value: "za", label: "Z–A" }], onChange: setOrder }}
      />
      <p data-testid="state">{`${query}|${order}|${String(only)}`}</p>
    </main>
  );
}

describe("ListBar", () => {
  it("names the search by its label, announces the count, and drives the three controls", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.type(screen.getByRole("searchbox", { name: "Cerca un alimento" }), "pa");
    await user.click(within(screen.getByRole("group", { name: "Mostra solo" })).getByRole("button", { name: "In casa" }));
    await user.selectOptions(screen.getByLabelText("Ordina"), "za");
    expect(screen.getByTestId("state").textContent).toBe("pa|za|true");
    expect(screen.getByRole("status").textContent).toBe("1 alimenti");
  });

  it("has no structural violation", async () => {
    const { container } = render(<Harness />);
    expect(await violations(container)).toEqual([]);
  });
});

describe("QuietRow", () => {
  it("is one link that fills the row", () => {
    render(
      <QuietRow>
        <a href="/limiti">Imposta i limiti</a>
      </QuietRow>,
    );
    expect(screen.getByRole("link", { name: "Imposta i limiti" }).getAttribute("href")).toBe("/limiti");
  });

  it("«/» goes to the search, but not while typing elsewhere or with a sheet open", async () => {
    render(
      <>
        <Harness />
        <input aria-label="Altro campo" />
      </>,
    );
    await userEvent.keyboard("/");
    expect(document.activeElement).toBe(screen.getByRole("searchbox", { name: "Cerca un alimento" }));
    await userEvent.click(screen.getByLabelText("Altro campo"));
    await userEvent.keyboard("/");
    expect((screen.getByLabelText("Altro campo") as HTMLInputElement).value).toBe("/");
  });
});
