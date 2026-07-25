import { NextResponse } from "next/server";
import { readWinnersSessionBackup } from "@/lib/winners-backup";

export async function GET() {
  try {
    const backup = await readWinnersSessionBackup();
    return NextResponse.json(backup ?? { empty: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Không đọc được backup" },
      { status: 500 },
    );
  }
}
