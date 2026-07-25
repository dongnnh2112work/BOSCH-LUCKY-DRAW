export type DrawPhase = "idle" | "spinning" | "revealing" | "winner";

export interface Employee {
  id: string;
  employee_code: string;
  title: string;
  full_name: string;
  department: string;
  is_active: boolean;
  won_at: string | null;
  created_at?: string;
}

export interface Prize {
  id: string;
  name: string;
  description: string;
  quantity: number;
  sort_order: number;
  is_active: boolean;
  awarded?: number;
}

export interface Winner {
  id: string;
  employee_id: string;
  prize_id: string;
  employee_code: string;
  title: string;
  full_name: string;
  department: string;
  prize_name: string;
  won_at: string;
  status?: "awarded" | "forfeited";
  forfeited_at?: string | null;
}

export interface DrawState {
  phase: DrawPhase;
  sequence: number;
  prize_id: string | null;
  prize_name?: string | null;
  prize_description?: string | null;
  winner_id: string | null;
  winner_ids?: string[];
  winner?: Winner | null;
  winners?: Winner[];
}

export interface ImportEmployee {
  employee_code: string;
  title?: string;
  full_name: string;
  department?: string;
  is_active?: boolean;
}

/** Hiển thị khán giả: [Danh xưng] + [Họ tên] */
export function formatEmployeeName(person: { title?: string | null; full_name: string }) {
  const title = person.title?.trim();
  return title ? `${title} ${person.full_name}`.trim() : person.full_name;
}

/** Uppercase tiếng Việt đúng dấu (tránh CSS text-transform cắt/sai dấu) */
export function toVietnameseUpperCase(value: string) {
  return value.normalize("NFC").toLocaleUpperCase("vi-VN");
}
