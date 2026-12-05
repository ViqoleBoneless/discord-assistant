/** React-owned localization: no DOM mutations, extra elements or remounts. */
import { createContext, createElement, Fragment, useContext, useSyncExternalStore, type ReactNode, type ElementType } from "react";
import { getLanguage, subscribeLanguage, type Language } from "./language";
import { translate } from "./translate";

export const LanguageContext = createContext<Language>(getLanguage());
const Untranslated = createContext(false);
export function LanguageProvider({children}: {children: ReactNode}) {
  const language = useSyncExternalStore(subscribeLanguage, getLanguage, getLanguage);
  return createElement(LanguageContext.Provider, {value: language}, children);
}
const translatedAttributes = ["title", "placeholder", "aria-label", "alt", "aria-description"];
const hosts = new Map<string, ElementType>();
function textChildren(children: ReactNode, language: Language): ReactNode {
  if (typeof children === "string") return translate(children, language);
  if (Array.isArray(children)) return children.map(child => textChildren(child, language));
  return children;
}
export function LocalizedFragment({children}: {children?: ReactNode}) {
  const language = useContext(LanguageContext);
  const disabled = useContext(Untranslated);
  return createElement(Fragment, null, disabled ? children : textChildren(children, language));
}
export function localizedHost(tag: string): ElementType {
  let component = hosts.get(tag);
  if (component) return component;
  component = function LocalizedElement(props: Record<string, any>) {
    const language = useContext(LanguageContext);
    const inherited = useContext(Untranslated);
    const disabled = ["pre", "code"].includes(tag) || props.translate === "no" || (props.translate !== "yes" && inherited);
    const next = {...props};
    if (!disabled && !["script", "style", "textarea"].includes(tag)) {
      next.children = textChildren(props.children, language);
      for (const attr of translatedAttributes) if (typeof props[attr] === "string") next[attr] = translate(props[attr], language);
      // The implicit value of an <option> must remain stable when its label changes.
      if (tag === "option" && props.value === undefined && typeof props.children === "string") next.value = props.children;
    }
    const node = createElement(tag, next);
    return disabled !== inherited ? createElement(Untranslated.Provider, {value: disabled}, node) : node;
  };
  hosts.set(tag, component);
  return component;
}
