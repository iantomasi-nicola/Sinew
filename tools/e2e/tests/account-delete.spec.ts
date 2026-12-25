import { expect, test } from "./support/test";
import { axeViolations } from "./support/axe";
import { ACCOUNT, installFakeSupabase, signInAndLink } from "./support/fake-supabase";
import { noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  Deleting the account in one step, against an invented server (support/fake-supabase.ts): two confirmations, the word typed,
  the call carries the confirmation the function requires, the photos are gone, the session ends, the local data stays.
  A failure keeps the account and says so. No real project, no key.
*/

async function open(page: import("@playwright/test").Page) {
  await page.goto("/settings/delete-account");
  await expect(page.getByRole("heading", { level: 1, name: "Elimina l'account" })).toBeVisible();
}

test("the warning, then the word: nothing is sent before both; then the photos and the account go and the session ends", async ({ page, context }) => {
  const errors = watchErrors(page);
  const fake = await installFakeSupabase(context);
  fake.objects.set(`food-photos/${ACCOUNT.id}/a.webp`, { bytes: Buffer.from("x"), contentType: "image/webp" });
  fake.objects.set("food-photos/33333333-3333-4333-8333-333333333333/other.webp", { bytes: Buffer.from("y"), contentType: "image/webp" });
  await signInAndLink(page);

  await page.getByText("Elimina l'account", { exact: true }).first().click();
  await page.getByRole("link", { name: "Elimina l'account…" }).click();
  await expect(page).toHaveURL("/settings/delete-account");
  await expect(page.getByText(/Non si può annullare/)).toBeVisible();
  await expect(page.getByLabel("Scrivi ELIMINA")).toHaveCount(0);
  await shot(page, "account-delete-warn");
  expect(await axeViolations(page)).toEqual([]);
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await smallTargets(page)).toEqual([]);

  await page.getByRole("button", { name: "Continuo" }).click();
  const go = page.getByRole("button", { name: "Elimina l'account per sempre" });
  await expect(go).toBeDisabled();
  await page.getByLabel("Scrivi ELIMINA").fill("elimin");
  await expect(go).toBeDisabled();
  expect(fake.deleteAccountCalls).toEqual([]);
  await shot(page, "account-delete-confirm");
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);

  await page.getByLabel("Scrivi ELIMINA").fill("elimina");
  await go.click();
  await expect(page.getByRole("heading", { name: "Account eliminato" })).toBeVisible();
  expect(fake.deleteAccountCalls).toEqual([{ confirm: "delete-my-account", bearer: true }]);
  expect([...fake.objects.keys()]).toEqual(["food-photos/33333333-3333-4333-8333-333333333333/other.webp"]);
  await shot(page, "account-delete-done");

  await page.goto("/account");
  await expect(page.getByLabel("E-mail")).toBeVisible();
  expect(errors).toEqual([]);
});

test("if the server cannot remove the photos the account stays and the screen says nothing was lost; cancelling goes back to the warning", async ({ page, context }) => {
  const fake = await installFakeSupabase(context);
  fake.deleteAccount = "photos-failed";
  await signInAndLink(page);
  await open(page);
  await page.getByRole("button", { name: "Continuo" }).click();
  await page.getByLabel("Scrivi ELIMINA").fill("ELIMINA");
  await page.getByRole("button", { name: "Elimina l'account per sempre" }).click();
  await expect(page.getByRole("alert")).toContainText("L'account è ancora attivo");
  await shot(page, "account-delete-failed");
  await page.getByRole("button", { name: "Annulla" }).click();
  await expect(page.getByRole("button", { name: "Continuo" })).toBeVisible();
  await page.goto("/account");
  await expect(page.getByRole("button", { name: "Esci" })).toBeVisible();
});

test("without the cloud there is nothing to delete and the screen says so", async ({ page }) => {
  await open(page);
  await expect(page.getByText(/non c'è nulla da eliminare/)).toBeVisible();
});
