import test from "node:test";
import assert from "node:assert/strict";
import {
  discordPages,
  discordView,
  routePage,
  isDiscordPage,
} from "../src/navigation.ts";
import { validRoute, historyRoute } from "../src/task-control.ts";
import { toolLabel } from "../src/tool-directory.ts";

test("Clear tool labels preserve stored routes and task navigation", () => {
  assert.equal(toolLabel("Sunucu çıkıcı"), "Toplu Sunucu İşlemleri");
  assert.equal(toolLabel("Dm Temizleyici"), "DM ve Arkadaşlar");
  assert.equal(toolLabel(routePage("Discord", "Toplu işlemler")), "Toplu Sunucu İşlemleri");
  assert.equal(toolLabel(routePage("Discord", "Arkadaşlar")), "DM ve Arkadaşlar");
  assert.equal(discordView("Sunucu çıkıcı"), "Toplu işlemler");
  assert.equal(discordView("Dm Temizleyici"), "Arkadaşlar");
});
test("Sidebar pages preserve valid persisted Discord routes and round trip", () => {
  for (const page of discordPages) {
    const view = discordView(page);
    assert.ok(validRoute({ page: "Discord", view }), page);
    assert.equal(routePage("Discord", view), page);
    assert.ok(isDiscordPage(page));
  }
  assert.equal(routePage("Discord"), "Konuşmalar");
  assert.equal(routePage("Webhook Studio"), "Webhook Studio");
  assert.equal(isDiscordPage("Discord"), false);
});
test("Old job receipts navigate to separate tools without rewriting their records", () => {
  for (const [title, expected] of [
    ["Toplu rol değişikliği", "Sunucu Yönetimi"],
    ["Toplu sunucudan ayrılma", "Sunucu çıkıcı"],
    ["Emoji aktarımı", "Emojiler"],
    ["Sunucu şablonu aktarımı", "Kopyalayıcı"],
    ["Kanal yedeği", "Konuşmalar"],
  ]) {
    const route = historyRoute({ title, key: "fixture" });
    assert.equal(routePage(route.page, route.view), expected);
  }
});

test("Old server routes resolve to conversations without exposing a duplicate menu", () => {
  assert.equal(routePage("Discord", "Sunucular"), "Konuşmalar");
  assert.equal(discordPages.includes("Sunucular"), false);
  assert.ok(validRoute({page:"Discord",view:"Sunucular"}));
  assert.ok(validRoute({page:"Discord",view:"Konuşmalar",conversation:"dm"}));
  assert.equal(validRoute({page:"Discord",view:"Konuşmalar",conversation:"wrong"}), false);
});

test("Removed template page opens the archive library and validated template IDs reach the cloner",()=>{
 assert.equal(discordPages.includes("Sunucu şablonları"),false);
 assert.equal(routePage("Discord","Sunucu şablonları"),"Kütüphane");
 assert.equal(routePage("Sunucu şablonları"),"Kütüphane");
 assert.ok(validRoute({page:"Discord",view:"Sunucu şablonları"}));
 assert.ok(validRoute({page:"Discord",view:"Şablonlar",template:"a".repeat(64)}));
 assert.equal(validRoute({page:"Discord",view:"Şablonlar",template:"../invalid"}),false);
});
