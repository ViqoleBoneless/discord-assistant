import { invoke, isTauri } from "@tauri-apps/api/core";
import { detectLanguage } from "./policy";
export { detectLanguage } from "./policy";
export type Language = "tr" | "en";
export const languageKey = "discordasistan.language";

export function savedLanguage(): Language | null {
  try {
    const value = localStorage.getItem(languageKey);
    return value === "tr" || value === "en" ? value : null;
  } catch { return null; }
}

export function browserLanguage(): Language {
  try { return detectLanguage(navigator.languages || [navigator.language], Intl.DateTimeFormat().resolvedOptions().timeZone); }
  catch { return "en"; }
}

let language: Language = savedLanguage() || browserLanguage();
let manual = savedLanguage() !== null;
const listeners = new Set<() => void>();
export const getLanguage = () => language;
export const getLocale = () => language === "tr" ? "tr-TR" : "en-US";
export const subscribeLanguage = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
export function setLanguage(next: Language, remember = true) {
  if (next !== "tr" && next !== "en") return;
  if (remember) {
    manual = true;
    try { localStorage.setItem(languageKey, next); } catch { /* Private browsing may block storage. */ }
  }
  language = next;
  if (typeof document !== "undefined") document.documentElement.lang = next;
  listeners.forEach(listener => listener());
}

export async function initializeLanguage() {
  if (typeof document !== "undefined") document.documentElement.lang = language;
  if (manual) return;
  try {
    if (!isTauri()) return;
    const region = await Promise.race([
      invoke<string | null>("system_region"),
      new Promise<null>(resolve => setTimeout(() => resolve(null), 1200)),
    ]);
    // A manual choice made while the native query was pending always wins.
    if (!manual && region && /^[A-Z]{2}$/.test(region)) setLanguage(region === "TR" ? "tr" : "en", false);
  } catch { /* Offline/browser builds use local browser settings. */ }
}

if (typeof window !== "undefined") window.addEventListener("storage", event => {
  if (event.key === languageKey && (event.newValue === "tr" || event.newValue === "en")) {
    manual = true;
    setLanguage(event.newValue, false);
  }
});
