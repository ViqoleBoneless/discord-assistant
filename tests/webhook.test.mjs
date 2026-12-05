import assert from "node:assert/strict";
import test from "node:test";
import { parseDraft, validate } from "../src/webhook.ts";

test("Klasik v1 taslağı tüm embedleriyle korunur", () => {
  const draft = {
    content: "Duyuru",
    allowed_mentions: { parse: [] },
    embeds: [
      {
        author: { name: "Editör" },
        color: 0,
        fields: [{ name: "Saat", value: "20.00", inline: true }],
      },
      {
        description: "Program",
        timestamp: "2024-02-29T12:00:00Z",
        footer: { text: "Topluluk" },
      },
    ],
  };
  assert.deepEqual(parseDraft("\uFEFF" + JSON.stringify(draft)), draft);
});

test("Karakter sınırları ve birden fazla embed için toplam", () => {
  assert.doesNotThrow(() => validate({ content: "📚".repeat(2000) }));
  assert.throws(() => validate({ content: "📚".repeat(2001) }), /2000/);
  assert.doesNotThrow(() =>
    validate({
      embeds: [
        { description: "a".repeat(3000) },
        { description: "b".repeat(3000) },
      ],
    }),
  );
  assert.throws(
    () =>
      validate({
        embeds: [
          { description: "a".repeat(3000) },
          { description: "b".repeat(3001) },
        ],
      }),
    /6000/,
  );
});

test("Desteklenmeyen alanlar ve bozuk embedler sessizce kaybolmaz", () => {
  for (const draft of [
    { content: "x", components: [] },
    { embeds: [{ title: "x", url: "javascript:alert(1)" }] },
    { embeds: [{ title: "x", timestamp: "2025-02-29T12:00:00Z" }] },
    { embeds: [{ fields: [{ name: "Ad", value: "" }] }] },
    { embeds: [{ color: 33 }] },
  ]) {
    assert.throws(() => validate(draft));
  }
});
