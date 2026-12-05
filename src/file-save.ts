import { invoke, isTauri } from "@tauri-apps/api/core";

/** All exports share the desktop save dialog; cancellation never starts a download. */
export async function saveBlob(name: string, blob: Blob): Promise<boolean> {
  const safeName = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_");
  try {
    if (isTauri()) {
      const ticket = await invoke<string | null>("export_begin", { name: safeName });
      if (!ticket) return false;
      try {
        // Bound IPC copies even for large ZIP volumes.
        for (let offset = 0; offset < blob.size; offset += 256 * 1024) {
          const bytes = new Uint8Array(await blob.slice(offset, offset + 256 * 1024).arrayBuffer());
          await invoke("export_chunk", { ticket, bytes: Array.from(bytes) });
        }
        await invoke("export_finish", { ticket });
      } catch (error) {
        await invoke("export_cancel", { ticket }).catch(() => {});
        throw error;
      }
    } else {
      const picker = (window as unknown as { showSaveFilePicker?: (options: { suggestedName: string }) => Promise<{ createWritable(): Promise<{ write(blob: Blob): Promise<void>; close(): Promise<void>; abort(): Promise<void> }> }> }).showSaveFilePicker;
      if (picker) {
        const handle = await picker.call(window, { suggestedName: safeName });
        const stream = await handle.createWritable();
        try { await stream.write(blob); await stream.close(); }
        catch (error) { await stream.abort().catch(() => {}); throw error; }
      } else {
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url; link.download = safeName;
        document.body.append(link); link.click(); link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
      }
    }
    window.dispatchEvent(new CustomEvent("studio-file-save", { detail: `${safeName} kaydedildi.` }));
    return true;
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return false;
    window.dispatchEvent(new CustomEvent("studio-file-save", { detail: `Dosya kaydedilemedi: ${String(error)}` }));
    return false;
  }
}
