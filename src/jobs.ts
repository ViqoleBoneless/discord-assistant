import type { OperationJob } from "./OperationDialog";
export const jobKey = "discordasistan.operations.v1";
export function loadJobs(raw: string | null): OperationJob[] {
  try {
    const rows: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(rows)) return [];
    return rows
      .filter(
        (r): r is OperationJob =>
          !!r &&
          typeof r.key === "string" &&
          typeof r.at === "number" &&
          Number.isFinite(r.at) &&
          typeof r.title === "string" &&
          typeof r.detail === "string" &&
          typeof r.message === "string" &&
          ["running", "completed", "failed"].includes(r.outcome),
      )
      .slice(0, 100)
      .map((r) =>
        r.outcome === "running"
          ? {
              ...r,
              outcome: "failed",
              message: "Önceki oturum kesildi. Discord’daki durumu kontrol et.",
            }
          : r,
      );
  } catch {
    return [];
  }
}
