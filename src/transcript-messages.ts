import type { BackupAsset } from "./backups.ts";
import type { Message } from "./discord.ts";
import { previewMarkdown, type Inline } from "./preview-markdown.ts";

export const escapeTranscript = (value: unknown): string =>
  String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]!);
const e = escapeTranscript;

function safeUrl(value: unknown) {
  if (typeof value !== "string") return "";
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? e(url.href) : "";
  } catch {
    return "";
  }
}

type ArchiveObject = Record<string, unknown>;
function object(value: unknown): ArchiveObject {
  return value && typeof value === "object" ? value as ArchiveObject : {};
}
function records(value: unknown, limit = 100) {
  return Array.isArray(value)
    ? value.slice(0, limit).filter(item => item && typeof item === "object").map(object) : [];
}

function inlineText(text = "", mentions?: Map<string, string>, allowLinks = true) {
  const tokens = /<(@[!&]?|#)(\d{1,20})>|<(https:\/\/[^\s<>]+)>|(https:\/\/[^\s<>]+)/g;
  let html = "", offset = 0;
  for (const match of text.matchAll(tokens)) {
    html += e(text.slice(offset, match.index));
    const [token, kind, id, wrappedUrl, bareUrl] = match;
    offset = match.index + token.length;
    if (kind) {
      html += `<span class="mention">${kind === "#" ? "#" : "@"}${e(mentions?.get(id) || id)}</span>`;
      continue;
    }
    if (!allowLinks) {
      html += e(token);
      continue;
    }
    const textUrl = wrappedUrl || bareUrl.replace(/[.,;:!?]+$/, "");
    const href = safeUrl(textUrl);
    html += href
      ? `<a href="${href}" target="_blank" rel="noopener noreferrer">${e(textUrl)}</a>${wrappedUrl ? "" : e(bareUrl.slice(textUrl.length))}`
      : e(token);
  }
  return html + e(text.slice(offset));
}

function inline(nodes: Inline[] = [], mentions?: Map<string, string>, allowLinks = true): string {
  return nodes.map(node => {
    const children = () => inline(node.children, mentions, allowLinks);
    switch (node.kind) {
      case "code": return `<code>${e(node.text)}</code>`;
      case "link": {
        const url = allowLinks ? safeUrl(node.url) : "";
        return url
          ? `<a href="${url}" target="_blank" rel="noopener noreferrer">${inline(node.children, mentions, false)}</a>`
          : inline(node.children, mentions, false);
      }
      case "bolditalic": return `<strong><em>${children()}</em></strong>`;
      case "strong": return `<strong>${children()}</strong>`;
      case "underline": return `<u>${children()}</u>`;
      case "strike": return `<s>${children()}</s>`;
      case "em": return `<em>${children()}</em>`;
      case "spoiler": return `<details class="spoiler"><summary>Spoiler</summary>${children()}</details>`;
      default: return inlineText(node.text, mentions, allowLinks);
    }
  }).join("");
}

export function transcriptMarkdown(value: unknown, mentions?: Map<string, string>): string {
  if (!value) return "";
  return previewMarkdown(String(value)).map(block => {
    const content = () => inline(block.children, mentions);
    switch (block.kind) {
      case "codeblock": return `<pre><code>${e(block.text)}</code></pre>`;
      case "heading": {
        const level = (block.level || 1) + 2;
        return `<h${level}>${content()}</h${level}>`;
      }
      case "subtext": return `<div class="subtext">${content()}</div>`;
      case "quote": return `<blockquote>${content()}</blockquote>`;
      case "list": {
        const tag = block.ordered ? "ol" : "ul";
        return `<${tag}>${block.lines?.map(line => `<li>${inline(line, mentions)}</li>`).join("")}</${tag}>`;
      }
      case "blank": return '<div class="markdownBlank"></div>';
      default: return `<div class="markdownLine">${content()}</div>`;
    }
  }).join("");
}

function localPath(asset: BackupAsset) {
  return e(asset.key.split("/").map(segment => encodeURIComponent(segment)).join("/"));
}
function localMedia(url: unknown, assets: BackupAsset[]) {
  if (typeof url !== "string") return;
  return assets.find(asset => asset.status === "saved" &&
    (asset.url === url || "attachment://" + asset.name === url));
}
function mediaPreview(asset: BackupAsset, alt = asset.name) {
  const path = localPath(asset);
  if (/\.(png|jpe?g|gif|webp|avif|bmp)$/i.test(asset.name))
    return `<img loading="lazy" src="${path}" alt="${e(alt)}">`;
  if (/\.(mp3|ogg|wav|m4a|flac)$/i.test(asset.name))
    return `<audio controls preload="none" src="${path}"></audio>`;
  if (/\.(mp4|webm|mov)$/i.test(asset.name))
    return `<video controls preload="none" src="${path}"></video>`;
  return "";
}
function attachment(asset: BackupAsset) {
  if (asset.status !== "saved") {
    return `<p class="attachment unavailable">${e(asset.name)} · ${e(asset.error || asset.status)}</p>`;
  }
  return `<div class="attachment">${mediaPreview(asset)}<div class="fileInfo">
    <a download="${e(asset.name)}" href="${localPath(asset)}">${e(asset.name)}</a><small>${(asset.size / 1024).toFixed(1)} KB</small>
  </div></div>`;
}

function colorStyle(color: unknown) {
  return typeof color === "number" && Number.isInteger(color) && color >= 0 && color <= 0xffffff
    ? ` style="--card-accent:#${color.toString(16).padStart(6, "0")}"` : "";
}

function embedCard(embed: ArchiveObject, media: BackupAsset[], mentions: Map<string, string>) {
  const author = object(embed.author).name;
  const footer = object(embed.footer).text;
  const url = safeUrl(embed.url);
  const title = e(embed.title);
  const thumbnailUrl = object(embed.thumbnail).url;
  const imageUrl = object(embed.image).url;
  const thumbnail = localMedia(thumbnailUrl, media);
  const image = localMedia(imageUrl, media);
  return `<section class="embed"${colorStyle(embed.color)}>
    ${thumbnail ? `<div class="embedThumb">${mediaPreview(thumbnail)}</div>` : ""}
    ${author ? `<small class="embedAuthor">${e(author)}</small>` : ""}
    ${title ? `<h3>${url ? `<a href="${url}" target="_blank" rel="noopener noreferrer">${title}</a>` : title}</h3>` : ""}
    ${embed.description ? `<div class="richText">${transcriptMarkdown(embed.description, mentions)}</div>` : ""}
    <div class="embedFields">${records(embed.fields, 25).map(field =>
      `<div class="embedField${field.inline ? " isInline" : ""}"><strong>${e(field.name)}</strong><div class="richText">${transcriptMarkdown(field.value, mentions)}</div></div>`).join("")}</div>
    ${image ? mediaPreview(image) : mediaLink(imageUrl, "Görseli aç")}
    ${!thumbnail && !imageUrl ? mediaLink(thumbnailUrl, "Küçük resmi aç") : ""}
    ${footer ? `<small class="embedFooter">${e(footer)}</small>` : ""}
  </section>`;
}

function mediaLink(url: unknown, label: string) {
  const href = safeUrl(url);
  return href ? `<a class="mediaLink" href="${href}" target="_blank" rel="noopener noreferrer">${e(label)}</a>` : "";
}

function archivedMedia(value: unknown, media: BackupAsset[], description: unknown) {
  const url = object(value).url;
  const asset = localMedia(url, media);
  return asset ? mediaPreview(asset, String(description || asset.name)) || attachment(asset)
    : mediaLink(url, String(description || "Medyayı aç")) || `<span class="componentMediaLabel">${e(description || "Arşivlenmemiş medya")}</span>`;
}

function components(value: unknown, media: BackupAsset[], mentions: Map<string, string>, depth = 0): string {
  if (depth > 8) return "";
  return records(value).map(component => {
    const children = () => components(component.components, media, mentions, depth + 1);
    const label = e(component.label || component.name);
    const url = safeUrl(component.url);
    switch (component.type) {
      case 1: return `<div class="componentActions">${children()}</div>`;
      case 2: return url && !component.disabled
        ? `<a class="componentButton" href="${url}" target="_blank" rel="noopener noreferrer">${label || "Bağlantı"}</a>`
        : `<span class="componentButton" data-style="${e(component.style)}">${label || e(object(component.emoji).name) || "Düğme"}</span>`;
      case 3:
      case 5:
      case 6:
      case 7:
      case 8: {
        const options = records(component.options, 25);
        const placeholder = e(component.placeholder || "Seçim menüsü");
        return options.length
          ? `<details class="componentSelect"><summary>${placeholder}</summary><ul>${options.map(option => `<li>${e(option.label)}${option.description ? `<small>${e(option.description)}</small>` : ""}</li>`).join("")}</ul></details>`
          : `<span class="componentSelect">${placeholder}</span>`;
      }
      case 9: return `<div class="componentSection"><div>${children()}</div>${components([component.accessory], media, mentions, depth + 1)}</div>`;
      case 10: return `<div class="richText">${transcriptMarkdown(component.content, mentions)}</div>`;
      case 11: return `<div class="componentThumb">${archivedMedia(component.media, media, component.description)}</div>`;
      case 12: return `<div class="componentGallery">${records(component.items, 10).map(item =>
        `<figure>${archivedMedia(item.media, media, item.description)}</figure>`).join("")}</div>`;
      case 13: return `<div class="componentFile">${archivedMedia(component.file, media, component.name)}</div>`;
      case 14: return `<div class="componentSeparator${component.divider === false ? "" : " withLine"}${component.spacing === 2 ? " isLarge" : ""}"></div>`;
      case 17: return `<section class="componentCard"${colorStyle(component.accent_color)}>${children()}</section>`;
      default: return `${component.content ? transcriptMarkdown(component.content, mentions) : label}${children()}`;
    }
  }).join("");
}

const fullTime = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", timeStyle: "short" });
const clockTime = new Intl.DateTimeFormat("tr-TR", { timeStyle: "short" });
const dayLabel = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", year: "numeric" });

export function transcriptDay(timestamp: string) {
  const date = new Date(timestamp);
  return Number.isFinite(date.getTime()) ? dayLabel.format(date) : "";
}

export function transcriptMessage(message: Message, assets: BackupAsset[], avatar?: string): string {
  const author = String(message.author.global_name || message.author.username);
  const mentions = new Map(records(message.mentions).map(user => [String(user.id), String(user.global_name || user.username || user.id)]));
  for (const channel of records(message.mention_channels)) mentions.set(String(channel.id), String(channel.name || channel.id));
  const reference = object(message.referenced_message);
  const referenceAuthor = object(reference.author);
  const referenceId = String(reference.id || object(message.message_reference).message_id || "");
  const replyText = referenceAuthor.username
    ? `Yanıt: ${e(referenceAuthor.global_name || referenceAuthor.username)} <span>${e(reference.content ? "· " + String(reference.content).slice(0, 240) : "")}</span>`
    : referenceId ? `Yanıtlanan mesaj: ${e(referenceId)}` : "";
  const reply = replyText ? `<div class="reply">${/^\d{1,20}$/.test(referenceId) ? `<a href="#message-${referenceId}">${replyText}</a>` : replyText}</div>` : "";
  const date = new Date(message.timestamp);
  const time = Number.isFinite(date.getTime())
    ? `<time datetime="${e(message.timestamp)}" title="${e(fullTime.format(date))}">${e(clockTime.format(date))}</time>` : "";
  const initials = Array.from(author.trim()).slice(0, 2).join("").toLocaleUpperCase("tr");
  const avatarTone = Number(String(message.author.id ?? "").slice(-3)) % 6 || 0;
  const reactions = records(message.reactions).map(reaction =>
    `<span>${e(object(reaction.emoji).name || "Tepki")} <b>${e(reaction.count)}</b></span>`).join("");
  return `<article class="transcriptMessage" id="message-${e(message.id)}">
    <span class="avatar" data-tone="${avatarTone}" aria-hidden="true">${e(initials || "?")}${avatar ? `<img src="${e(avatar)}" loading="lazy" decoding="async" alt="">` : ""}</span>
    <div class="messageBody">${reply}
      <header><strong>${e(author)}</strong>${message.author.bot ? '<span class="bot">BOT</span>' : ""}${time}<a class="messageId" href="#message-${e(message.id)}" aria-label="Mesaj bağlantısı ${e(message.id)}" title="Mesaj kimliği: ${e(message.id)}">#</a></header>
      <div class="messageContent richText">${transcriptMarkdown(message.content, mentions)}</div>
      ${records(message.embeds, 10).map(embed => embedCard(embed, assets, mentions)).join("")}
      <div class="messageComponents">${components(message.components, assets, mentions)}</div>
      ${assets.map(attachment).join("")}
      ${reactions ? `<div class="reactions">${reactions}</div>` : ""}
    </div>
  </article>`;
}
