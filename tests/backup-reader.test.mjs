import test from "node:test";
import assert from "node:assert/strict";
import { relatedBackups, searchBackup } from "../src/backup-reader.ts";

const message = (id, content = "ortak mesaj", name = "Deniz") => ({ id: String(id), content, timestamp: "2026-11-08T12:00:00Z", author: {id: "9", username: name} });
function storeFor(sources, pages) {
  return { get: async id => sources.find(s => s.id === id), async *iteratePages(id) { yield* pages.filter(p => p.job === id); } };
}
test("Ciltler yalnız aynı kaynak ve revizyonda birleşir; kaynak mevcutsa çoğaltılmaz", () => {
  const one = {id: "one", volume: {source: "original", revision: 3, index: 1, total: 2}};
  const two = {id: "two", volume: {...one.volume, index: 2}};
  const old = {id: "old", volume: {...one.volume, revision: 2, index: 2}};
  assert.deepEqual(relatedBackups(one, [one, old, two]).map(s => s.id), ["one", "two"]);
  const original = {id: "original", revision: 3};
  assert.deepEqual(relatedBackups(one, [one, two, original]), [original]);
});
test("Tüm kanallar ve ciltlerde arama doğru toplamı verir, yalnız görünür sayfayı tutar", async () => {
  const sources = [{id: "a", revision: 1}, {id: "b", revision: 2}];
  const pages = [
    {job: "a", channel: "1", messages: Array.from({length: 100}, (_, i) => message(i))},
    {job: "b", channel: "2", messages: Array.from({length: 70}, (_, i) => message(i + 100))},
  ];
  const found = await searchBackup(sources, storeFor(sources, pages), {query: "ORTAK"}, 90, 20);
  assert.equal(found.total, 170);
  assert.equal(found.hits.length, 20);
  assert.equal(found.hits[0].message.id, "90");
  assert.equal(found.hits[19].job, "b");
  const channel = await searchBackup(sources, storeFor(sources, pages), {channel: "2", author: "9", from: "2026-11-08", to: "2026-11-08"});
  assert.equal(channel.total, 70);
  assert.equal((await searchBackup(sources, storeFor(sources, pages), {from: "2026-11-09"})).total, 0);
});

test("Gönderen kimliği aynı adları ayırır, ad değişikliğinde aynı kişiyi korur; ID'ler aranır", async () => {
  const sources = [{id: "a", revision: 1}];
  const one = {...message(100), author: {id: "901", username: "deniz_a", global_name: "Deniz"}};
  const two = {...message(101), author: {id: "902", username: "deniz_b", global_name: "Deniz"}};
  const renamed = {...message(102), author: {...one.author, global_name: "Yeni ad"}};
  const store = storeFor(sources, [{job: "a", channel: "1", messages: [one, two, renamed]}]);
  const result = await searchBackup(sources, store, {});
  assert.equal(result.authors.length, 2);
  assert.equal(result.authors.find(a => a.id === "901").name, "Yeni ad");
  assert.equal((await searchBackup(sources, store, {author: "901"})).total, 2);
  assert.equal((await searchBackup(sources, store, {author: "902"})).total, 1);
  assert.equal((await searchBackup(sources, store, {query: "901"})).total, 2);
  assert.equal((await searchBackup(sources, store, {query: "101"})).total, 1);
  assert.equal((await searchBackup(sources, store, {query: "deniz_b"})).total, 1);
});
test("Arama iptali ve arama sırasında değişen yedek sonuç yayınlamaz", async () => {
  const sources = [{id: "a", revision: 1}], stop = new AbortController();
  stop.abort();
  await assert.rejects(searchBackup(sources, storeFor(sources, []), {}, 0, 50, stop.signal), {name: "AbortError"});
  let revision = 0;
  await assert.rejects(searchBackup(sources, {get: async () => ({revision: revision++}), async *iteratePages() {}}, {}), /değişti/);
});
