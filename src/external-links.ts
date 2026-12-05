import { invoke, isTauri } from "@tauri-apps/api/core";

/** Desktop links must go through Windows' registered browser, not WebView popups. */
export function installExternalLinks(onError: (message: string) => void): () => void {
  if (!isTauri()) return () => {};
  const open = (event: MouseEvent) => {
    if (event.button > 1 || event.defaultPrevented) return;
    const anchor = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
    if (!anchor || anchor.hasAttribute("download")) return;
    let url: URL;
    try { url = new URL(anchor.href, location.href); } catch { return; }
    if (!["http:", "https:"].includes(url.protocol) || url.origin === location.origin) return;
    event.preventDefault();
    void invoke("open_external", { url: url.href }).catch(error => onError(String(error)));
  };
  document.addEventListener("click", open, true);
  document.addEventListener("auxclick", open, true);
  return () => {
    document.removeEventListener("click", open, true);
    document.removeEventListener("auxclick", open, true);
  };
}
