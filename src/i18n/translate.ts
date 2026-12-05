import english from "./en.json";
import studios from "./studios.en.json";
import { getLanguage, type Language } from "./language";

const dictionary: Record<string, string> = {...english,...studios};
const normalize = (text: string) => text.replace(/\s+/g, " ").trim();
// Source strings are retained as keys. Routing, confirmations and API values stay Turkish.
// Long fragments cover messages assembled with counts/names without translating individual words.
const fragments = Object.keys(dictionary).filter(key => key.length >= 14 && !/[<>]/.test(key))
  .sort((a, b) => b.length - a.length);

export function translate(text: string, language: Language = getLanguage()): string {
  if (language === "tr" || !text.trim()) return text;
  const key = normalize(text);
  if (Object.hasOwn(dictionary, key)) {
    return text.replace(/\S[\s\S]*\S|\S/, dictionary[key]);
  }
  // For generated UI summaries, preserve interpolated names/IDs and translate known copy only.
  let output = text;
  for (const fragment of fragments) {
    const at = output.indexOf(fragment);
    if (at < 0) continue;
    const before = output[at - 1], after = output[at + fragment.length];
    if ((before && /[\p{L}]/u.test(before)) || (after && /[\p{L}]/u.test(after))) continue;
    output = output.slice(0, at) + dictionary[fragment] + output.slice(at + fragment.length);
  }
  return output;
}
