import { useSyncExternalStore } from "react";
import { getLanguage, subscribeLanguage, setLanguage } from "./i18n/language";
import "./language.css";

export function LanguageSwitch({login = false}: {login?: boolean}) {
  const language = useSyncExternalStore(subscribeLanguage, getLanguage, getLanguage);
  return <div className={"languageSwitch" + (login ? " languageSwitchLogin" : "")} role="group" aria-label="Language / Dil" translate="no">
    <button type="button" lang="tr" aria-label="Türkçe" aria-pressed={language === "tr"} onClick={() => setLanguage("tr")}>TR</button>
    <span aria-hidden="true">/</span>
    <button type="button" lang="en" aria-label="English" aria-pressed={language === "en"} onClick={() => setLanguage("en")}>EN</button>
  </div>;
}
