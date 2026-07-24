import * as XLSX from "xlsx";
import type { ImportEmployee } from "@/types";

const aliases = {
  employee_code: [
    "employee_code",
    "ma so nhan vien",
    "mã số nhân viên",
    "ma nhan vien",
    "mã nhân viên",
    "ma nv",
    "mã nv",
    "code",
  ],
  title: [
    "title",
    "danh xung",
    "danh xưng",
    "xung ho",
    "xưng hô",
    "salutation",
  ],
  full_name: [
    "full_name",
    "ho ten",
    "họ tên",
    "ho va ten",
    "họ và tên",
    "ten",
    "tên",
    "name",
  ],
  department: [
    "department",
    "phong ban",
    "phòng ban",
    "phòng/ban",
    "dept",
    "don vi",
    "đơn vị",
    "bo phan",
    "bộ phận",
  ],
} as const;

function normalizeKey(value: unknown) {
  return String(value ?? "").trim().toLocaleLowerCase("vi");
}

function findValue(row: Record<string, unknown>, keys: readonly string[]) {
  const entry = Object.entries(row).find(([key]) => keys.includes(normalizeKey(key)));
  return String(entry?.[1] ?? "").trim();
}

export function normalizeEmployeeRows(rows: Record<string, unknown>[]) {
  const valid: ImportEmployee[] = [];
  const errors: { row: number; message: string }[] = [];
  const seen = new Set<string>();

  rows.forEach((row, index) => {
    const employee_code = findValue(row, aliases.employee_code);
    const title = findValue(row, aliases.title);
    const full_name = findValue(row, aliases.full_name);
    const department = findValue(row, aliases.department);
    const rowNumber = index + 2;

    if (!employee_code || !title || !full_name) {
      errors.push({ row: rowNumber, message: "Thiếu mã số, danh xưng hoặc họ tên" });
      return;
    }
    if (seen.has(employee_code.toLocaleLowerCase())) {
      errors.push({ row: rowNumber, message: `Trùng mã ${employee_code} trong tệp` });
      return;
    }
    seen.add(employee_code.toLocaleLowerCase());
    valid.push({ employee_code, title, full_name, department, is_active: true });
  });

  return { valid, errors };
}

export async function parseEmployeeFile(file: File) {
  const buffer = await file.arrayBuffer();
  const isCsv = file.name.toLocaleLowerCase().endsWith(".csv");
  const workbook = isCsv
    ? XLSX.read(new TextDecoder("utf-8").decode(buffer), {
        type: "string",
        codepage: 65001,
      })
    : XLSX.read(buffer, { type: "array" });
  const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!firstSheet) return { valid: [], errors: [{ row: 1, message: "Tệp không có dữ liệu" }] };
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: "" });
  return normalizeEmployeeRows(rows);
}
