import test from "node:test";
import assert from "node:assert/strict";
import { taskControls, historyRoute, validRoute } from "../src/task-control.ts";
test("Etkin işler listesi yalnız bellekte kalır, durdurma tek çağrıdır ve temizlik yeni kaydı silmez", () => {
  let stopped = 0,
    notifications = 0;
  const unsubscribe = taskControls.subscribe(() => notifications++);
  const task = {
    key: "test",
    title: "Yedek",
    detail: "Sahte veri",
    route: { page: "Discord", view: "Yedekler" },
    stop: () => stopped++,
  };
  const release = taskControls.begin(task);
  assert.equal(taskControls.snapshot().length, 1);
  assert.throws(() => taskControls.begin(task), /zaten/);
  taskControls.stop("test");
  taskControls.stop("test");
  assert.equal(stopped, 1);
  assert.equal(taskControls.snapshot()[0].stopping, true);
  release();
  const second = taskControls.begin(task);
  release();
  assert.equal(taskControls.snapshot().length, 1);
  second();
  assert.equal(taskControls.snapshot().length, 0);
  assert.ok(notifications >= 5);
  unsubscribe();
});
test("Kayıtlı işin bağlantısı bir bölüme gider, serbest URL veya komut kabul edilmez", () => {
  assert.deepEqual(historyRoute({ title: "Toplu DM", key: "dm-1" }), {
    page: "Discord",
    view: "Toplu DM",
  });
  assert.deepEqual(
    historyRoute({ title: "Sunucu şablonu aktarımı", key: "1" }),
    { page: "Discord", view: "Şablonlar" },
  );
  assert.equal(validRoute({ page: "https://evil.test" }), false);
  assert.equal(validRoute({ page: "Discord", view: "shell" }), false);
  assert.equal(validRoute({ page: "Discord", backup: "../../token" }), false);
  assert.deepEqual(
    historyRoute({
      title: "Webhook gönderimi",
      key: "1",
      route: { page: "bad" },
    }),
    { page: "Webhook Studio" },
  );
});
