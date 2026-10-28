/**
 * The "how it is calculated" facts of each formula the screens use, copied from the scientific registry
 * (docs/SCIENTIFIC_METHODS.md). A test checks that every identifier, equation and reference below is in the registry
 * itself, so the screen cannot drift from it. The prose (population, error, limits, verification) lives in the catalog.
 */
import type { Method } from "@sinew/science";

export type MethodId = "SCI-EN-01" | "SCI-EN-06";

export interface Citation {
  readonly text: string;
  readonly pmid: string;
  readonly doi: string;
}

export interface MethodFacts {
  readonly id: MethodId;
  /** The version of the formula in `@sinew/science`: a new version there is a type error here until the screen is reviewed. */
  readonly version: Method["version"];
  /** Decimal points, as in the registry with its decimal commas turned into points. */
  readonly equation: string;
  readonly citations: readonly Citation[];
}

export const METHODS: Readonly<Record<MethodId, MethodFacts>> = {
  "SCI-EN-01": {
    id: "SCI-EN-01",
    version: 1,
    equation: "RMR [kJ/d] = 49.940·W + 2459.053·H − 34.014·A + 799.257·S + 122.502; RMR [kcal/d] = RMR [kJ/d] / 4.184 (W kg, H m, A years, S = 1 male / 0 female)",
    citations: [
      { text: "ten Haaf T, Weijs PJM. PLoS One 2014;9:e108460", pmid: "25275434", doi: "10.1371/journal.pone.0108460" },
      { text: "O'Neill JER et al. Sports Med 2023;53:2373–98", pmid: "37632665", doi: "10.1007/s40279-023-01896-z" },
    ],
  },
  "SCI-EN-06": {
    id: "SCI-EN-06",
    version: 1,
    equation: "TDEE_oss = EI_medio − ρ · dW/dt; ρ = f·39.5 + (1 − f)·7.6 MJ/kg, f = 0.5 (0.3–0.7)",
    citations: [
      { text: "Hall KD et al. Lancet 2011;378:826–37", pmid: "21872751", doi: "10.1016/S0140-6736(11)60812-X" },
      { text: "Hall KD. Int J Obes 2008;32:573–6", pmid: "17848938", doi: "10.1038/sj.ijo.0803720" },
      { text: "Sanghvi A et al. Am J Clin Nutr 2015;102:353–8", pmid: "26040640", doi: "10.3945/ajcn.115.111070" },
    ],
  },
};
