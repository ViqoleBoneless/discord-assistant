import { DiscordError, id, type DiscordClient, type Message } from "./discord.ts";

export type MessageReader = Pick<DiscordClient, "message"> & Partial<Pick<DiscordClient, "around">>;

/** Only the specific bot-only endpoint error permits the bounded alternative. */
export async function readMessage(api: MessageReader, channel: string, message: string, signal?: AbortSignal): Promise<Message | null> {
  id(channel); id(message); signal?.throwIfAborted();
  let row: Message | null;
  try {
    row = await api.message(channel, message);
  } catch (error) {
    signal?.throwIfAborted();
    if (!(error instanceof DiscordError) || error.status !== 403 || error.code !== 20002 || !api.around) throw error;
    const rows = await api.around(channel, message);
    signal?.throwIfAborted();
    if (!Array.isArray(rows)) throw Error("Mesaj yanıtı okunamadı.");
    row = rows.find(row => row.id === message) || null;
    if (row && row.channel_id !== channel) throw Error("Mesajın kanalı doğrulanamadı.");
  }
  signal?.throwIfAborted();
  if (row && (row.id !== message || row.channel_id !== undefined && row.channel_id !== channel))
    throw Error("Mesaj ve kanal doğrulanamadı.");
  return row;
}
