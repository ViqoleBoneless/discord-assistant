import test from "node:test";
import assert from "node:assert/strict";
import { selectTemplate } from "../src/template-selection.ts";
const everyone = {
  id: "1",
  name: "@everyone",
  color: 0,
  permissions: "1024",
  position: 0,
};
const t = {
  format: "discord-assistant-template",
  version: 1,
  source_guild_id: "1",
  name: "Source",
  roles: [
    everyone,
    { id: "2", name: "Private", color: 0, permissions: "0", position: 1 },
    { id: "3", name: "Unused", color: 0, permissions: "0", position: 2 },
  ],
  channels: [
    {
      id: "4",
      name: "Category",
      type: 4,
      position: 0,
      permission_overwrites: [],
    },
    {
      id: "5",
      name: "Secret",
      type: 0,
      position: 1,
      parent_id: "4",
      permission_overwrites: [{ id: "2", type: 0, allow: "1024", deny: "0" }],
    },
    { id: "6", name: "Other", type: 0, position: 2, permission_overwrites: [] },
  ],
};
test("Kanal seçimi üst kategori ve izin rollerini otomatik korur", () => {
  const selected = selectTemplate(t, ["5"], []);
  assert.deepEqual(
    selected.channels.map((c) => c.id),
    ["4", "5"],
  );
  assert.deepEqual(
    selected.roles.map((r) => r.id),
    ["1", "2"],
  );
  assert.equal(t.channels.length, 3);
});
test("Yalnız rol aktarımı seçilebilir, boş ve bilinmeyen seçim reddedilir", () => {
  assert.equal(selectTemplate(t, [], ["3"]).roles.length, 2);
  assert.throws(() => selectTemplate(t, [], []));
  assert.throws(() => selectTemplate(t, ["99"], []));
});
