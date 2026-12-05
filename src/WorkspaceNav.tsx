import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, Search } from "lucide-react";
import { toolGroups } from "./tool-directory";

export function WorkspaceNav({ page, renderPage, onSearch, drawerOpen }: {
  page: string; renderPage: (page: string) => ReactNode; onSearch: () => void; drawerOpen: boolean;
}) {
  const [expanded, setExpanded] = useState<string[]>(() => toolGroups.map(group => group.title));
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const group = toolGroups.find(group => group.pages.some(name => name === page));
    if (group) setExpanded(old => old.includes(group.title) ? old : [...old, group.title]);
  }, [page]);
  useEffect(() => {
    const panel = nav.current;
    const selected = panel?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!panel || !selected || !selected.getClientRects().length) return;
    const bounds = panel.getBoundingClientRect();
    const item = selected.getBoundingClientRect();
    if (item.top < bounds.top) panel.scrollTop += item.top - bounds.top;
    else if (item.bottom > bounds.bottom) panel.scrollTop += item.bottom - bounds.bottom;
  }, [page, expanded, drawerOpen]);
  return <>
    <button className="railSearch" onClick={onSearch}><Search size={16}/><span>Araç bul</span><kbd>Ctrl K</kbd></button>
    <nav ref={nav} aria-label="Çalışma alanı">
      {renderPage("Genel bakış")}
      {toolGroups.map((group, index) => group.pages.length===1 ? <section className="navGroup" key={group.title}>{group.pages.map(renderPage)}</section> : <section className="navGroup" key={group.title}>
        <button className="navGroupToggle" aria-expanded={expanded.includes(group.title)} aria-controls={`nav-group-${index}`} onClick={() => setExpanded(old => old.includes(group.title) ? old.filter(title => title !== group.title) : [...old, group.title])}>
          <span>{group.title}</span><ChevronDown size={14}/>
        </button>
        <div id={`nav-group-${index}`} hidden={!expanded.includes(group.title)}>{group.pages.map(renderPage)}</div>
      </section>)}
    </nav>
    <div className="railUtilities">{renderPage("İşlem merkezi")}{renderPage("Ayarlar")}</div>
  </>;
}
