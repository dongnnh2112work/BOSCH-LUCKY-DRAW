import { describe, expect, it } from "vitest";
import { normalizeEmployeeRows, parseEmployeeFile } from "./import-employees";

describe("normalizeEmployeeRows", () => {
  it("maps common Vietnamese spreadsheet headers", () => {
    const result = normalizeEmployeeRows([
      {
        "Mã số nhân viên": "MB001",
        "Danh xưng": "Anh",
        "Họ tên": "Nguyễn Minh Anh",
        "Phòng ban": "Kinh doanh",
      },
    ]);

    expect(result.errors).toEqual([]);
    expect(result.valid).toEqual([
      {
        employee_code: "MB001",
        title: "Anh",
        full_name: "Nguyễn Minh Anh",
        department: "Kinh doanh",
        is_active: true,
      },
    ]);
  });

  it("allows missing title and department", () => {
    const result = normalizeEmployeeRows([
      { code: "MB001", name: "Nguyễn Minh Anh" },
    ]);

    expect(result.errors).toEqual([]);
    expect(result.valid[0]).toMatchObject({
      employee_code: "MB001",
      title: "",
      full_name: "Nguyễn Minh Anh",
      department: "",
    });
  });

  it("rejects incomplete and duplicate rows", () => {
    const result = normalizeEmployeeRows([
      { code: "MB001", title: "Anh", name: "Nguyễn Minh Anh" },
      { code: "MB001", title: "Chị", name: "Trần An" },
      { code: "MB003", title: "Anh", name: "" },
    ]);

    expect(result.valid).toHaveLength(1);
    expect(result.errors).toEqual([
      { row: 3, message: "Trùng mã MB001 trong tệp" },
      { row: 4, message: "Thiếu mã số hoặc họ tên" },
    ]);
  });

  it("preserves Vietnamese characters from UTF-8 CSV", async () => {
    const csv = [
      "employee_code,title,full_name,department",
      "MBHL-A102,Anh,Nguyễn Minh Anh,Nhân sự",
      "HR-X120,Chị,Phan Bảo Ngọc,Công nghệ",
    ].join("\n");
    const bytes = new TextEncoder().encode(csv);
    const file = {
      name: "employees.csv",
      arrayBuffer: async () => bytes.buffer,
    } as File;

    const result = await parseEmployeeFile(file);

    expect(result.errors).toEqual([]);
    expect(result.valid[0].full_name).toBe("Nguyễn Minh Anh");
    expect(result.valid[0].title).toBe("Anh");
    expect(result.valid[0].department).toBe("Nhân sự");
    expect(result.valid[1].full_name).toBe("Phan Bảo Ngọc");
    expect(result.valid[1].department).toBe("Công nghệ");
  });
});
