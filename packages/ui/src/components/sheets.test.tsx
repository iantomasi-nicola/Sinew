import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { IsoDate } from "@sinew/domain";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { violations } from "../test-support/axe";
import { ActionBar, Badge, Button, Callout, ConfirmAction, DayStrip, Facts, parseTime, Sheet, TimeField, type DayStripFormat } from "../index";

const FORMAT: DayStripFormat = {
  dayLabel: (day) => `${day.slice(8)} nov`,
  weekday: () => "g",
  dayNumber: (day) => String(Number(day.slice(8))),
  range: (from, to) => `${Number(from.slice(8))} nov – ${Number(to.slice(8))} nov`,
  previous: "Settimana precedente",
  next: "Settimana successiva",
  here: "qui",
};

describe("Sheet", () => {
  it("puts the first text field in focus at opening only when asked and the pointer is a fine one", () => {
    const original = window.matchMedia;
    const fine = (matches: boolean): void => {
      window.matchMedia = ((query: string) => ({ matches: matches && query === "(pointer: fine)", media: query })) as typeof window.matchMedia;
    };
    fine(true);
    const first = render(
      <Sheet title="Aggiungi" closeLabel="Chiudi" onClose={() => undefined} focusField>
        <input aria-label="Nome" />
      </Sheet>,
    );
    expect(document.activeElement).toBe(screen.getByLabelText("Nome"));
    first.unmount();
    // Touch: the keyboard would rise over the sheet before the person chose to type.
    fine(false);
    const second = render(
      <Sheet title="Aggiungi" closeLabel="Chiudi" onClose={() => undefined} focusField>
        <input aria-label="Nome" />
      </Sheet>,
    );
    expect(document.activeElement).not.toBe(screen.getByLabelText("Nome"));
    second.unmount();
    window.matchMedia = original;
  });

  it("has a title, a close button, the body and the actions, and the sheet is a dialog named by its title", async () => {
    const onClose = vi.fn();
    render(
      <Sheet title="CALIS" subtitle="giovedì" meta={<Badge>intervals.icu</Badge>} closeLabel="Chiudi" onClose={onClose} actions={<ActionBar primary={<Button>Sposta</Button>} />}>
        <p>Corpo</p>
      </Sheet>,
    );
    const dialog = screen.getByRole("dialog", { name: "CALIS" });
    expect(within(dialog).getByText("giovedì")).toBeTruthy();
    expect(within(dialog).getByText("intervals.icu")).toBeTruthy();
    expect(within(dialog).getByText("Corpo")).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Sposta" })).toBeTruthy();
    await userEvent.click(within(dialog).getByRole("button", { name: "Chiudi" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("a body that scrolls and has nothing to focus becomes a tab stop, so the keyboard can scroll it; one with a control does not", () => {
    const sizes = vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(900);
    const client = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
    try {
      const { unmount } = render(
        <Sheet title="Tasti" closeLabel="Chiudi" onClose={() => undefined}>
          <p>Solo testo</p>
        </Sheet>,
      );
      expect(screen.getByText("Solo testo").parentElement?.getAttribute("tabindex")).toBe("0");
      unmount();
      render(
        <Sheet title="Modulo" closeLabel="Chiudi" onClose={() => undefined}>
          <button type="button">Fai</button>
        </Sheet>,
      );
      expect(screen.getByRole("button", { name: "Fai" }).parentElement?.hasAttribute("tabindex")).toBe(false);
    } finally {
      sizes.mockRestore();
      client.mockRestore();
    }
  });

  it("asks to close on Escape (the cancel event) and on a tap on the dim area, and has no axe violations", async () => {
    const onClose = vi.fn();
    const { container } = render(
      <Sheet title="Foglio" closeLabel="Chiudi" onClose={onClose}>
        <p>Corpo</p>
      </Sheet>,
    );
    const dialog = screen.getByRole("dialog");
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(onClose).toHaveBeenCalledTimes(1);
    await userEvent.click(dialog);
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(await violations(container)).toEqual([]);
  });
});

describe("DayStrip", () => {
  function Strip({ origin, max, onChange }: { readonly origin?: IsoDate; readonly max?: IsoDate; readonly onChange?: (day: IsoDate) => void }) {
    const [value, setValue] = useState<IsoDate | null>(null);
    return (
      <DayStrip
        label="A quale giorno"
        format={FORMAT}
        anchor={"2026-11-04" as IsoDate}
        value={value}
        onChange={(day) => {
          setValue(day);
          onChange?.(day);
        }}
        {...(origin !== undefined ? { origin } : {})}
        {...(max !== undefined ? { max } : {})}
      />
    );
  }

  it("brings the week of a day chosen from outside into view, and leaves the week alone when the person pages", async () => {
    const view = render(<DayStrip label="Giorno" format={FORMAT} anchor={"2026-11-04" as IsoDate} value={"2026-11-04" as IsoDate} onChange={() => undefined} />);
    await userEvent.click(screen.getByRole("button", { name: "Settimana successiva" }));
    expect(screen.getByText("9 nov – 15 nov")).toBeTruthy();
    view.rerender(<DayStrip label="Giorno" format={FORMAT} anchor={"2026-11-04" as IsoDate} value={"2026-11-04" as IsoDate} onChange={() => undefined} />);
    expect(screen.getByText("9 nov – 15 nov")).toBeTruthy();
    view.rerender(<DayStrip label="Giorno" format={FORMAT} anchor={"2026-11-04" as IsoDate} value={"2026-10-21" as IsoDate} onChange={() => undefined} />);
    expect(screen.getByText("19 nov – 25 nov")).toBeTruthy();
  });

  it("jumps by month and by year when asked, keeps whole weeks, and names every jump", async () => {
    const jump = { previousYear: "Anno prima", previousMonth: "Mese prima", nextMonth: "Mese dopo", nextYear: "Anno dopo", previousYearShort: "Anno", previousMonthShort: "Mese", nextMonthShort: "Mese", nextYearShort: "Anno" };
    const dated: DayStripFormat = { ...FORMAT, range: (from, to) => `${from} / ${to}` };
    render(<DayStrip label="Giorno" format={dated} jump={jump} anchor={"2026-11-04" as IsoDate} value={"2026-11-04" as IsoDate} onChange={() => undefined} />);
    expect(screen.getByText("2026-11-02 / 2026-11-08")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Mese prima" }));
    expect(screen.getByText("2026-10-05 / 2026-10-11")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Anno prima" }));
    expect(screen.getByText("2025-10-06 / 2025-10-12")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Anno dopo" }));
    await userEvent.click(screen.getByRole("button", { name: "Mese dopo" }));
    expect(screen.getByText("2026-11-02 / 2026-11-08")).toBeTruthy();
  });

  it("shows no jumps unless asked", () => {
    render(<Strip />);
    expect(screen.queryByRole("button", { name: "Anno prima" })).toBeNull();
  });

  it("is one radio group named by its label with the seven days of the week of the anchor, each named in full", () => {
    render(<Strip />);
    const group = screen.getByRole("radiogroup", { name: "A quale giorno" });
    expect(within(group).getAllByRole("radio").map((r) => r.getAttribute("aria-label"))).toEqual(["02 nov", "03 nov", "04 nov", "05 nov", "06 nov", "07 nov", "08 nov"]);
    expect(screen.getByText("2 nov – 8 nov")).toBeTruthy();
  });

  it("the day the item is on says «qui» and cannot be chosen; the days after the maximum cannot either", async () => {
    const onChange = vi.fn();
    render(<Strip origin={"2026-11-03" as IsoDate} max={"2026-11-05" as IsoDate} onChange={onChange} />);
    const radio = (name: string) => screen.getByRole("radio", { name }) as HTMLInputElement;
    expect(radio("03 nov").disabled).toBe(true);
    expect(radio("06 nov").disabled).toBe(true);
    expect(radio("05 nov").disabled).toBe(false);
    expect(screen.getByText("qui")).toBeTruthy();
    await userEvent.click(radio("03 nov"));
    await userEvent.click(radio("06 nov"));
    expect(onChange).not.toHaveBeenCalled();
    await userEvent.click(radio("05 nov"));
    expect(onChange).toHaveBeenCalledWith("2026-11-05");
    expect(radio("05 nov").checked).toBe(true);
  });

  it("pages by week with named buttons, says the range, and has no axe violations", async () => {
    const { container } = render(<Strip />);
    await userEvent.click(screen.getByRole("button", { name: "Settimana successiva" }));
    expect(screen.getByText("9 nov – 15 nov")).toBeTruthy();
    expect(screen.getByRole("radio", { name: "09 nov" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Settimana precedente" }));
    await userEvent.click(screen.getByRole("button", { name: "Settimana precedente" }));
    expect(screen.getByText("26 nov – 1 nov")).toBeTruthy();
    expect(await violations(container)).toEqual([]);
  });
});

describe("parseTime", () => {
  it.each([
    ["9", "09:00"],
    ["930", "09:30"],
    ["0930", "09:30"],
    ["9.30", "09:30"],
    ["9:30", "09:30"],
    ["18h05", "18:05"],
    [" 7:05 ", "07:05"],
    ["23:59", "23:59"],
    ["00:00", "00:00"],
  ])("reads %s as %s", (text, expected) => {
    expect(parseTime(text)).toBe(expected);
  });
  it.each(["", "24:00", "12:60", "93", "ab", "1:2", "12:345"])("rejects «%s»", (text) => {
    expect(parseTime(text)).toBeNull();
  });
});

describe("TimeField", () => {
  function Time() {
    const [value, setValue] = useState("");
    return (
      <>
        <TimeField label="Orario" invalid="Orario non valido." value={value} onChange={setValue} />
        <output aria-label="valore">{value}</output>
      </>
    );
  }

  it("hands back HH:MM as soon as the text is a time, and tidies the text when the field is left", async () => {
    render(<Time />);
    const input = screen.getByRole("textbox", { name: "Orario" }) as HTMLInputElement;
    await userEvent.type(input, "930");
    expect(screen.getByLabelText("valore").textContent).toBe("09:30");
    expect(input.value).toBe("930");
    await userEvent.tab();
    expect(input.value).toBe("09:30");
    expect(input.inputMode).toBe("numeric");
  });

  it("says when the text is not a time (announced) and gives back nothing; empty is fine", async () => {
    render(<Time />);
    const input = screen.getByRole("textbox", { name: "Orario" });
    await userEvent.type(input, "25:00");
    expect(screen.getByRole("alert").textContent).toBe("Orario non valido.");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByLabelText("valore").textContent).toBe("");
    await userEvent.clear(input);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("follows the value when the owner changes it", () => {
    const { rerender } = render(<TimeField label="Orario" invalid="x" value="10:00" onChange={() => undefined} />);
    rerender(<TimeField label="Orario" invalid="x" value="11:15" onChange={() => undefined} />);
    expect((screen.getByRole("textbox", { name: "Orario" }) as HTMLInputElement).value).toBe("11:15");
  });
});

describe("Badge, Callout and Facts", () => {
  it("a badge with a description is read with its sentence and offers it as a tooltip", async () => {
    const { container } = render(<Badge description="Letto da intervals.icu">intervals.icu</Badge>);
    expect(screen.getByText("intervals.icu").getAttribute("title")).toBe("Letto da intervals.icu");
    expect(screen.getByText("intervals.icu").getAttribute("aria-describedby")).not.toBeNull();
    expect(await violations(container)).toEqual([]);
  });

  it("a callout is a note with an optional title", async () => {
    const { container } = render(<Callout title="Bloccato">Non si può spostare.</Callout>);
    expect(screen.getByRole("complementary").textContent).toContain("Non si può spostare.");
    expect(await violations(container)).toEqual([]);
  });

  it("a flat callout is the quiet form for a panel that is already a surface: same note, no block of its own", () => {
    render(<Callout flat title="In attesa">Servono più dati.</Callout>);
    const note = screen.getByRole("complementary");
    expect(note.textContent).toContain("Servono più dati.");
    expect(note.className).toMatch(/flat/);
  });

  it("facts as a grid are the same list of terms and values", () => {
    render(<Facts layout="grid" items={[{ label: "Durata", value: "5 min" }]} />);
    expect(screen.getByText("Durata").tagName).toBe("DT");
    expect(screen.getByText("5 min").tagName).toBe("DD");
  });
});

describe("ConfirmAction", () => {
  it("asks first: the button becomes the question, focus goes to Cancel, Cancel gives the focus back, nothing is done", async () => {
    const onConfirm = vi.fn();
    render(<ConfirmAction label="Elimina" prompt="Eliminare «CALIS»?" confirmLabel="Elimina" cancelLabel="Annulla" onConfirm={onConfirm} />);
    await userEvent.click(screen.getByRole("button", { name: "Elimina" }));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.getByRole("group", { name: "Eliminare «CALIS»?" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Annulla" }));
    await userEvent.click(screen.getByRole("button", { name: "Annulla" }));
    expect(screen.queryByRole("group")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Elimina" }));
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("does it only on the second step", async () => {
    const onConfirm = vi.fn();
    render(<ConfirmAction label="Elimina" prompt="Eliminare?" confirmLabel="Elimina" cancelLabel="Annulla" onConfirm={onConfirm} />);
    await userEvent.click(screen.getByRole("button", { name: "Elimina" }));
    await userEvent.click(screen.getByRole("button", { name: "Elimina" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("a disabled one cannot even ask", () => {
    render(<ConfirmAction label="Elimina" prompt="Eliminare?" confirmLabel="Elimina" cancelLabel="Annulla" onConfirm={() => undefined} disabled />);
    expect((screen.getByRole("button", { name: "Elimina" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
