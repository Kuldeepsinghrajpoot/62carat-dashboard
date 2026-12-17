/* Shared (browser + server) backup constants. Kept apart from backup.ts so the browser never loads the database code. */
export const BACKUP_TYPES = ["products", "orders", "customers", "invoices"] as const;
export type BackupType = (typeof BACKUP_TYPES)[number];
export const BACKUP_APP = "62carat-backup";
export const BATCH = 150; // records per restore request (keeps each request small)

export interface RestoreResult { added: number; updated: number; skipped: number; failed: { key: string; error: string }[] }