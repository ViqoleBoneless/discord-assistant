import { invoke } from "@tauri-apps/api/core";
import type { DiscordClient } from "./discord";
import type { Operation } from "./OperationDialog";

type NativePlan = { ticket: string; title: string; steps: { label: string }[] };
type NativeStatus = { state: string; message: string; processed: number };

export async function accountOperation(
  client: DiscordClient,
  actor: string,
  action: "guilds-leave" | "guilds-mute" | "guilds-unmute" | "friends-remove",
  targets: string[],
): Promise<Operation> {
  const plan = await client.manager<NativePlan>("account_prepare", { actor, action, targets });
  return {
    title: plan.title,
    detail: plan.steps.map(step => step.label).join("\n"),
    stoppable: true,
    progress: action === "guilds-leave"
      ? { total: plan.steps.length, completedLabel: "sunucudan ayrılındı" }
      : undefined,
    async run(signal, reportProgress) {
      signal.throwIfAborted();
      const id = await client.manager<string>("manager_execute", { actor, ticket: plan.ticket });
      let cancelSent = false;
      const cancel = () => {
        if (cancelSent) return;
        cancelSent = true;
        void invoke("manager_cancel", { id }).catch(() => {});
      };
      signal.addEventListener("abort", cancel, { once: true });
      try {
        if (signal.aborted) cancel();
        for (;;) {
          const status = await invoke<NativeStatus>("manager_status", { actor, id });
          if (typeof status.processed === "number") reportProgress?.(status.processed);
          if (status.state !== "running") {
            if (status.state !== "succeeded" && status.state !== "cancelled") throw Error(status.message);
            return status.message;
          }
          await new Promise(resolve => setTimeout(resolve, 400));
        }
      } finally {
        signal.removeEventListener("abort", cancel);
      }
    },
  };
}
