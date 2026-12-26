import type { ParseIssue } from "@sinew/domain";
import { Button, List, ListItem } from "@sinew/ui";
import { useLocale } from "../../i18n/LocaleProvider";
import type { TrainingFormat } from "./format";
import { issueText } from "./issueText";
import styles from "./Editor.module.css";
import shared from "./Training.module.css";

const MAX_SHOWN = 8;
/** How much of a long line is shown around the problem. */
const WINDOW = 90;
const LEAD = 30;

/** The line with a caret under the column of the problem. A long line is cut around the spot and says so with «…». */
export function excerpt(script: string, issue: ParseIssue): string {
  const line = script.split("\n")[issue.line - 1] ?? "";
  const column = Math.max(issue.column - 1, 0);
  const start = column > LEAD + 10 ? column - LEAD : 0;
  const shown = line.slice(start, start + WINDOW);
  const before = start > 0 ? "…" : "";
  const after = start + WINDOW < line.length ? "…" : "";
  return `${before}${shown}${after}\n${" ".repeat(before.length + column - start)}^`;
}

/**
 * The problems of the parser: where each one is (line and column), what it says, the line itself with a caret under the spot, and one tap to
 * go there. The parser words its messages in English only: they are said in the person's language (`issueText`), and an untranslated one is marked as English.
 */
export function Issues({ issues, script, format, onJump }: { readonly issues: readonly ParseIssue[]; readonly script: string; readonly format: TrainingFormat; readonly onJump: (line: number, column: number) => void }) {
  const { t, tf } = format;
  const { locale } = useLocale();
  const shown = issues.slice(0, MAX_SHOWN);
  return (
    <div className={styles["issues"]}>
      <List label={t("i.list")}>
        {shown.map((issue, index) => (
          <ListItem
            key={`${String(issue.line)}:${String(issue.column)}:${String(index)}`}
            title={tf("i.where", { line: String(issue.line), column: String(issue.column) })}
            description={<Words issue={issue} locale={locale} />}
            action={
              <Button variant="text" aria-label={tf("i.goTo", { line: String(issue.line), column: String(issue.column) })} onClick={() => onJump(issue.line, issue.column)}>
                {t("i.go")}
              </Button>
            }
          >
            <pre className={styles["excerpt"]}>{excerpt(script, issue)}</pre>
          </ListItem>
        ))}
      </List>
      {issues.length > shown.length && <p className={shared["muted"]}>{tf("i.more", { count: String(issues.length - shown.length) })}</p>}
    </div>
  );
}

function Words({ issue, locale }: { readonly issue: ParseIssue; readonly locale: "it" | "en" }) {
  const said = issueText(issue, locale);
  return <span {...(said.translated ? {} : { lang: "en" })}>{said.text}</span>;
}
