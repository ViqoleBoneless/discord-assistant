import type { Message } from "./discord.ts";
import { appFetch } from "./network.ts";
import { forEachConcurrent } from "./concurrent.ts";
import { profileAsset } from "./profile-assets.ts";

const maxAvatarBytes = 64 * 1024;

function avatarAsset(author: Message["author"]) {
  if (typeof author.id !== "string" || !/^[1-9]\d{0,19}$/.test(author.id)) return;
  if (author.avatar === null) {
    try {
      const asset = profileAsset(author, "user", "avatar");
      if (asset) return {path: "viewer/avatars/default-" + asset.url.split("/").at(-1), url: asset.url};
    } catch {
      return;
    }
  }
  if (typeof author.avatar !== "string" || !/^(a_)?[a-f0-9]{32}$/i.test(author.avatar)) return;
  const filename = author.id + "-" + author.avatar + ".png";
  return {
    path: "viewer/avatars/" + filename,
    url: "https://cdn.discordapp.com/avatars/" + author.id + "/" + author.avatar + ".png?size=64",
  };
}

export function transcriptAvatars(
  write: (path: string, bytes: Uint8Array) => void | Promise<void>,
  signal = new AbortController().signal,
  transport = appFetch,
) {
  const saved = new Set<string>();
  const attempted = new Set<string>();
  return {
    async prepare(messages: Message[]) {
      const assets = [];
      for (const { author } of messages) {
        const asset = avatarAsset(author);
        if (asset && !attempted.has(asset.path)) {
          attempted.add(asset.path);
          assets.push(asset);
        }
      }
      await forEachConcurrent(assets, 6, signal, async asset => {
        const timeout = AbortSignal.any([signal, AbortSignal.timeout(4000)]);
        let bytes: Uint8Array;
        try {
          const response = await transport(asset.url, { credentials: "omit", redirect: "error", signal: timeout });
          if (!response.ok || response.headers.get("content-type")?.split(";")[0] !== "image/png" ||
              Number(response.headers.get("content-length")) > maxAvatarBytes) return;
          bytes = new Uint8Array(await response.arrayBuffer());
          if (bytes.length > maxAvatarBytes || ![137,80,78,71,13,10,26,10].every((byte, i) => bytes[i] === byte)) return;
        } catch {
          return;
        }
        signal.throwIfAborted();
        await write(asset.path, bytes);
        saved.add(asset.path);
      });
      signal.throwIfAborted();
    },
    path(author: Message["author"]) {
      const asset = avatarAsset(author);
      return asset && saved.has(asset.path) ? asset.path : undefined;
    },
  };
}
