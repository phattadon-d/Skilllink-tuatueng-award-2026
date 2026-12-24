import type { Cell } from "exceljs";
import { employeeImportFields, type EmployeeImportRow } from "../lib/employee-import";

const columns = {
  empCode: ["emp_code", "employee_code", "รหัสพนักงาน"],
  firstName: ["first_name", "ชื่อ"],
  lastName: ["last_name", "นามสกุล"],
  nickname: ["nickname", "ชื่อเล่น"],
} as const;
type Field = keyof typeof columns;
const fields = Object.keys(columns) as Field[];

function cellValue(cell: Cell, field: Field) {
  if (typeof cell.value === "string") return cell.value.trim();
  if (cell.value && typeof cell.value === "object" && "richText" in cell.value) return cell.text.trim();
  if (field === "empCode" && typeof cell.value === "number" && Number.isSafeInteger(cell.value) && cell.value >= 0) {
    return /^0+$/.test(cell.numFmt ?? "") ? String(cell.value).padStart(cell.numFmt.length, "0") : String(cell.value);
  }
  return "";
}

export async function readRosterWorkbook(file: File) {
  if (!/\.xlsx$/i.test(file.name)) throw new Error("กรุณาเลือกไฟล์ Excel .xlsx");
  if (file.size > 2_000_000) throw new Error("ไฟล์ต้องมีขนาดไม่เกิน 2 MB");
  const { Workbook } = await import("exceljs");
  const workbook = new Workbook();
  try {
    await workbook.xlsx.load(await file.arrayBuffer());
  } catch {
    throw new Error("เปิดไฟล์ Excel นี้ไม่ได้");
  }
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new Error("ไม่พบแผ่นงานในไฟล์ Excel");
  const positions = new Map<Field, number>();
  sheet.getRow(1).eachCell((cell, number) => {
    const header = cell.text.trim().toLowerCase();
    const field = fields.find((key) => columns[key].some((alias) => alias === header));
    if (!field) return;
    if (positions.has(field)) throw new Error(`หัวคอลัมน์ ${columns[field][0]} ซ้ำกัน`);
    positions.set(field, number);
  });
  if (!positions.has("empCode") || !positions.has("firstName") || !positions.has("lastName")) {
    throw new Error("แถวแรกต้องมีหัวคอลัมน์ emp_code, first_name และ last_name");
  }

  const rows: EmployeeImportRow[] = [];
  const errors: string[] = [];
  const seen = new Map<string, number>();
  let count = 0;
  sheet.eachRow((row, number) => {
    if (number === 1) return;
    const cells = Array.from(positions, ([field, index]) => [field, row.getCell(index)] as const);
    if (cells.every(([, cell]) => cell.value === null || (typeof cell.value === "string" && !cell.value.trim()))) return;
    count++;
    if (count > 50) return;
    const employee = employeeImportFields.safeParse(Object.fromEntries(
      cells.map(([field, cell]) => [field, cellValue(cell, field)]),
    ));
    if (!employee.success) {
      errors.push(`แถว ${number} · ตรวจสอบ ${employee.error.issues.map((issue) => columns[issue.path[0] as Field][0]).join(", ")}`);
      return;
    }
    const previous = seen.get(employee.data.empCode);
    if (previous !== undefined) {
      errors.push(`แถว ${number} · รหัส ${employee.data.empCode} ซ้ำกับแถว ${previous}`);
      return;
    }
    seen.set(employee.data.empCode, number);
    rows.push(employee.data);
  });
  if (count > 50) throw new Error("ไฟล์ Excel ต้องมีข้อมูลพนักงานไม่เกิน 50 แถว");
  if (!count) throw new Error("ยังไม่มีข้อมูลพนักงานในไฟล์ Excel");
  return { rows, errors };
}

export async function downloadRosterTemplate() {
  const { Workbook } = await import("exceljs");
  const workbook = new Workbook();
  const sheet = workbook.addWorksheet("Employees", { views: [{ state: "frozen", ySplit: 1 }] });
  sheet.columns = fields.map((field) => ({ header: columns[field][0], width: 24, style: { numFmt: "@" } }));
  sheet.getRow(1).font = { bold: true };
  const bytes = await workbook.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([bytes], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "employee-import-template.xlsx";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
