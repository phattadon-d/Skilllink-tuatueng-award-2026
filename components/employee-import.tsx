import { useState } from "react";
import type { ManagedEmployee } from "../lib/contracts";
import type { EmployeeImportResult, EmployeeImportRow } from "../lib/employee-import";
import { post } from "./api";
import { downloadRosterTemplate, readRosterWorkbook } from "./employee-excel";

export function EmployeeImport({ employees, pending, onImported }: {
  employees: ManagedEmployee[];
  pending: boolean;
  onImported: (employees: ManagedEmployee[]) => void;
}) {
  const [rows, setRows] = useState<EmployeeImportRow[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [status, setStatus] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const existing = new Map(employees.map((employee) => [employee.empCode, employee]));
  const additions = rows.filter((row) => !existing.has(row.empCode)).length;
  const updates = rows.filter((row) => {
    const current = existing.get(row.empCode);
    return current && (row.firstName !== current.firstName || row.lastName !== current.lastName ||
      (row.nickname !== undefined && row.nickname !== current.nickname));
  }).length;
  const canFit = employees.length + additions <= 50;

  async function choose(file: File) {
    setRows([]);
    setErrors([]);
    setStatus(null);
    setBusy(true);
    try {
      const parsed = await readRosterWorkbook(file);
      setRows(parsed.rows);
      setErrors(parsed.errors);
    } catch (error) {
      setErrors([(error as Error).message]);
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setBusy(true);
    setStatus(null);
    try {
      const result = await post<EmployeeImportResult>("admin/employees/import", { rows });
      onImported(result.employees);
      setRows([]);
      setStatus({ text: `นำเข้าแล้ว · เพิ่ม ${result.created} · อัปเดตชื่อ ${result.updated} · คงเดิม ${result.unchanged}` });
    } catch (error) {
      setStatus({ text: (error as Error).message, error: true });
    } finally {
      setBusy(false);
    }
  }

  return <div className="form-stack management-form">
    <h3>นำเข้าพนักงานจาก Excel</h3>
    <p className="muted">ใช้แผ่นงานแรกของไฟล์ .xlsx และตั้งคอลัมน์รหัสพนักงานเป็นข้อความเพื่อเก็บเลขศูนย์ด้านหน้า</p>
    <p className="muted">รหัสใหม่จะเพิ่มเป็นพนักงาน รหัสเดิมจะอัปเดตชื่อ นามสกุล และชื่อเล่นเมื่อมีคอลัมน์ชื่อเล่น</p>
    <div className="row-actions">
      <button className="secondary" type="button" disabled={busy || pending} onClick={() =>
        void downloadRosterTemplate().catch(() => setStatus({ text: "ดาวน์โหลดเทมเพลตไม่ได้ กรุณาลองอีกครั้ง", error: true }))}>
        ดาวน์โหลดเทมเพลต Excel
      </button>
    </div>
    <label htmlFor="employee-workbook">เลือกไฟล์ Excel</label>
    <input id="employee-workbook" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      disabled={busy || pending} onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) void choose(file);
      }} />
    {errors.length > 0 && <ul className="notice error import-errors" role="alert">
      {errors.map((error) => <li key={error}>{error}</li>)}
    </ul>}
    {rows.length > 0 && errors.length === 0 && <>
      <p>เพิ่ม {additions} · อัปเดตชื่อ {updates} · คงเดิม {rows.length - additions - updates}</p>
      {!canFit && <p className="notice error" role="alert">นำเข้าแล้วจะเกินจำนวนพนักงานสูงสุด 50 คน</p>}
      <div className="import-preview"><table aria-label="ตัวอย่างรายชื่อที่จะนำเข้า">
        <thead><tr><th scope="col">รหัสพนักงาน</th><th scope="col">ชื่อ</th><th scope="col">นามสกุล</th><th scope="col">ชื่อเล่น</th></tr></thead>
        <tbody>{rows.map((row) => <tr key={row.empCode}>
          <td>{row.empCode}</td><td>{row.firstName}</td><td>{row.lastName}</td><td>{row.nickname || "—"}</td>
        </tr>)}</tbody>
      </table></div>
      <button className="primary" type="button" disabled={busy || pending || !canFit} onClick={() => void save()}>
        {busy ? "กำลังนำเข้า…" : "ยืนยันการนำเข้า"}
      </button>
    </>}
    {status && <p className={`notice ${status.error ? "error" : "success"}`} role={status.error ? "alert" : "status"}>
      {status.text}
    </p>}
  </div>;
}
