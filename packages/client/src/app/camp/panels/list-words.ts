/** A list in a sentence's words: "a", "a and b", "a, b and c"; nothing for an empty one. */
export const listWords = (items: readonly string[]) => (items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);
