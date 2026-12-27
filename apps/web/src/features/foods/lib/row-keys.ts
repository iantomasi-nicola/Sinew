import { useEffect } from "react";
import { useNavigate } from "react-router";
import { addToPlanHref } from "../../gestures/links";

/*
  Keys on a row of Foods or Recipes (SNW-3105): with the focus on the row (Tab or the arrows), Enter opens it (the row is a link) and «A»
  adds it to the plan, the same place the swipe leads to. They never act while typing in a field or with a sheet open.
*/

const ROW = /^\/(foods|recipes)\/([0-9a-f-]{36})$/;

/** The thing a row stands for, from the address of its link: a food or a recipe; `null` for any other address. */
export function pickOfHref(href: string): { readonly kind: "food" | "recipe"; readonly id: string } | null {
  const found = ROW.exec(href);
  return found === null ? null : { kind: found[1] === "foods" ? "food" : "recipe", id: found[2] as string };
}

/** `A` on a focused row of the list goes to the plan with that food or recipe chosen. */
export function useRowAddKey(): void {
  const navigate = useNavigate();
  useEffect(() => {
    function onKey(event: KeyboardEvent): void {
      if (event.key.toLowerCase() !== "a" || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.defaultPrevented) return;
      const target = event.target;
      if (!(target instanceof HTMLElement) || target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      if (document.querySelector("dialog[open]") !== null) return;
      const link = target.closest("li")?.querySelector<HTMLAnchorElement>("a[href]");
      const pick = link === null || link === undefined ? null : pickOfHref(link.getAttribute("href") ?? "");
      if (pick === null) return;
      event.preventDefault();
      void navigate(addToPlanHref(pick));
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);
}
