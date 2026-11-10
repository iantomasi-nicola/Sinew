import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { violations } from "../test-support/axe";
import { ActionBar, Badge, Button, Callout, ConfirmAction, DayStrip, Facts, parseTime, Sheet, TimeField, type DayStripDay } from "../index";

const WEEK: readonly DayStripDay[] = [
  { value: "2026-11-02", label: "lun 2 nov", weekday: "lun", day: "2" },
  { value: "2026-11-03", label: "mar 3 nov", weekday: "mar", day: "3", disabled: true, note: "qui" },
  { value: "2026-11-04", label: "mer 4 nov", weekday: "mer", day: "4" },
];

describe("Sheet", () => {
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
  function Strip({ onPage = () => undefined }: { readonly onPage?: (step: -1 | 1) => void }) {
    const [value, setValue] = useState<string | null>(null);
    return <DayStrip label="A quale giorno" days={WEEK} value={value} onChange={setValue} range="2 nov – 8 nov" previousLabel="Settimana precedente" nextLabel="Settimana successiva" onPage={onPage} />;
  }

  it("is one radio group named by its label, each day named in full, the unavailable one disabled", () => {
    render(<Strip />);
    const group = screen.getByRole("radiogroup", { name: "A quale giorno" });
    expect(within(group).getAllByRole("radio").map((r) => r.getAttribute("aria-label"))).toEqual(["lun 2 nov", "mar 3 nov", "mer 4 nov"]);
    expect((within(group).getByRole("radio", { name: "mar 3 nov" }) as HTMLInputElement).disabled).toBe(true);
  });

  it("chooses a day by click, changes it, and cannot choose the disabled day (the arrows are the browser's own radio behaviour, checked in the e2e)", async () => {
    render(<Strip />);
    await userEvent.click(screen.getByRole("radio", { name: "lun 2 nov" }));
    expect((screen.getByRole("radio", { name: "lun 2 nov" }) as HTMLInputElement).checked).toBe(true);
    await userEvent.click(screen.getByRole("radio", { name: "mar 3 nov" }));
    expect((screen.getByRole("radio", { name: "lun 2 nov" }) as HTMLInputElement).checked).toBe(true);
    await userEvent.click(screen.getByRole("radio", { name: "mer 4 nov" }));
    expect((screen.getByRole("radio", { name: "mer 4 nov" }) as HTMLInputElement).checked).toBe(true);
  });

  it("pages by week with named buttons and says the range, and has no axe violations", async () => {
    const onPage = vi.fn();
    const { container } = render(<Strip onPage={onPage} />);
    await userEvent.click(screen.getByRole("button", { name: "Settimana successiva" }));
    await userEvent.click(screen.getByRole("button", { name: "Settimana precedente" }));
    expect(onPage.mock.calls).toEqual([[1], [-1]]);
    expect(screen.getByText("2 nov – 8 nov")).toBeTruthy();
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
