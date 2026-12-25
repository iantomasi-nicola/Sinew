import { buttonClassName, Disclosure } from "@sinew/ui";
import styles from "./Nutrition.module.css";

export interface Source {
  readonly text: string;
  readonly doi: string;
}

/** The studies behind the numbers of a screen, closed by default. */
export function Sources({ title, items }: { readonly title: string; readonly items: readonly Source[] }) {
  return (
    <Disclosure title={title} meta={String(items.length)}>
      <ul className={styles["sources"]}>
        {items.map((s) => (
          <li key={s.doi}>
            <span>{s.text}</span>
            <a className={buttonClassName("text")} href={`https://doi.org/${s.doi}`} target="_blank" rel="noreferrer">
              {s.doi}
            </a>
          </li>
        ))}
      </ul>
    </Disclosure>
  );
}
