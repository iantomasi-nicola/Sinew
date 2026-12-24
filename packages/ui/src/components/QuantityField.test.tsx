import { createConversion, createQuantity, type Quantity, type Unit } from "@sinew/domain";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { violations } from "../test-support/axe";
import { QuantityField, type QuantityFieldProps } from "./QuantityField";

function q(amount: number, unit: Unit): Quantity {
  const created = createQuantity(amount, unit);
  if (!created.ok) throw new Error("bad fixture");
  return created.value;
}

const UNIT_NAMES: Readonly<Record<Unit, string>> = { g: "g", kg: "kg", ml: "ml", l: "l", piece: "pz", pack: "conf." };
const MESSAGES = { negative: "Non può essere negativo", notANumber: "Scrivi un numero", incompatible: "Serve la densità" };

function setup(props: Partial<QuantityFieldProps> = {}) {
  const onChange = vi.fn();
  const view = render(
    <QuantityField label="Quantità" unitLabel="Unità" units={["g", "kg"]} unitName={(u) => UNIT_NAMES[u]} messages={MESSAGES} onChange={onChange} {...props} />,
  );
  return { onChange, input: screen.getByLabelText("Quantità"), select: screen.getByLabelText("Unità"), ...view };
}

describe("QuantityField", () => {
  it("treats an empty field as null, never as 0", async () => {
    const { onChange, input } = setup();
    await userEvent.type(input, "5");
    await userEvent.clear(input);
    expect(onChange).toHaveBeenLastCalledWith(null, "empty");
    expect(onChange).not.toHaveBeenCalledWith(q(0, "g"), expect.anything());
    expect(input.hasAttribute("aria-invalid")).toBe(false);
  });

  it("keeps an explicit zero as a real quantity", async () => {
    const { onChange, input } = setup();
    await userEvent.type(input, "0");
    expect(onChange).toHaveBeenLastCalledWith(q(0, "g"), "valid");
  });

  it("accepts a comma or a point as decimal separator", async () => {
    const { onChange, input } = setup();
    await userEvent.type(input, "1,5");
    expect(onChange).toHaveBeenLastCalledWith(q(1.5, "g"), "valid");
    await userEvent.clear(input);
    await userEvent.type(input, "2.25");
    expect(onChange).toHaveBeenLastCalledWith(q(2.25, "g"), "valid");
    await userEvent.clear(input);
    await userEvent.type(input, ",5");
    expect(onChange).toHaveBeenLastCalledWith(q(0.5, "g"), "valid");
  });

  it("announces a negative value and links the message to the input", async () => {
    const { onChange, input } = setup();
    await userEvent.type(input, "-3");
    expect(onChange).toHaveBeenLastCalledWith(null, "invalid");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe(MESSAGES.negative);
    expect(input.getAttribute("aria-describedby")?.split(" ")).toContain(alert.id);
  });

  it.each(["abc", "1e3", "1.000,5", "1,5,2", "--1", "+4", "1 2"])("rejects %j as not a number", async (text) => {
    const { onChange, input } = setup();
    await userEvent.type(input, text);
    expect(onChange).toHaveBeenLastCalledWith(null, "invalid");
    expect(screen.getByRole("alert").textContent).toBe(MESSAGES.notANumber);
  });

  it("rejects a number too large to be a quantity", async () => {
    const { onChange, input } = setup();
    // Pasted, not typed: 400 keystrokes are 400 renders and take seconds on a loaded machine, which is what the 5 s limit tripped on.
    await userEvent.click(input);
    await userEvent.paste("9".repeat(400));
    expect(onChange).toHaveBeenLastCalledWith(null, "invalid");
    expect(screen.getByRole("alert").textContent).toBe(MESSAGES.notANumber);
  });

  it("clears the error once the text is valid again", async () => {
    const { input } = setup();
    await userEvent.type(input, "x");
    expect(screen.getByRole("alert")).toBeTruthy();
    await userEvent.clear(input);
    await userEvent.type(input, "4");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("changes the unit from the keyboard and re-emits the same amount", async () => {
    const { onChange, input, select } = setup();
    await userEvent.type(input, "2");
    select.focus();
    await userEvent.selectOptions(select, "kg");
    expect(onChange).toHaveBeenLastCalledWith(q(2, "kg"), "valid");
  });

  it("starts from the default value and its unit", () => {
    const { input, select } = setup({ defaultValue: q(1.5, "kg"), decimalSeparator: "," });
    expect((input as HTMLInputElement).value).toBe("1,5");
    expect((select as HTMLSelectElement).value).toBe("kg");
  });

  it("keeps a stored unit that the field does not offer instead of reinterpreting the amount", () => {
    const { select } = setup({ defaultValue: q(3, "pack") });
    expect((select as HTMLSelectElement).value).toBe("pack");
    expect(screen.getByRole("option", { name: "conf." })).toBeTruthy();
  });

  it("shows the conversion into an alternative unit", async () => {
    const { input } = setup({ alternative: { unit: "kg", format: (c) => `≈ ${c.amount} ${c.unit}` } });
    await userEvent.type(input, "1500");
    const note = screen.getByText("≈ 1.5 kg");
    expect(input.getAttribute("aria-describedby")?.split(" ")).toContain(note.id);
  });

  it("shows no conversion while the unit is already the alternative one", async () => {
    const { input, select } = setup({ alternative: { unit: "kg", format: (c) => `≈ ${c.amount} ${c.unit}` } });
    await userEvent.type(input, "2");
    expect(screen.getByText("≈ 0.002 kg")).toBeTruthy();
    await userEvent.selectOptions(select, "kg");
    expect(screen.queryByText(/≈/)).toBeNull();
  });

  it("flags an incompatible unit and converts across dimensions when a conversion is supplied", async () => {
    const conversion = createConversion(q(1, "ml"), q(0.9, "g"));
    if (!conversion.ok) throw new Error("bad fixture");
    const noConversion = setup({ units: ["ml", "g"], alternative: { unit: "g", format: (c) => `≈ ${c.amount} g` } });
    await userEvent.type(noConversion.input, "100");
    expect(noConversion.onChange).toHaveBeenLastCalledWith(null, "invalid");
    expect(screen.getByRole("alert").textContent).toBe(MESSAGES.incompatible);
    noConversion.unmount();

    const withConversion = setup({ units: ["ml", "g"], alternative: { unit: "g", conversion: conversion.value, format: (c) => `≈ ${c.amount} g` } });
    await userEvent.type(withConversion.input, "100");
    expect(withConversion.onChange).toHaveBeenLastCalledWith(q(100, "ml"), "valid");
    expect(screen.getByText("≈ 90 g")).toBeTruthy();
  });

  it("can be disabled", () => {
    const { input, select } = setup({ disabled: true });
    expect((input as HTMLInputElement).disabled).toBe(true);
    expect((select as HTMLSelectElement).disabled).toBe(true);
  });

  it("has no structural accessibility violations, valid or invalid", async () => {
    const { container, input } = setup({ hint: "Peso a crudo", alternative: { unit: "kg", format: (c) => String(c.amount) } });
    await userEvent.type(input, "250");
    expect(await violations(container)).toEqual([]);
    await userEvent.type(input, "x");
    expect(await violations(container)).toEqual([]);
  });
});
