import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { violations } from "../test-support/axe";
import { ActionBar, Button, Card, Disclosure, Facts, GapList, IconButton, List, ListItem, Metric, MetricGrid, PageHeader, Section, SegmentedControl, Snackbar } from "../index";

describe("PageHeader", () => {
  it("has one level-1 title, the subtitle, the up link and the action in a fixed order", () => {
    render(<PageHeader title="Dispensa" subtitle="Cosa c'è in casa" back={<a href="/">Oggi</a>} action={<Button variant="tonal">Aggiungi</Button>} />);
    const header = screen.getByRole("banner");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Dispensa");
    const order = [...header.querySelectorAll("a, h1, p, button")].map((el) => el.tagName);
    expect(order).toEqual(["A", "H1", "P", "BUTTON"]);
  });
});

describe("ActionBar", () => {
  it("keeps the same order whatever the order of the props: tertiary, secondary, primary, and the removal last for the keyboard", () => {
    render(<ActionBar label="Azioni" primary={<Button>Salva</Button>} destructive={<Button variant="danger">Elimina</Button>} secondary={<Button variant="tonal">Duplica</Button>} tertiary={<Button variant="text">Annulla</Button>} />);
    const names = within(screen.getByRole("group", { name: "Azioni" })).getAllByRole("button").map((b) => b.textContent);
    expect(names).toEqual(["Annulla", "Duplica", "Salva", "Elimina"]);
  });
  it("is reachable with Tab in the visual order", async () => {
    render(<ActionBar primary={<Button>Salva</Button>} tertiary={<Button variant="text">Annulla</Button>} />);
    await userEvent.tab();
    expect(document.activeElement?.textContent).toBe("Annulla");
    await userEvent.tab();
    expect(document.activeElement?.textContent).toBe("Salva");
  });
});

describe("Button", () => {
  it("keeps an icon out of the accessible name", () => {
    render(<Button icon={<svg />}>Aggiungi</Button>);
    expect(screen.getByRole("button", { name: "Aggiungi" })).toBeTruthy();
  });

  it("an icon button is named by its label and fires from the keyboard", async () => {
    const onClick = vi.fn();
    render(<IconButton label="Comprato" onClick={onClick}><svg /></IconButton>);
    screen.getByRole("button", { name: "Comprato" }).focus();
    await userEvent.keyboard("{Enter}");
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe("Disclosure", () => {
  it("starts closed, and open when told the section already holds something", () => {
    const { container } = render(
      <>
        <Disclosure title="Chiuso">a</Disclosure>
        <Disclosure title="Aperto" open>
          b
        </Disclosure>
      </>,
    );
    const [closed, opened] = Array.from(container.querySelectorAll("details"));
    expect(closed?.open).toBe(false);
    expect(opened?.open).toBe(true);
  });
});

describe("SegmentedControl", () => {
  function Harness({ onChange }: { readonly onChange: (v: string) => void }) {
    const [value, setValue] = useState<"7" | "30" | "90">("30");
    return (
      <SegmentedControl
        label="Periodo"
        value={value}
        options={[{ value: "7", label: "7 giorni" }, { value: "30", label: "30 giorni" }, { value: "90", label: "90 giorni" }]}
        onChange={(v) => {
          setValue(v);
          onChange(v);
        }}
      />
    );
  }

  it("shows a colour dot before the label of a choice with a swatch; the radio is still named by its label alone", () => {
    render(<SegmentedControl label="Palette" value="a" options={[{ value: "a", label: "Foresta", swatch: "#2f9e6a" }, { value: "b", label: "Minimal" }]} onChange={() => undefined} />);
    const radio = screen.getByRole("radio", { name: "Foresta" });
    const dot = radio.closest("label")?.querySelector("[aria-hidden=true]") as HTMLElement | null;
    expect(dot).not.toBeNull();
    expect(dot?.style.getPropertyValue("--swatch")).toBe("#2f9e6a");
    expect(screen.getByRole("radio", { name: "Minimal" }).closest("label")?.querySelector("[aria-hidden=true]")).toBeNull();
  });

  it("is one radio group: the checked segment is exposed and clicks change it", async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const group = screen.getByRole("radiogroup", { name: "Periodo" });
    expect(within(group).getByRole("radio", { name: "30 giorni" })).toHaveProperty("checked", true);
    await userEvent.click(screen.getByRole("radio", { name: "7 giorni" }));
    expect(onChange).toHaveBeenLastCalledWith("7");
    expect(screen.getByRole("radio", { name: "7 giorni" })).toHaveProperty("checked", true);
  });

  it("can fill the width in equal columns without changing what it exposes", () => {
    render(<SegmentedControl layout="fill" label="Pasto" value="lunch" options={[{ value: "breakfast", label: "Colazione" }, { value: "lunch", label: "Pranzo" }]} onChange={() => undefined} />);
    const group = screen.getByRole("radiogroup", { name: "Pasto" });
    expect(within(group).getAllByRole("radio")).toHaveLength(2);
    expect(within(group).getByRole("radio", { name: "Pranzo" })).toHaveProperty("checked", true);
  });

  it("is one Tab stop that lands on the checked segment, and Space chooses (arrows are the browser's own radio behaviour)", async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole("radio", { name: "30 giorni" }));
    screen.getByRole("radio", { name: "90 giorni" }).focus();
    await userEvent.keyboard(" ");
    expect(onChange).toHaveBeenLastCalledWith("90");
  });
});

describe("List", () => {
  it("lays every row out in the same slots: text, value, action", () => {
    render(
      <List label="Spesa">
        <ListItem title="Uova" description="1 confezione" value="1,80 €" valueNote="stima" action={<IconButton label="Comprato"><svg /></IconButton>} />
        <ListItem title="Pasta" value="1,20 €" />
      </List>,
    );
    const rows = within(screen.getByRole("list", { name: "Spesa" })).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(within(rows[0] as HTMLElement).getByText("1,80 €")).toBeTruthy();
    expect(within(rows[0] as HTMLElement).getByRole("button", { name: "Comprato" })).toBeTruthy();
  });

  it("a link in the title stays a link and the action stays its own target", async () => {
    const onClick = vi.fn();
    render(
      <List>
        <ListItem title={<a href="#pasta">Pasta</a>} action={<Button variant="text" onClick={onClick}>Annulla</Button>} />
      </List>,
    );
    expect(screen.getByRole("link", { name: "Pasta" }).getAttribute("href")).toBe("#pasta");
    await userEvent.click(screen.getByRole("button", { name: "Annulla" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("a button in the title makes the row one tap target, and a large row is marked as such", async () => {
    const onClick = vi.fn();
    render(
      <List label="Corsia">
        <ListItem large title={<button type="button" aria-pressed="false" onClick={onClick}>Pasta</button>} value="2 conf." />
      </List>,
    );
    const row = within(screen.getByRole("list", { name: "Corsia" })).getByRole("listitem");
    expect(row.className).toContain("large");
    await userEvent.click(screen.getByRole("button", { name: "Pasta" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe("Metric", () => {
  it("shows a dash, never a zero, when the value is missing", () => {
    render(<Metric label="Peso" value={null} unit="kg" />);
    expect(screen.getByText("–")).toBeTruthy();
    expect(screen.queryByText("kg")).toBeNull();
  });

  it("puts the unit after the value", () => {
    render(<Metric label="Peso" value="72,1" unit="kg" size="display" />);
    expect(screen.getByText("72,1").textContent).toBe("72,1 kg");
  });
});

describe("Disclosure", () => {
  it("starts closed, is a native disclosure (keyboard comes with it) and opens on demand", async () => {
    render(<Disclosure title="Comprati oggi" meta="2"><p>Uova</p></Disclosure>);
    const details = document.querySelector("details");
    expect(details?.open).toBe(false);
    const summary = document.querySelector("summary") as HTMLElement;
    expect(summary.textContent).toBe("Comprati oggi2");
    await userEvent.click(summary);
    expect(details?.open).toBe(true);
  });
});

describe("Snackbar", () => {
  it("is a polite status for a result and an alert for a failure", () => {
    render(
      <>
        <Snackbar action={<Button variant="text">Annulla</Button>}>Comprato</Snackbar>
        <Snackbar error>Non salvato</Snackbar>
      </>,
    );
    expect(screen.getByRole("status").textContent).toContain("Comprato");
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Non salvato");
    // The failure carries a sign as well as the colour, and the sign is not read out.
    expect(alert.querySelector('[aria-hidden="true"]')?.textContent).toBe("!");
  });
});

describe("accessibility of the patterns (axe)", () => {
  it("a screen built only from the patterns has no structural violations", async () => {
    const { container } = render(
      <main>
        <PageHeader title="Spesa" subtitle="Per i prossimi giorni" action={<Button variant="tonal">Aggiungi</Button>} />
        <SegmentedControl label="Giorni" value="7" options={[{ value: "3", label: "3" }, { value: "7", label: "7" }]} onChange={() => undefined} />
        <Card>
          <Metric label="Totale" value="4,50" unit="€" size="display" note="prezzi registrati" />
        </Card>
        <MetricGrid label="Medie">
          <Metric label="Proteine" value="142" unit="g" />
          <Metric label="Grassi" value="74" unit="g" />
        </MetricGrid>
        <Section title="Dispensa" meta="2">
          <List>
            <ListItem title="Pasta" description="1 confezione" value="1,20 €" action={<IconButton label="Comprato"><svg /></IconButton>} />
          </List>
        </Section>
        <Facts items={[{ label: "Ultima sincronizzazione", value: "oggi" }]} />
        <Disclosure title="Già coperti" meta="1"><p>Riso</p></Disclosure>
        <ActionBar sticky primary={<Button>Salva</Button>} destructive={<Button variant="danger">Elimina</Button>} />
        <Snackbar>Salvato</Snackbar>
      </main>,
    );
    expect(await violations(container)).toEqual([]);
  });
});

describe("GapList", () => {
  it("lists what is missing, one row per gap with the place that fills it, and counts them in the heading", async () => {
    const { container } = render(
      <main>
        <GapList
          title="Ancora vuoto"
          items={[
            { id: "/meals", title: <a href="/meals">Alimentazione</a>, lines: ["Nessun pasto", "Registra un pasto"] },
            { id: "/checkin", title: <a href="/checkin">Corpo</a>, lines: ["Nessuna pesata"] },
          ]}
        />
      </main>,
    );
    expect(screen.getByRole("heading", { name: "Ancora vuoto" })).toBeTruthy();
    const list = screen.getByRole("list", { name: "Ancora vuoto" });
    expect(within(list).getAllByRole("link").map((a) => a.textContent)).toEqual(["Alimentazione", "Corpo"]);
    expect(screen.getByText("2")).toBeTruthy();
    expect(await violations(container)).toEqual([]);
  });
  it("renders nothing when there is nothing to complete", () => {
    const { container } = render(<GapList title="Ancora vuoto" items={[]} />);
    expect(container.textContent).toBe("");
  });
});

describe("Metric that changes on screen", () => {
  it("settles only when the value changes, never when the page opens", () => {
    const { container, rerender } = render(<Metric label="Peso" value="72,1" unit="kg" />);
    const value = (): string => container.querySelector("dd span span")?.className ?? "";
    expect(value()).not.toContain("changed");
    rerender(<Metric label="Peso" value="72,1" unit="kg" />);
    expect(value()).not.toContain("changed");
    rerender(<Metric label="Peso" value="72,4" unit="kg" />);
    expect(value()).toContain("changed");
  });

  it("a running clock never settles: it would fade at every second", () => {
    const { container, rerender } = render(<Metric ticking label="Rimanente" value="1:30" />);
    rerender(<Metric ticking label="Rimanente" value="1:29" />);
    expect(container.textContent).toContain("1:29");
    expect(container.querySelector("[class*='changed']")).toBeNull();
  });
});
