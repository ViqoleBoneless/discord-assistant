import { parseTemplate, type Template } from "./templates.ts";
export function selectTemplate(
  source: Template,
  channels: string[],
  roles: string[],
  permissions=true,
): Template {
  const t = parseTemplate(source),
    channelIds = new Set(channels),
    roleIds = new Set([...roles, t.source_guild_id]);
  if (
    channels.some((id) => !t.channels.some((c) => c.id === id)) ||
    roles.some((id) => !t.roles.some((r) => r.id === id))
  )
    throw Error("Şablon seçimi kaynakla eşleşmiyor.");
  for (const c of t.channels.filter((c) => channelIds.has(c.id))) {
    if (c.parent_id) channelIds.add(c.parent_id);
  }
  if(permissions)for (const c of t.channels.filter((c) => channelIds.has(c.id)))
    for (const ow of c.permission_overwrites)
      if (ow.type === 0) roleIds.add(ow.id);
  const selected = {
    ...t,
    channels: t.channels.filter((c) => channelIds.has(c.id)).map(c=>permissions?c:{...c,permission_overwrites:[]}),
    roles: t.roles.filter((r) => roleIds.has(r.id)),
  };
  if (!selected.channels.length && selected.roles.length === 1)
    throw Error("Aktarılacak en az bir kanal veya normal rol seç.");
  return parseTemplate(selected);
}
