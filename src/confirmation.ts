const confirmations = { "ONAYLA": "CONFIRM", "GÖNDER": "SEND", "SİL": "DELETE", "AKTAR": "TRANSFER" } as const;
/** Both explicit words are accepted; no implicit confirmation or normalization. */
export function isConfirmation(value: string, expected: keyof typeof confirmations) {
  return value === expected || value === confirmations[expected];
}
