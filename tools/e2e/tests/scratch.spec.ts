import { test } from "@playwright/test";
import { installFakeOff, PASTA, GRANA } from "./support/chain-fakes";
test("scratch", async ({ page, context }) => {
  await installFakeOff(context);
  for (const p of [PASTA, GRANA]) {
    await page.goto(`/foods/off?q=${p.code}`);
    await page.getByRole("link", { name: new RegExp(p.name) }).click();
    await page.getByRole("button", { name: "Importa", exact: true }).click();
    await page.getByRole("button", { name: "Salva", exact: true }).click();
    await page.getByText(`Salvato «${p.name}»`).waitFor();
  }
  await page.goto("/foods"); await page.getByRole("link", { name: /Grana/ }).waitFor(); console.log("LIST", await page.locator("main").innerText());
  await page.getByRole("link", { name: /Pasta di semola/ }).click();
  await page.getByText("Porzione e confezione").click(); console.log("PACK", await page.getByLabel("Una confezione").inputValue());
  console.log("EDIT", await page.locator("main").innerText());
  console.log(await page.locator("main").innerHTML().then((h) => h.match(/<input[^>]*>/g)));
});
