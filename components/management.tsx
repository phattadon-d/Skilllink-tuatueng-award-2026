import { useEffect, useRef, useState, type FormEvent } from "react";
import { Camera } from "lucide-react";
import { fullName, nameWithNickname, type Candidate, type ManagedEmployee } from "../lib/contracts";
import { post, request } from "./api";
import { EmployeeImport } from "./employee-import";
import { Portrait } from "./presentation";

type Act = (action: () => Promise<unknown>, message?: string) => Promise<void>;

interface EventOption {
  id: number;
  name: string;
  isCurrent: boolean;
}

export function EventManager({ currentId, pending, act }: { currentId: number; pending: boolean; act: Act }) {
  const [events, setEvents] = useState<EventOption[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [showSwitch, setShowSwitch] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [loadError, setLoadError] = useState(false);

  async function load() {
    setEvents(await request<EventOption[]>("admin/events"));
    setLoadError(false);
  }

  useEffect(() => { void load().catch(() => setLoadError(true)); }, [currentId]);

  function create(e: FormEvent) {
    e.preventDefault();
    void act(async () => {
      const newEvent = await post<EventOption>("admin/events", { name, rounds: [{ name, description }] });
      setEvents((items) => [newEvent, ...items]);
      setSelected(newEvent.id);
      setShowForm(false);
      setShowSwitch(true);
      setName("");
      setDescription("");
    }, "สร้างกิจกรรมแล้ว");
  }

  const eventId = selected ?? currentId;
  return <section className="panel" aria-labelledby="events-title">
    <div className="management-heading"><h2 id="events-title">กิจกรรม</h2>
      <div className="row-actions">
        <button className="secondary" type="button" disabled={pending || !events.length}
          aria-expanded={showSwitch} aria-controls="event-switch"
          onClick={() => { setShowSwitch(!showSwitch); setShowForm(false); }}>
          สลับกิจกรรม
        </button>
        <button className="secondary" type="button" disabled={pending}
          onClick={() => { setShowForm(!showForm); setShowSwitch(false); }}>
          {showForm ? "ยกเลิก" : "สร้างกิจกรรม"}
        </button>
      </div>
    </div>
    {loadError && <p className="notice error" role="alert">โหลดกิจกรรมไม่ได้ <button className="secondary"
      onClick={() => void load().catch(() => setLoadError(true))}>ลองอีกครั้ง</button></p>}
    <div className={showSwitch ? "management-heading" : undefined} id="event-switch" hidden={!showSwitch || !events.length}>
      <label className="score-picker">เลือกกิจกรรม
        <select value={eventId ?? ""} onChange={(e) => setSelected(Number(e.target.value))}>
          {events.map((event) => <option key={event.id} value={event.id}>
            {event.name}{event.id === currentId ? " · กำลังใช้งาน" : ""}
          </option>)}
        </select>
      </label>
      {eventId !== currentId && <button className="primary" disabled={pending} onClick={() =>
        void act(async () => {
          await post(`admin/events/${eventId}/activate`);
          setShowSwitch(false);
        }, "สลับกิจกรรมแล้ว")}>ใช้กิจกรรมนี้</button>}
    </div>
    {showForm && <form className="form-stack management-form" onSubmit={create}>
      <label htmlFor="event-name">ชื่อ</label>
      <input id="event-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} />
      <label htmlFor="event-description">คำอธิบาย</label>
      <textarea id="event-description" value={description} onChange={(e) => setDescription(e.target.value)}
        required maxLength={500} rows={3} />
      <div className="row-actions">
        <button className="primary" disabled={pending || !name.trim() || !description.trim()}>บันทึกกิจกรรม</button>
      </div>
    </form>}
  </section>;
}

const newEmployee = (): ManagedEmployee => ({
  id: 0, empCode: "", firstName: "", lastName: "", nickname: null, role: "employee", active: true,
});

export function EmployeeManager({ pending, act, roster, upload }: {
  pending: boolean; act: Act; roster: Candidate[] | null; upload: (person: Candidate, file: File) => void;
}) {
  const [employees, setEmployees] = useState<ManagedEmployee[] | null>(null);
  const [editing, setEditing] = useState<ManagedEmployee | null>(null);
  const [loadError, setLoadError] = useState(false);
  const code = useRef<HTMLInputElement>(null);
  const [showImport, setShowImport] = useState(false);

  async function load() {
    setEmployees(await request<ManagedEmployee[]>("admin/employees"));
    setLoadError(false);
  }

  useEffect(() => { void load().catch(() => setLoadError(true)); }, []);
  const editingId = editing?.id;
  useEffect(() => { if (editingId !== undefined) code.current?.focus(); }, [editingId]);

  function save(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    const { id, role, ...fields } = editing;
    void act(async () => {
      const saved = id ? await request<ManagedEmployee>(`admin/employees/${id}`, {
        method: "PUT", headers: { "Content-Type": "application/json", "X-Awards-Request": "1" },
        body: JSON.stringify({ ...fields, role }),
      }) : await post<ManagedEmployee>("admin/employees", fields);
      setEmployees((items) => [...(items ?? []).filter((item) => item.id !== saved.id), saved]
        .sort((a, b) => a.empCode.localeCompare(b.empCode)));
      setEditing(null);
    }, "บันทึกข้อมูลพนักงานแล้ว");
  }

  return <section className="panel" aria-labelledby="employees-title">
    <div className="management-heading"><h2 id="employees-title">จัดการพนักงาน</h2>
      <div className="row-actions">
        <button className="secondary" type="button" disabled={pending || !employees} aria-expanded={showImport}
          onClick={() => setShowImport(!showImport)}>นำเข้าจาก Excel</button>
        <button className="secondary" onClick={() => setEditing(newEmployee())} disabled={pending || !employees}
          type="button">เพิ่มพนักงาน</button>
      </div>
    </div>
    {showImport && employees && <EmployeeImport employees={employees} pending={pending} onImported={setEmployees} />}
    {loadError && <p className="notice error" role="alert">โหลดรายชื่อไม่ได้ <button className="secondary"
      onClick={() => void load().catch(() => setLoadError(true))}>ลองอีกครั้ง</button></p>}
    {editing && <form className="form-stack management-form" onSubmit={save}>
      <h3>{editing.id ? "แก้ไขพนักงาน" : "เพิ่มพนักงาน"}</h3>
      <label htmlFor="managed-code">รหัสพนักงาน</label>
      <input id="managed-code" ref={code} required value={editing.empCode} maxLength={80}
        onChange={(e) => setEditing({ ...editing, empCode: e.target.value })} />
      <label htmlFor="managed-first-name">ชื่อ</label>
      <input id="managed-first-name" required value={editing.firstName} maxLength={70}
        onChange={(e) => setEditing({ ...editing, firstName: e.target.value })} />
      <label htmlFor="managed-last-name">นามสกุล</label>
      <input id="managed-last-name" required value={editing.lastName} maxLength={70}
        onChange={(e) => setEditing({ ...editing, lastName: e.target.value })} />
      <label htmlFor="managed-nickname">ชื่อเล่น</label>
      <input id="managed-nickname" value={editing.nickname ?? ""} maxLength={70}
        onChange={(e) => setEditing({ ...editing, nickname: e.target.value })} />
      {editing.id > 0 && <>
        <label htmlFor="managed-role">สิทธิ์</label>
        <select id="managed-role" value={editing.role}
          onChange={(e) => setEditing({ ...editing, role: e.target.value === "organizer" ? "organizer" : "employee" })}>
          <option value="employee">พนักงาน</option><option value="organizer">ผู้จัดงาน</option>
        </select>
      </>}
      <label className="checkbox"><input type="checkbox" checked={editing.active}
        onChange={(e) => setEditing({ ...editing, active: e.target.checked })} /> เปิดใช้งานบัญชี</label>
      <div className="row-actions">
        <button className="primary" disabled={pending}>บันทึกพนักงาน</button>
        <button className="secondary" type="button" disabled={pending} onClick={() => setEditing(null)}>ยกเลิก</button>
      </div>
    </form>}
    {!employees && !loadError && <p className="muted">กำลังโหลดรายชื่อ…</p>}
    {employees?.length === 0 && <p className="muted">ยังไม่มีพนักงาน</p>}
    <ul className="admin-card-grid">{employees?.map((employee) => {
      const person: Candidate = { ...employee, photo: roster?.find((item) => item.id === employee.id)?.photo ?? null };
      return <li className="admin-card employee-card" key={person.id}>
        <div className="employee-card-info">
          <Portrait person={person} />
          <div>
            <h3>{nameWithNickname(person)}</h3>
            <p>{employee.empCode} · {employee.role === "organizer" ? "ผู้จัดงาน" : "พนักงาน"}</p>
            {!employee.active && <span className="status closed">ปิดใช้งาน</span>}
          </div>
        </div>
        <div className="row-actions admin-card-actions">
          <button className="secondary" type="button" disabled={pending}
            onClick={() => setEditing(employee)}>แก้ไข</button>
          <label className={`secondary photo-upload ${pending ? "disabled" : ""}`}>
            <Camera size={18} /> {person.photo ? "เปลี่ยนรูป" : "อัปโหลดรูป"}
            <input aria-label={`เลือกรูปของ ${fullName(person)}`} type="file" accept="image/*" disabled={pending}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) upload(person, file);
              }} />
          </label>
        </div>
      </li>;
    })}</ul>
  </section>;
}
