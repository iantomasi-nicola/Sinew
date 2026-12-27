import type { IsoDate } from "@sinew/domain";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { violations } from "../test-support/axe";
import { DateField, parseDateText, type DateFieldFormat } from "./DateField";

const iso = (day: string): IsoDate => day as IsoDate;
const MONTHS = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];
const WEEKDAYS = ["lun", "mar", "mer", "gio", "ven", "sab", "dom"];

function formatFor(order: "dmy" | "mdy"): DateFieldFormat {
  const parts = (day: IsoDate) => ({ y: day.slice(0, 4), m: day.slice(5, 7), d: day.slice(8, 10) });
  return {
    order,
    placeholder: order === "dmy" ? "gg/mm/aaaa" : "mm/dd/yyyy",
    typed: (day) => {
      const { y, m, d } = parts(day);
      return order === "dmy" ? `${d}/${m}/${y}` : `${m}/${d}/${y}`;
    },
    long: (day) => {
      const { y, m, d } = parts(day);
      return `${WEEKDAYS[(((Date.UTC(Number(y), Number(m) - 1, Number(d)) / 86400000 + 3) % 7) + 7) % 7]} ${String(Number(d))} ${MONTHS[Number(m) - 1]} ${y}`;
    },
    dayLabel: (day) => `${String(Number(day.slice(8)))} ${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`,
    monthTitle: (day) => `${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`,
    weekdays: WEEKDAYS,
    messages: {
      open: "Scegli dal calendario",
      picker: "Calendario",
      today: "Oggi",
      yesterday: "Ieri",
      previousDay: "Giorno prima",
      nextDay: "Giorno dopo",
      previousMonth: "Mese prima",
      nextMonth: "Mese dopo",
      previousYear: "Anno prima",
      nextYear: "Anno dopo",
      invalid: "Non è una data",
      tooEarly: "Troppo presto",
      tooLate: "Troppo tardi",
    },
  };
}

function Harness({ order = "dmy", initial = "", onValue, max }: { readonly order?: "dmy" | "mdy"; readonly initial?: string; readonly onValue?: (v: string) => void; readonly max?: IsoDate }) {
  const [value, setValue] = useState(initial);
  return (
    <DateField
      label="Nascita"
      value={value}
      today={iso("2026-11-05")}
      format={formatFor(order)}
      {...(max !== undefined ? { max } : {})}
      onChange={(next) => {
        setValue(next);
        onValue?.(next);
      }}
    />
  );
}

describe("parseDateText", () => {
  it("reads day-month-year in the order of the language", () => {
    expect(parseDateText("05/11/2026", "dmy")).toBe("2026-11-05");
    expect(parseDateText("5.11.26", "dmy")).toBe("2026-11-05");
    expect(parseDateText("11/05/2026", "mdy")).toBe("2026-11-05");
    expect(parseDateText("2026-11-05", "dmy")).toBe("2026-11-05");
  });
  it("refuses what is not a real day", () => {
    expect(parseDateText("31/02/2026", "dmy")).toBeNull();
    expect(parseDateText("5/11", "dmy")).toBeNull();
    expect(parseDateText("", "dmy")).toBeNull();
    expect(parseDateText("aa/bb/cccc", "dmy")).toBeNull();
  });
});

describe("DateField", () => {
  it("says no error once a valid day is left and shown in words", async () => {
    render(<Harness />);
    const field = screen.getByRole("textbox", { name: "Nascita" });
    await userEvent.type(field, "05/11/2026");
    await userEvent.tab();
    expect(field).toHaveProperty("value", "gio 5 nov 2026");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(field.getAttribute("aria-invalid")).not.toBe("true");
  });
  it("shows the day in words in the language of the app, and hands out ISO", async () => {
    render(<Harness initial="2026-11-05" />);
    expect((screen.getByLabelText("Nascita") as HTMLInputElement).value).toBe("gio 5 nov 2026");
  });

  it("writes the numeric form while editing and emits ISO when the text is a whole date (it)", async () => {
    const onValue = vi.fn();
    render(<Harness onValue={onValue} />);
    const input = screen.getByLabelText("Nascita");
    await userEvent.click(input);
    await userEvent.type(input, "05/11/1988");
    expect(onValue).toHaveBeenLastCalledWith("1988-11-05");
    await userEvent.tab();
    expect((input as HTMLInputElement).value).toBe("sab 5 nov 1988");
  });

  it("selects the numeric text on focus, so typing a new date replaces the old one", async () => {
    const onValue = vi.fn();
    render(<Harness initial="2026-11-05" onValue={onValue} />);
    const input = screen.getByLabelText("Nascita") as HTMLInputElement;
    await userEvent.click(input);
    expect(input.value).toBe("05/11/2026");
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 10]);
    await userEvent.keyboard("01/01/2000");
    expect(onValue).toHaveBeenLastCalledWith("2000-01-01");
  });

  it("takes month first in english", async () => {
    const onValue = vi.fn();
    render(<Harness order="mdy" onValue={onValue} />);
    await userEvent.type(screen.getByLabelText("Nascita"), "11/05/1988");
    expect(onValue).toHaveBeenLastCalledWith("1988-11-05");
    expect(screen.getByLabelText("Nascita").getAttribute("placeholder")).toBe("mm/dd/yyyy");
  });

  it("says in words what is wrong, after the field is left", async () => {
    render(<Harness max={iso("2026-11-05")} />);
    const input = screen.getByLabelText("Nascita");
    await userEvent.type(input, "31/02/2026");
    expect(screen.queryByRole("alert")).toBeNull();
    await userEvent.tab();
    expect(screen.getByRole("alert").textContent).toBe("Non è una data");
    await userEvent.clear(input);
    await userEvent.type(input, "01/01/2030");
    await userEvent.tab();
    expect(screen.getByRole("alert").textContent).toBe("Troppo tardi");
  });

  it("opens a picker from the button; Today, Yesterday and the arrows choose a day; Escape closes", async () => {
    const onValue = vi.fn();
    render(<Harness initial="2026-11-10" onValue={onValue} />);
    await userEvent.click(screen.getByRole("button", { name: "Scegli dal calendario" }));
    const picker = await screen.findByRole("group", { name: "Calendario" });
    expect(picker).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Ieri" }));
    expect(onValue).toHaveBeenLastCalledWith("2026-11-04");
    expect(screen.queryByRole("group", { name: "Calendario" })).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Scegli dal calendario" }));
    await screen.findByRole("group", { name: "Calendario" });
    await userEvent.click(screen.getByRole("button", { name: "Giorno dopo" }));
    expect(onValue).toHaveBeenLastCalledWith("2026-11-05");
    await userEvent.click(screen.getByRole("button", { name: "Scegli dal calendario" }));
    await screen.findByRole("group", { name: "Calendario" });
    await userEvent.click(screen.getByRole("button", { name: "Anno prima" }));
    await userEvent.click(screen.getByRole("button", { name: "15 nov 2025" }));
    expect(onValue).toHaveBeenLastCalledWith("2025-11-15");

    await userEvent.click(screen.getByRole("button", { name: "Scegli dal calendario" }));
    await screen.findByRole("group", { name: "Calendario" });
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("group", { name: "Calendario" })).toBeNull());
    expect(document.activeElement).toBe(screen.getByLabelText("Nascita"));
  }, 20_000);

  it("moves between days with the arrows and picks with Enter", async () => {
    const onValue = vi.fn();
    render(<Harness initial="2026-11-10" onValue={onValue} />);
    await userEvent.click(screen.getByRole("button", { name: "Scegli dal calendario" }));
    await screen.findByRole("group", { name: "Calendario" });
    await waitFor(() => expect(document.activeElement?.getAttribute("aria-label")).toBe("10 nov 2026"));
    await userEvent.keyboard("{ArrowRight}{ArrowDown}{Enter}");
    expect(onValue).toHaveBeenLastCalledWith("2026-11-18");
  });

  it("does not offer days past the maximum", async () => {
    render(<Harness initial="2026-11-05" max={iso("2026-11-05")} />);
    await userEvent.click(screen.getByRole("button", { name: "Scegli dal calendario" }));
    await screen.findByRole("group", { name: "Calendario" });
    expect((screen.getByRole("button", { name: "6 nov 2026" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Giorno dopo" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("has no accessibility violations, closed and open", async () => {
    const { container } = render(<Harness initial="2026-11-05" />);
    expect(await violations(container)).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Scegli dal calendario" }));
    await screen.findByRole("group", { name: "Calendario" });
    expect(await violations(container)).toEqual([]);
  });
});
