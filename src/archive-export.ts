import { saveBlob } from "./file-save.ts";
export type ArchiveText = { author: string; text: string; date: string };
export function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
}
export function transcript(title: string, messages: ArchiveText[]) {
  return (
    '<!doctype html><html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
    escapeHtml(title) +
    "</title><style>body{font:16px/1.6 system-ui,sans-serif;max-width:900px;padding:32px;margin:auto;background:#f6f5f1;color:#20242c}article{border-bottom:1px solid #ccc;padding:16px 0}p{white-space:pre-wrap;overflow-wrap:anywhere}time{display:block;color:#555;font-size:13px}h1{overflow-wrap:anywhere}</style><h1>" +
    escapeHtml(title) +
    "</h1><p>" +
    messages.length +
    " mesaj</p>" +
    messages
      .map(
        (m) =>
          "<article><strong>" +
          escapeHtml(m.author) +
          "</strong><time>" +
          escapeHtml(m.date) +
          "</time><p>" +
          escapeHtml(m.text) +
          "</p></article>",
      )
      .join("") +
    "</html>"
  );
}
export function downloadHtml(title: string, rows: ArchiveText[]) {
  return saveBlob("sohbet-arsivi.html", new Blob([transcript(title, rows)], {type:"text/html;charset=utf-8"}));
}
