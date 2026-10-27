import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { violations } from "../test-support/axe";
import { ProposalReview, type Proposal, type ProposalReviewLabels, type ProposalReviewProps } from "./ProposalReview";

const LABELS: ProposalReviewLabels = {
  title: "Modifiche proposte",
  current: "Ora",
  proposed: "Proposto",
  noCurrent: "Vuoto",
  accept: "Accetta",
  reject: "Rifiuta",
  confirm: "Conferma",
  cancel: "Annulla",
  loading: "Caricamento",
  emptyTitle: "Nessuna modifica",
  emptyBody: "L'AI non ha proposto nulla.",
  errorTitle: "Proposte non lette",
  errorBody: "Nessun dato è stato cambiato.",
  retry: "Riprova",
  summary: (accepted, total) => `${accepted} di ${total} accettate`,
  provenance: { measured: "Misurato", derived: "Derivato", estimated: "Stimato" },
};

const PROPOSALS: readonly Proposal[] = [
  { id: "protein", field: "Proteine", current: "120 g", proposed: "140 g", provenance: "estimated" },
  { id: "kcal", field: "Calorie", current: null, proposed: "2 600 kcal", provenance: "derived" },
  { id: "water", field: "Acqua", current: "2 l", proposed: "3 l", provenance: "estimated" },
];

function setup(props: Partial<ProposalReviewProps> = {}) {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  const view = render(<ProposalReview proposals={PROPOSALS} labels={LABELS} onConfirm={onConfirm} onCancel={onCancel} {...props} />);
  return { onConfirm, onCancel, ...view };
}

function rowOf(field: string): HTMLElement {
  return screen.getByRole("radiogroup", { name: field });
}

describe("ProposalReview", () => {
  it("starts with everything accepted so that one tap confirms", async () => {
    const { onConfirm } = setup();
    expect(screen.getByRole("status").textContent).toBe("3 di 3 accettate");
    await userEvent.click(screen.getByRole("button", { name: "Conferma" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledWith(PROPOSALS);
  });

  it("emits only the accepted proposals, in their original order", async () => {
    const { onConfirm } = setup();
    await userEvent.click(within(rowOf("Calorie")).getByRole("radio", { name: /Rifiuta/ }));
    expect(screen.getByRole("status").textContent).toBe("2 di 3 accettate");
    await userEvent.click(screen.getByRole("button", { name: "Conferma" }));
    expect(onConfirm).toHaveBeenCalledWith([PROPOSALS[0], PROPOSALS[2]]);
  });

  it("lets a rejected proposal be accepted again", async () => {
    const { onConfirm } = setup();
    const row = within(rowOf("Proteine"));
    await userEvent.click(row.getByRole("radio", { name: /Rifiuta/ }));
    await userEvent.click(row.getByRole("radio", { name: /Accetta/ }));
    await userEvent.click(screen.getByRole("button", { name: "Conferma" }));
    expect(onConfirm).toHaveBeenCalledWith(PROPOSALS);
  });

  it("works from the keyboard: Space chooses, Enter on Confirm applies", async () => {
    const { onConfirm } = setup();
    within(rowOf("Acqua")).getByRole("radio", { name: /Rifiuta/ }).focus();
    await userEvent.keyboard(" ");
    expect((within(rowOf("Acqua")).getByRole("radio", { name: /Rifiuta/ }) as HTMLInputElement).checked).toBe(true);
    screen.getByRole("button", { name: "Conferma" }).focus();
    await userEvent.keyboard("{Enter}");
    expect(onConfirm).toHaveBeenCalledWith([PROPOSALS[0], PROPOSALS[1]]);
  });

  it("does not offer Confirm when everything is rejected", async () => {
    const { onConfirm } = setup();
    for (const p of PROPOSALS) await userEvent.click(within(rowOf(p.field)).getByRole("radio", { name: /Rifiuta/ }));
    const confirm = screen.getByRole("button", { name: "Conferma" }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    await userEvent.click(confirm);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("shows the current value, the proposed one and where the proposed one comes from", () => {
    setup();
    const item = rowOf("Calorie").closest("li");
    expect(item?.textContent).toContain("Vuoto");
    expect(item?.textContent).toContain("2 600 kcal");
    expect(within(item as HTMLElement).getByText("Derivato").closest("[data-provenance]")?.getAttribute("data-provenance")).toBe("derived");
    expect(rowOf("Proteine").closest("li")?.textContent).toContain("120 g");
  });

  it("cancels without emitting anything", async () => {
    const { onConfirm, onCancel } = setup();
    await userEvent.click(screen.getByRole("button", { name: "Annulla" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("ignores repeated confirmation while busy", async () => {
    const { onConfirm } = setup({ busy: true });
    const confirm = screen.getByRole("button", { name: "Conferma" });
    expect(confirm.getAttribute("aria-busy")).toBe("true");
    await userEvent.click(confirm);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("shows an empty state with only Cancel", () => {
    setup({ proposals: [] });
    expect(screen.getByText("Nessuna modifica")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Conferma" })).toBeNull();
    expect(screen.getByRole("button", { name: "Annulla" })).toBeTruthy();
  });

  it("announces an error and offers a retry", async () => {
    const onRetry = vi.fn();
    const { onConfirm } = setup({ status: "error", onRetry });
    expect(screen.getByRole("alert").textContent).toContain("Proposte non lette");
    await userEvent.click(screen.getByRole("button", { name: "Riprova" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Conferma" })).toBeNull();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("shows a loading state that is announced and has nothing to confirm", () => {
    const { container } = setup({ status: "loading" });
    expect(screen.getByRole("status").textContent).toBe("Caricamento");
    expect(container.querySelector("section")?.getAttribute("aria-busy")).toBe("true");
    expect(screen.queryByRole("button", { name: "Conferma" })).toBeNull();
  });

  it("has no structural accessibility violations in any state", async () => {
    for (const props of [{}, { proposals: [] }, { status: "error" as const }, { status: "loading" as const }]) {
      const { container, unmount } = setup(props);
      expect(await violations(container)).toEqual([]);
      unmount();
    }
  });
});
