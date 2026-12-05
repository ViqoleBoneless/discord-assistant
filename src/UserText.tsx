import { translate } from "./i18n/translate";
import { useContext, type ReactNode } from "react";
import { LanguageContext } from "./i18n/react";

/** Render user data without treating it as interface copy; adds no DOM element. */
export function UserText({children, fallback}: {children: ReactNode; fallback?: string}) {
  const language = useContext(LanguageContext);
  return children || (fallback ? translate(fallback, language) : children);
}
