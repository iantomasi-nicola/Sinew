import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stepWeightText } from "./form";
import { WeightField } from "./WeightField";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("stepWeightText", () => {
  it("steps by a tenth from what is typed, else from the fallback, and stays a clean one-decimal number", () => {
    expect(stepWeightText("79,0", 1, "it", null)).toBe("79,1");
    expect(stepWeightText("79.9", 1, "en", null)).toBe("80.0");
    expect(stepWeightText("", -1, "it", 80)).toBe("79,9");
    expect(stepWeightText("", 1, "it", null)).toBeNull();
    // ten steps are exactly one kilo: no 79,99999
    let text = "79,0";
    for (let i = 0; i < 10; i += 1) text = stepWeightText(text, 1, "it", null) ?? text;
    expect(text).toBe("80,0");
  });

  it("stays inside the typo guards", () => {
    expect(stepWeightText("400", 1, "it", null)).toBe("400,0");
    expect(stepWeightText("20", -1, "it", null)).toBe("20,0");
  });
});

function Harness({ start = "79,0", fallbackKg = null }: { readonly start?: string; readonly fallbackKg?: number | null }) {
  const [value, setValue] = useState(start);
  return <WeightField label="Peso" lessLabel="Togli" moreLabel="Aggiungi" value={value} onChange={setValue} locale="it" fallbackKg={fallbackKg} />;
}
const field = (): HTMLInputElement => screen.getByLabelText("Peso");

describe("WeightField", () => {
  it("one tap is one step, the arrow keys step too, and the buttons are named", async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole("button", { name: "Aggiungi" }));
    expect(field().value).toBe("79,1");
    await userEvent.click(screen.getByRole("button", { name: "Togli" }));
    await userEvent.click(screen.getByRole("button", { name: "Togli" }));
    expect(field().value).toBe("78,9");
    field().focus();
    await userEvent.keyboard("{ArrowUp}{ArrowUp}");
    expect(field().value).toBe("79,1");
  });

  it("a held button repeats after a short wait and goes faster, and stops when it is released", () => {
    vi.useFakeTimers();
    render(<Harness />);
    const more = screen.getByRole("button", { name: "Aggiungi" });
    fireEvent.pointerDown(more, { button: 0 });
    expect(field().value).toBe("79,1");
    act(() => vi.advanceTimersByTime(300));
    expect(field().value).toBe("79,1");
    act(() => vi.advanceTimersByTime(100));
    expect(field().value).toBe("79,2");
    act(() => vi.advanceTimersByTime(1400));
    const afterSlow = Number(field().value.replace(",", "."));
    expect(afterSlow).toBeGreaterThan(79.5);
    // faster once it has been held for a while: more steps in the same time
    const before = afterSlow;
    act(() => vi.advanceTimersByTime(1000));
    const gained = Number(field().value.replace(",", ".")) - before;
    expect(gained).toBeGreaterThan(1.4);
    fireEvent.pointerUp(more);
    fireEvent.click(more);
    const stopped = field().value;
    act(() => vi.advanceTimersByTime(2000));
    expect(field().value).toBe(stopped);
  });

  it("an empty field steps from the last weigh-in, and does nothing without one", async () => {
    const first = render(<Harness start="" fallbackKg={72.4} />);
    await userEvent.click(screen.getByRole("button", { name: "Togli" }));
    expect(field().value).toBe("72,3");
    first.unmount();
    render(<Harness start="" />);
    await userEvent.click(screen.getByRole("button", { name: "Aggiungi" }));
    expect(field().value).toBe("");
  });
});
