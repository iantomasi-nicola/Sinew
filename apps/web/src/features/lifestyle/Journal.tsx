import { journalCoverage, normalizeTag, searchJournal, tagCounts, JOURNAL_MAX_TAGS, JOURNAL_MAX_TEXT, type IsoDate, type JournalEntry } from "@sinew/domain";
import { Badge, Button, Card, Chip, EmptyState, ErrorState, Field, List, ListItem, PageHeader, Section, Skeleton, Snackbar } from "@sinew/ui";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { BackLink } from "../../components/BackLink";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { fill, formatDay, todayIso } from "../checkin/format";
import { deleteJournal, saveJournal } from "./actions";
import { useJournal } from "./data";
import styles from "./Lifestyle.module.css";
import { LIFESTYLE_MESSAGES, type LifestyleKey } from "./messages";
import { LifestyleTabs } from "./Tabs";

/** Tags typed as words: split on spaces and commas; the domain normalizes and checks them. */
const splitTags = (raw: string): readonly string[] => raw.split(/[\s,]+/).filter((w) => w !== "");
const clock = (ms: number): string => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/** `/progress/journal` — free notes of the day with tags: write in one place, search and filter in the list. The address holds the search, the tag and the note being edited. */
export function Journal() {
  return <WithRuntime>{(runtime) => <Screen runtime={runtime} />}</WithRuntime>;
}

interface Notice {
  readonly text: string;
  readonly error?: boolean;
  readonly undo?: () => Promise<void>;
}

function Screen({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(LIFESTYLE_MESSAGES);
  const { locale } = useLocale();
  const [params, setParams] = useSearchParams();
  const state = useJournal(runtime);
  const [notice, setNotice] = useState<Notice | null>(null);
  const ctx = runtime.data.ctx;
  const query = params.get("q") ?? "";
  const tag = params.get("tag");
  const editId = params.get("edit");
  const entries = state.status === "ready" ? state.entries : null;
  const editing = editId === null || entries === null ? null : (entries.find((e) => e.id === editId) ?? null);

  const update = (changes: Readonly<Record<string, string | null>>): void =>
    setParams((p) => {
      const out = new URLSearchParams(p);
      for (const [key, value] of Object.entries(changes)) {
        if (value === null || value === "") out.delete(key);
        else out.set(key, value);
      }
      return out;
    }, { replace: true });

  const visible = useMemo(() => (entries === null ? [] : searchJournal(entries, { query, ...(tag === null ? {} : { tag }) })), [entries, query, tag]);
  const tags = useMemo(() => (entries === null ? [] : tagCounts(entries)), [entries]);
  const today = todayIso(ctx.now());
  const coverage = useMemo(() => (entries === null ? null : journalCoverage(entries, today, 30)), [entries, today]);

  if (state.status === "failed") return <ErrorState title={t("ls.failed")}>{t("ls.failedBody")}</ErrorState>;
  if (state.status === "loading") return <Skeleton height="12rem" />;

  const failed = (): void => setNotice({ text: t("ls.failedWrite"), error: true });
  const filtered = query.trim() !== "" || tag !== null;

  const remove = async (entry: JournalEntry): Promise<void> => {
    const done = await deleteJournal(ctx, entry.id);
    if (!done.ok) return failed();
    setNotice({
      text: t("jr.deleted"),
      undo: async () => {
        const back = await saveJournal(ctx, entry);
        if (back.ok) setNotice({ text: t("ls.undone") });
        else failed();
      },
    });
  };

  const dayHeading = (day: IsoDate): string => (day === today ? t("jr.today") : formatDay(day, locale));
  let lastDay: string | null = null;

  return (
    <>
      <PageHeader back={<BackLink to="/progress">{t("ls.back")}</BackLink>} title={t("jr.title")} subtitle={t("jr.lead")} />
      <LifestyleTabs t={t} />
      <div className={styles["layout"]}>
        <div className={styles["column"]}>
          <Composer
            key={editing?.id ?? "new"}
            t={t}
            editing={editing}
            knownTags={tags.map((x) => x.tag)}
            onCancel={() => update({ edit: null })}
            onSave={async (text, tagWords) => {
              const done = await saveJournal(ctx, {
                id: editing?.id ?? ctx.newId(),
                day: editing?.day ?? today,
                ...(editing === null ? { time: clock(ctx.now()) } : editing.time === undefined ? {} : { time: editing.time }),
                text,
                tags: tagWords,
              });
              if (!done.ok) return done.error;
              setNotice({ text: editing === null ? t("jr.saved") : t("jr.edited") });
              if (editing !== null) update({ edit: null });
              return null;
            }}
          />
        </div>
        <div className={styles["column"]}>
          {(entries?.length ?? 0) > 0 && (
            <Card>
              <div className={styles["form"]}>
                <Field label={t("jr.search")} hint={t("jr.searchHint")} type="search" value={query} onChange={(e) => update({ q: e.target.value })} />
                {tags.length > 0 && (
                  <fieldset className={styles["group"]}>
                    <legend className={styles["legend"]}>{t("jr.filterTag")}</legend>
                    <div className={styles["chips"]}>
                      <Chip selected={tag === null} onToggle={() => update({ tag: null })}>
                        {t("jr.allTags")}
                      </Chip>
                      {tags.map((x) => (
                        <Chip key={x.tag} selected={tag === x.tag} onToggle={(on) => update({ tag: on ? x.tag : null })}>
                          {`#${x.tag}`}
                        </Chip>
                      ))}
                    </div>
                  </fieldset>
                )}
                {coverage !== null && <p className={styles["note"]}>{fill(t("jr.coverage"), { written: coverage.written, days: coverage.days })}</p>}
              </div>
            </Card>
          )}
          {(entries?.length ?? 0) === 0 ? (
            <EmptyState title={t("jr.empty")}>{t("jr.emptyBody")}</EmptyState>
          ) : visible.length === 0 ? (
            <EmptyState title={t("jr.noMatch")}>{t("jr.noMatchBody")}</EmptyState>
          ) : (
            <Section title={filtered ? (visible.length === 1 ? t("jr.count.one") : fill(t("jr.count"), { count: visible.length })) : t("jr.title")}>
              <List label={t("jr.title")}>
                {visible.map((entry) => {
                  const heading = entry.day !== lastDay ? dayHeading(entry.day) : null;
                  lastDay = entry.day;
                  const when = heading ?? "";
                  return (
                    <ListItem
                      key={entry.id}
                      title={
                        <>
                          {heading !== null && <span className={styles["dayHeading"]}>{when}</span>}
                          <span className={styles["entryText"]}>{entry.text}</span>
                        </>
                      }
                      description={
                        <>
                          {entry.time !== undefined && <span>{entry.time}</span>}
                          {entry.tags.length > 0 && (
                            <span className={styles["entryTags"]}>
                              {entry.tags.map((x) => (
                                <Badge key={x} tone="quiet">{`#${x}`}</Badge>
                              ))}
                            </span>
                          )}
                          <span className={styles["entryActions"]}>
                            <Button variant="text" aria-label={fill(t("jr.editAria"), { day: formatDay(entry.day, locale) })} onClick={() => update({ edit: entry.id })}>
                              {t("jr.edit")}
                            </Button>
                            <Button variant="text" aria-label={fill(t("jr.deleteAria"), { day: formatDay(entry.day, locale) })} onClick={() => void remove(entry)}>
                              {t("jr.deleteAction")}
                            </Button>
                          </span>
                        </>
                      }
                    />
                  );
                })}
              </List>
            </Section>
          )}
          {state.unreadable > 0 && <p className={styles["note"]}>{fill(t("ls.unreadable"), { count: state.unreadable })}</p>}
        </div>
      </div>
      {notice !== null && (
        <Snackbar
          {...(notice.error === true ? { error: true } : {})}
          {...(notice.undo === undefined ? {} : { action: <Button variant="text" onClick={() => void notice.undo?.()}>{t("ls.undo")}</Button> })}
        >
          {notice.text}
        </Snackbar>
      )}
    </>
  );
}

interface ComposerProps {
  readonly t: (key: LifestyleKey) => string;
  readonly editing: JournalEntry | null;
  readonly knownTags: readonly string[];
  readonly onCancel: () => void;
  /** Resolves to a message key suffix of the error, or `null` when saved. */
  readonly onSave: (text: string, tags: readonly string[]) => Promise<string | null>;
}

/** The note form. A new note takes today and the time now; an edit keeps its day and time. */
function Composer({ t, editing, knownTags, onCancel, onSave }: ComposerProps) {
  const [text, setText] = useState(editing?.text ?? "");
  const [tagText, setTagText] = useState(editing?.tags.join(" ") ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const words = splitTags(tagText);
  const chosen = new Set(words.map((w) => normalizeTag(w)).filter((w): w is string => w !== null));

  const toggle = (tag: string, on: boolean): void => {
    const next = new Set(chosen);
    if (on) next.add(tag);
    else next.delete(tag);
    setTagText([...next].join(" "));
  };

  const submit = async (): Promise<void> => {
    setBusy(true);
    const result = await onSave(text, words);
    setBusy(false);
    if (result === null) {
      setError(null);
      if (editing === null) {
        setText("");
        setTagText("");
      }
      return;
    }
    setError(result);
  };

  const errorText = error === null ? undefined : error === "invalid-text" || error === "invalid-tags" ? t(`jr.error.${error}`) : t("jr.error.generic");
  return (
    <Card>
      <form
        className={styles["form"]}
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <h2 className={styles["feelingName"]}>{editing === null ? t("jr.new") : t("jr.edit")}</h2>
        <label className={styles["label"]}>
          {t("jr.text")}
          <textarea className={styles["textarea"]} value={text} maxLength={JOURNAL_MAX_TEXT} onChange={(e) => setText(e.target.value)} />
          <span className={styles["hint"]}>{fill(t("jr.textHint"), { count: text.length, max: JOURNAL_MAX_TEXT })}</span>
        </label>
        <Field label={t("jr.tags")} hint={t("jr.tagsHint")} value={tagText} onChange={(e) => setTagText(e.target.value)} autoCapitalize="none" autoCorrect="off" {...(words.length > JOURNAL_MAX_TAGS ? { error: t("jr.error.invalid-tags") } : {})} />
        {knownTags.length > 0 && (
          <fieldset className={styles["group"]}>
            <legend className={styles["legend"]}>{t("jr.tagsPick")}</legend>
            <div className={styles["chips"]}>
              {knownTags.slice(0, 12).map((x) => (
                <Chip key={x} selected={chosen.has(x)} onToggle={(on) => toggle(x, on)}>{`#${x}`}</Chip>
              ))}
            </div>
          </fieldset>
        )}
        {errorText !== undefined && (
          <p className={styles["error"]} role="alert">
            {errorText}
          </p>
        )}
        <div className={styles["actions"]}>
          <Button type="submit" busy={busy} disabled={text.trim() === ""}>
            {editing === null ? t("jr.save") : t("jr.saveEdit")}
          </Button>
          {editing !== null && (
            <Button variant="text" onClick={onCancel}>
              {t("jr.cancelEdit")}
            </Button>
          )}
        </div>
      </form>
    </Card>
  );
}
