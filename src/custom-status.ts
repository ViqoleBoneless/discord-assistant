export function customStatusPayload(text: string, emoji: string, clear = false) {
  if (clear) return { custom_status: null };
  if (text.length > 128 || emoji.length > 64 || /[\u0000-\u001f\u007f]/.test(text + emoji))
    throw Error("Durum metni en fazla 128, emoji en fazla 64 karakter olmalı; kontrol karakterleri kullanma.");
  if (!text.trim() && !emoji.trim()) throw Error("Durum metni veya emoji gir; kaldırmak için ayrı düğmeyi kullan.");
  if (/^<a?:|^\d+$/.test(emoji.trim())) throw Error("Emoji alanına bir Unicode emoji gir.");
  return { custom_status: { text, ...(emoji.trim() ? { emoji_name: emoji.trim() } : {}) } };
}
