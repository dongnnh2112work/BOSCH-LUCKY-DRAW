import "server-only";
import { access, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { isLocalStorageWritable } from "@/lib/data-source";
import type { Winner } from "@/types";

export interface WinnersSessionBackup {
  backedUpAt: string;
  source: "offline" | "supabase";
  winnerCount: number;
  winners: Winner[];
}

const backupPath = path.join(process.cwd(), "data", "winners-session-backup.json");

/** Ghi đè backup 1 phiên trước khi reset chương trình. */
export async function backupWinnersSession(
  winners: Winner[],
  source: "offline" | "supabase",
): Promise<WinnersSessionBackup | null> {
  if (!winners.length || !isLocalStorageWritable()) return null;

  const payload: WinnersSessionBackup = {
    backedUpAt: new Date().toISOString(),
    source,
    winnerCount: winners.length,
    winners,
  };

  const temporaryPath = `${backupPath}.tmp`;
  await writeFile(temporaryPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  await rename(temporaryPath, backupPath);
  return payload;
}

export async function readWinnersSessionBackup(): Promise<WinnersSessionBackup | null> {
  if (!isLocalStorageWritable()) return null;
  try {
    await access(backupPath);
    return JSON.parse(await readFile(backupPath, "utf8")) as WinnersSessionBackup;
  } catch {
    return null;
  }
}
