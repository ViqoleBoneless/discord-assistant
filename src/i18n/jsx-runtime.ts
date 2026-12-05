import { jsx as baseJsx, jsxs as baseJsxs, Fragment } from "react/jsx-runtime";
import { localizedHost, LocalizedFragment } from "./react";
export { Fragment };
export type { JSX } from "react/jsx-runtime";
export const jsx: typeof baseJsx = (type, props, key) => baseJsx(type === Fragment ? LocalizedFragment : typeof type === "string" ? localizedHost(type) : type, props, key);
export const jsxs: typeof baseJsxs = (type, props, key) => baseJsxs(type === Fragment ? LocalizedFragment : typeof type === "string" ? localizedHost(type) : type, props, key);
