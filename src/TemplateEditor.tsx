import { UserText } from "./UserText";
import { useState } from "react";
import { parseTemplate, type Template } from "./templates";
import { selectTemplate } from "./template-selection";
import { SelectionToolbar } from "./Pickers";
export function TemplateEditor({
  template,
  busy,
  onChange,
}: {
  template: Template;
  busy: boolean;
  onChange: (t: Template) => void;
}) {
  const [channels, setChannels] = useState(
      () => new Set(template.channels.map((c) => c.id)),
    ),
    [roles, setRoles] = useState(
      () => new Set(template.roles.map((r) => r.id)),
    ),
    [permissions, setPermissions] = useState(true),
    [error, setError] = useState("");
  function apply() {
    try {
      const next = selectTemplate(template, [...channels], [...roles], permissions);
      setChannels(new Set(next.channels.map((channel) => channel.id)));
      setRoles(new Set(next.roles.map((role) => role.id)));
      onChange(next);
      setError(
        "Seçim uygulandı. Üst kategoriler ve kanal izinlerinin gerektirdiği roller otomatik korundu.",
      );
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function rename(kind: "channels" | "roles", id: string, value: string) {
    try {
      const next = {
        ...template,
        [kind]: template[kind].map((item) =>
          item.id === id ? { ...item, name: value } : item,
        ),
      };
      onChange(parseTemplate(next));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const editableRoles = template.roles.filter(
    (role) => role.id !== template.source_guild_id && !role.managed,
  );
  return (
    <details className="templateEditor">
      <summary>Şablon kapsamını düzenle</summary>
      <p className="resourceHint">
        Seçimi uygula, şablonu daraltır. Üst kategoriler ve izin bağımlılıkları
        korunur. Tam kaynağa dönmek için kaynağı yeniden oku.
      </p>
      <label className="checkLabel">
        <input
          type="checkbox"
          disabled={busy}
          checked={permissions}
          onChange={(e) => setPermissions(e.target.checked)}
        />
        Kanal özel izinlerini aktar
      </label>
      <p className="resourceHint">
        Kapalıysa oluşturulan kanallar hedefin temel/kategori izinlerini
        devralır.
      </p>
      {([
        { kind: "channels", title: "Kanallar", items: template.channels, selected: channels, setSelected: setChannels, placeholder: "Yeni kanal adı" },
        { kind: "roles", title: "Roller", items: editableRoles, selected: roles, setSelected: setRoles, placeholder: "Yeni rol adı" },
      ] as const).map(({ kind, title, items, selected, setSelected, placeholder }) => (
        <section key={kind}>
          <h4>{title}</h4>
          <SelectionToolbar
            selected={selected}
            ids={items.map((item) => item.id)}
            onChange={setSelected}
            disabled={busy}
          />
          {items.map((item) => (
            <div className="templateScopeRow" key={item.id}>
              <label className="checkLabel">
                <input
                  aria-label={kind === "channels" ? item.name + " kanalını seç" : undefined}
                  type="checkbox"
                  disabled={busy}
                  checked={selected.has(item.id)}
                  onChange={() =>
                    setSelected((old) => {
                      const next = new Set(old);
                      next.has(item.id) ? next.delete(item.id) : next.add(item.id);
                      return next;
                    })
                  }
                />
                <span><UserText>{item.name}</UserText></span>
              </label>
              <input
                aria-label={item.name + " yeni adı"}
                type="text"
                disabled={busy}
                placeholder={placeholder}
                maxLength={100}
                onBlur={(e) => {
                  const value = e.currentTarget.value;
                  if (value.trim() && value !== item.name) rename(kind, item.id, value);
                  e.currentTarget.value = "";
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur();
                }}
              />
            </div>
          ))}
        </section>
      ))}
      <button className="textButton" disabled={busy} onClick={apply}>
        Seçimi uygula
      </button>
      <p className="workspaceStatus" role="status">
        {error}
      </p>
    </details>
  );
}
