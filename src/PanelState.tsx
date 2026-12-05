import type { ReactNode } from "react";
import { AlertCircle, Archive, LoaderCircle, type LucideIcon } from "lucide-react";

export function PanelState({
  title,
  text,
  action,
  icon = Archive,
  kind = "empty",
}: {
  title: string;
  text?: string;
  action?: ReactNode;
  icon?: LucideIcon;
  kind?: "empty" | "loading" | "error";
}) {
  const Icon = kind === "loading" ? LoaderCircle : kind === "error" ? AlertCircle : icon;
  return (
    <div className="panelState" data-kind={kind}>
      <Icon size={21} aria-hidden="true" />
      <div role={kind === "error" ? "alert" : "status"}>
        <strong>{title}</strong>
        {text && <p>{text}</p>}
      </div>
      {action}
    </div>
  );
}
