import type { ParseIssue } from "@sinew/domain";

/*
  The script parser words its problems in English only (it is the domain, and the domain has no language). The screens say them in the person's
  language: each message of the parser is matched here and rewritten with its numbers and quoted text carried over. A message that is not in
  the table (a new one in the parser) is shown as the parser wrote it, marked as English: the unit test feeds the parser one script per message
  and fails if one is not translated, so the table cannot fall behind silently.
*/

const TABLE: readonly (readonly [RegExp, string])[] = [
  [/^The script is too long \(max (\d+) characters\)\.$/, "Lo script è troppo lungo (al massimo $1 caratteri)."],
  [/^Line too long \(max (\d+) characters\)\.$/, "Riga troppo lunga (al massimo $1 caratteri)."],
  [/^Control characters are not allowed\.$/, "I caratteri di controllo non sono ammessi."],
  [/^Unknown escape: use \\" or \\\\ inside quotes\.$/, 'Sequenza non riconosciuta: dentro le virgolette usa \\" oppure \\\\.'],
  [/^Unterminated quote: add the closing "\.$/, 'Virgolette non chiuse: aggiungi la virgoletta finale ".'],
  [/^Text too long \(max (\d+) characters\)\.$/, "Testo troppo lungo (al massimo $1 caratteri)."],
  [/^Missing '\)' for this block\.$/, "Manca ')' per questo blocco."],
  [/^Unmatched '\)'\.$/, "')' senza il blocco che chiude."],
  [/^Unexpected '\('\. A block starts with .*$/, "'(' inatteso. Un blocco inizia con 'Nx (', 'emom 10m (', 'amrap 10m (' o 'circuit 3x ('."],
  [/^Unexpected '\('\. Blocks need a header such as '5x \(' in front of the bracket\.$/, "'(' inatteso. Davanti alla parentesi serve un'intestazione come '5x ('."],
  [/^(\S+) needs a length in whole minutes, for example '(\S+) 12m \('\.$/, "$1 vuole una durata in minuti interi, per esempio '$2 12m ('."],
  [/^Minutes must be between 1 and 600\.$/, "I minuti devono essere tra 1 e 600."],
  [/^circuit needs a number of rounds, for example 'circuit 3x \('\.$/, "circuit vuole il numero di giri, per esempio 'circuit 3x ('."],
  [/^Repetitions must be between 1 and (\d+)\.$/, "Le ripetizioni devono essere tra 1 e $1."],
  [/^Expected '\(' on the same line to open the block\.$/, "Mi aspettavo '(' sulla stessa riga per aprire il blocco."],
  [/^Blocks are nested too deeply \(max (\d+) levels\)\.$/, "Blocchi annidati troppo in profondità (al massimo $1 livelli)."],
  [/^Too many repetitions overall \(max (\d+) with nested repeats\)\.$/, "Troppe ripetizioni in tutto (al massimo $1 con i blocchi annidati)."],
  [/^Unexpected text after '\)'\. Put a new step on a new line or separate with a comma\.$/, "Testo inatteso dopo ')'. Metti un nuovo passo su una nuova riga o separalo con una virgola."],
  [/^Empty block: add at least one step\.$/, "Blocco vuoto: aggiungi almeno un passo."],
  [/^A step cannot start with text\. Start with a duration \(10m\), a distance \(400mtr\), 'rest' or sets x reps \(3x8\)\.$/, "Un passo non può iniziare con del testo. Inizia con una durata (10m), una distanza (400mtr), 'rest' o serie x ripetizioni (3x8)."],
  [/^Expected '\(' after (.+) to open a repeated block, or write sets and reps such as 3x8\.$/, "Mi aspettavo '(' dopo $1 per aprire un blocco ripetuto, oppure scrivi serie e ripetizioni come 3x8."],
  [/^Unknown step (".*"|\S+)\. Start with a duration \(10m\), a distance \(400mtr\), 'rest' or sets x reps \(3x8\)\.$/, "Passo sconosciuto $1. Inizia con una durata (10m), una distanza (400mtr), 'rest' o serie x ripetizioni (3x8)."],
  [/^(.+) needs a duration such as 90s or 2m\.$/, "$1 vuole una durata come 90s o 2m."],
  [/^(".*"|\S+) is not a duration\. Use h, m and s, for example 90s, 2m or 1h30m\.$/, "$1 non è una durata. Usa h, m e s, per esempio 90s, 2m o 1h30m."],
  [/^Duration must be between 1 second and 24 hours\.$/, "La durata deve essere tra 1 secondo e 24 ore."],
  [/^Unexpected (".*"|\S+) after the rest\.$/, "$1 inatteso dopo il recupero."],
  [/^Metres must be whole numbers \(use km for decimals, for example 1\.5km\)\.$/, "I metri devono essere numeri interi (per i decimali usa km, per esempio 1.5km)."],
  [/^Distance must be between 1 metre and 1000 km\.$/, "La distanza deve essere tra 1 metro e 1000 km."],
  [/^Zone must be Z1 to Z7\.$/, "La zona deve essere da Z1 a Z7."],
  [/^After a percentage write ftp, pace or hr, for example '95% pace'\.$/, "Dopo una percentuale scrivi ftp, pace o hr, per esempio '95% pace'."],
  [/^Percentage must be above 0 and at most (\d+)\.$/, "La percentuale deve essere sopra 0 e al massimo $1."],
  [/^rpe needs a number from 1 to 10\.$/, "rpe vuole un numero da 1 a 10."],
  [/^Unexpected (".*"|\S+)\. After the duration expect a target \(Z3, 95% pace, rpe 7\) and an optional "label"\.$/, 'Inatteso $1. Dopo la durata ci si aspetta un obiettivo (Z3, 95% pace, rpe 7) e un "nome" facoltativo.'],
  [/^Sets must be between 1 and (\d+)\.$/, "Le serie devono essere tra 1 e $1."],
  [/^Hold time must be between 1 second and 24 hours\.$/, "Il tempo di tenuta deve essere tra 1 secondo e 24 ore."],
  [/^Reps must be between 1 and (\d+)\.$/, "Le ripetizioni devono essere tra 1 e $1."],
  [/^Missing exercise name after the sets and reps, for example '3x8 Pull-up'\.$/, "Manca il nome dell'esercizio dopo serie e ripetizioni, per esempio '3x8 Pull-up'."],
  [/^Exercise name too long \(max (\d+) characters\)\.$/, "Nome dell'esercizio troppo lungo (al massimo $1 caratteri)."],
  [/^Only one note per exercise\.$/, "Una sola nota per esercizio."],
  [/^The load is already set for this exercise\.$/, "Il carico è già indicato per questo esercizio."],
  [/^Load must be at most (\d+) kg\.$/, "Il carico deve essere al massimo $1 kg."],
  [/^%1RM must be above 0 and at most (\d+)\.$/, "La %1RM deve essere sopra 0 e al massimo $1."],
  [/^rir needs a number from 0 to (\d+)\.$/, "rir vuole un numero da 0 a $1."],
  [/^rir is already set for this exercise\.$/, "rir è già indicato per questo esercizio."],
  [/^rest is already set for this exercise\.$/, "rest è già indicato per questo esercizio."],
  [/^Unexpected (".*"|\S+)\. After the exercise name use a load \(\+10kg, 70%1RM, bw\), rir N, rest 90s or a "note"\.$/, 'Inatteso $1. Dopo il nome dell\'esercizio usa un carico (+10kg, 70%1RM, bw), rir N, rest 90s o una "nota".'],
  [/^The title after # is empty\.$/, "Il titolo dopo # è vuoto."],
  [/^Title too long \(max (\d+) characters\)\.$/, "Titolo troppo lungo (al massimo $1 caratteri)."],
  [/^The script has no steps\.$/, "Lo script non ha passi."],
];

export interface IssueText {
  readonly text: string;
  /** False when the message is the parser's own English (not in the table or the screen is in English): the page marks it as such. */
  readonly translated: boolean;
}

/** The problem as the person's language says it. */
export function issueText(issue: ParseIssue, locale: "it" | "en"): IssueText {
  if (locale === "en") return { text: issue.message, translated: true };
  for (const [pattern, italian] of TABLE) {
    const match = pattern.exec(issue.message);
    if (match !== null) return { text: italian.replace(/\$(\d)/g, (_all, n: string) => match[Number(n)] ?? ""), translated: true };
  }
  return { text: issue.message, translated: false };
}
