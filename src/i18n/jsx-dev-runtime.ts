import { jsxDEV as baseJsxDEV, Fragment } from "react/jsx-dev-runtime";
import { localizedHost, LocalizedFragment } from "./react";
export { Fragment };
export type { JSX } from "./jsx-runtime";
export const jsxDEV: typeof baseJsxDEV = (type, props, key, isStatic, source, self) =>
  baseJsxDEV(type === Fragment ? LocalizedFragment : typeof type === "string" ? localizedHost(type) : type, props, key, isStatic, source, self);
