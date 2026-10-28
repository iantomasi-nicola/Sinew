import type { Food } from "@sinew/domain";
import { Disclosure } from "../../components/Disclosure";
import { fill, useFormat } from "./format";
import type { Problem } from "./kitchen";
import styles from "./Problems.module.css";

/** What could not be read or calculated, in words. Closed until asked for; hidden when there is nothing to say. */
export function Problems({ problems, foods }: { readonly problems: readonly Problem[]; readonly foods: ReadonlyMap<string, Food> }) {
  const format = useFormat();
  if (problems.length === 0) return null;
  return (
    <Disclosure title={fill(format.t("problems.title"), { count: String(problems.length) })}>
      <p className={styles["intro"]}>{format.t("problems.intro")}</p>
      <ul className={styles["list"]}>
        {problems.map((problem, index) => (
          <li key={index}>{format.problem(problem, foods)}</li>
        ))}
      </ul>
    </Disclosure>
  );
}
