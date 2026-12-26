// Search inside a long pick list (lots, farmers, containers): every typed
// word must appear in the option, in any order, any case. Pure.

/** Lists this long or longer get a search box. */
export const SEARCH_FROM = 10;

export function filterOptions<T extends { label: string }>(options: T[], query: string): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return options;
  return options.filter((o) => {
    const text = o.label.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}
