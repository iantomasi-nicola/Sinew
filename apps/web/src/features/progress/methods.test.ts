import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { METHODS } from "./methods";
import { PROGRESS_MESSAGES } from "./messages";

const registry = readFileSync(resolve(process.cwd(), "../../docs/SCIENTIFIC_METHODS.md"), "utf8");
// The registry writes decimals with commas; the screen with points.
const registryDots = registry.replace(/(\d),(\d)/g, "$1.$2");

/** The parts of each equation that must read the same on screen and in the registry. */
const EQUATION_FRAGMENTS = {
  "SCI-EN-01": ["49.940·W", "2459.053·H", "34.014·A", "799.257·S", "122.502", "4.184"],
  "SCI-EN-03": ["TEF [kcal/d] = 0.10 · EI"],
  "SCI-EN-04": ["EAT_lordo [kcal] = MET · W · t", "EAT_netto = EAT_lordo − (RMR/24)·t", "EAT_netto = kcal_dispositivo − (RMR/1440)·t_min"],
  "SCI-EN-05": ["t_cammino [min] = passi / 100", "NEAT_netto = NEAT_lordo − (RMR/1440) · t_cammino", "180/min di corsa"],
  "SCI-EN-06": ["TDEE_oss = EI_medio − ρ · dW/dt", "f·39.5 + (1 − f)·7.6", "TDEE_f = RMR + TEF + NEAT_netto + EAT_netto"],
  "SCI-EN-07": ["EAT_corsa_netto [kcal] = C · d · W / 210", "C = 0.179", "MET_eq = 1 + C · v / 3.5"],
} as const;

describe("the 'how it is calculated' facts follow the scientific registry", () => {
  for (const method of Object.values(METHODS)) {
    describe(method.id, () => {
      it("is a registered formula", () => {
        expect(registry).toContain(`#### ${method.id} `);
      });

      it("shows the registry's equation, coefficient by coefficient", () => {
        for (const fragment of EQUATION_FRAGMENTS[method.id]) {
          expect(method.equation, fragment).toContain(fragment);
          expect(registryDots, fragment).toContain(fragment);
        }
      });

      it("cites sources whose PMID and DOI are in the registry", () => {
        for (const c of method.citations) {
          expect(registry, c.pmid).toContain(`PMID ${c.pmid}`);
          expect(registry, c.doi).toContain(c.doi);
        }
      });

      it("has its prose in both languages", () => {
        for (const locale of ["it", "en"] as const) {
          for (const part of ["", ".population", ".error", ".limits", ".state", ".provenance"]) {
            const key = `energy.method.${method.id}${part}` as keyof (typeof PROGRESS_MESSAGES)["it"];
            expect(PROGRESS_MESSAGES[locale][key].length, `${locale} ${key}`).toBeGreaterThan(10);
          }
        }
      });
    });
  }
});
