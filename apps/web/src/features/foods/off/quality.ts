/**
 * What Open Food Facts says about a product beyond its nutrients (SNW-498): the NOVA group and the additives it declares. Shown with their
 * source and as they are: no score of our own, no verdict on health.
 */

/** `en:e330` is «E330»; `en:sorbic-acid` is «sorbic acid»; a tag without a language prefix is read the same way. */
export function additiveName(tag: string): string {
  const name = tag.includes(":") ? tag.slice(tag.indexOf(":") + 1) : tag;
  return /^e\d{3,4}[a-z]?$/i.test(name) ? name.toUpperCase() : name.replaceAll("-", " ");
}

/** The additives of a product as a list of readable names, without repeats, in the order given. */
export function additiveNames(tags: readonly string[]): readonly string[] {
  return [...new Set(tags.map(additiveName).filter((name) => name !== ""))];
}
