import type { ReactNode } from "react";
import { List, ListItem } from "./List";
import { Section } from "./Section";
import styles from "./GapList.module.css";

export interface GapListItem {
  /** Stable key of the row (the place that fills the gap). */
  readonly id: string;
  /** What is missing, named by the part of the screen it belongs to; a link (the whole row answers to it) that goes where it is filled. */
  readonly title: ReactNode;
  /** One or more short lines: what is missing and what to do. Never a figure. */
  readonly lines: readonly ReactNode[];
}

export interface GapListProps {
  /** The heading of the list («Still empty», «To complete»). */
  readonly title: string;
  readonly items: readonly GapListItem[];
}

/**
 * What a screen cannot show yet: one quiet list at the end, a row per missing part, saying what is missing and where it is
 * filled. It replaces a card of its own for each empty part: a card is for a figure that exists. Nothing is rendered when
 * there are no gaps, and the count is the meta of the heading.
 */
export function GapList({ title, items }: GapListProps) {
  if (items.length === 0) return null;
  return (
    <Section title={title} meta={String(items.length)}>
      <List label={title}>
        {items.map((item) => (
          <ListItem
            key={item.id}
            title={item.title}
            description={item.lines.map((line, index) => (
              <span key={index}>{line}</span>
            ))}
            action={
              <span className={styles["chevron"]} aria-hidden="true">
                ›
              </span>
            }
          />
        ))}
      </List>
    </Section>
  );
}
