import { invoke } from "@tauri-apps/api/core";
import { PendingReads } from "./pending-reads.ts";

const reads = new PendingReads();

export function readSourceWorkspace<T>(variant: string, includeLoginDetails = true): Promise<T> {
  return reads.run(`${variant}:${includeLoginDetails}`, () => invoke<T>("source_workspace", { variant, includeLoginDetails }));
}
