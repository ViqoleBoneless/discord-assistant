export function searchMatch(text: string, query: string) {
  const fold = (s: string) => s.toLocaleLowerCase("tr").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replaceAll("ı", "i");
  return fold(text).includes(fold(query.trim()));
}
export function selectVisible(current: Set<string>, ids: string[], action: "all" | "invert" | "clear") {
  if (action === "clear") return new Set<string>();
  const next = new Set(current);
  for (const id of ids) action === "invert" && next.has(id) ? next.delete(id) : next.add(id);
  return next;
}
