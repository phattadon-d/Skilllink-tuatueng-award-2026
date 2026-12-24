import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { ClipboardList, LockKeyhole, RotateCcw, Trash2, Trophy, Users } from "lucide-react";
import { fullName, organizerPasswordMinLength, statusNames, type Candidate, type EventState, type Round } from "../lib/contracts";
import { photoUpload, post, request } from "./api";
import { EmployeeManager } from "./management";
import { Stage } from "./presentation";

const sections = [
  { id: "rounds", label: "กิจกรรมโหวต", Icon: ClipboardList },
  { id: "employees", label: "พนักงาน", Icon: Users },
] as const;
type Section = typeof sections[number]["id"];

export function Organizer({ event, roster, refresh }: {
  event: EventState; roster: Candidate[] | null; refresh: () => Promise<void>;
}) {
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [section, setSection] = useState<Section>("rounds");
  const [showVoteForm, setShowVoteForm] = useState(false);
  const [voteName, setVoteName] = useState("");
  const [voteDescription, setVoteDescription] = useState("");
  const [notice, setNotice] = useState<{ message: string; error?: boolean } | null>(null);
  const createdRound = useRef<number | null>(null);
  const active = event.rounds.find((round) => round.status === "open");
  const canCreate = !pending && !!voteName.trim() && !!voteDescription.trim();

  useEffect(() => {
    if (createdRound.current === null || pending || section !== "rounds") return;
    const card = document.getElementById(`organizer-round-${createdRound.current}`);
    if (!card) return;
    createdRound.current = null;
    card.scrollIntoView({ block: "nearest" });
    card.querySelector("button")?.focus({ preventScroll: true });
  }, [event.rounds, pending, section]);

  async function act(action: () => Promise<unknown>, message?: string) {
    setNotice(null);
    setPending(true);
    try {
      await action();
      setPassword("");
      setNotice(message ? { message } : null);
    } catch (error) {
      setNotice({ message: (error as Error).message, error: true });
    } finally {
      await refresh();
      setPending(false);
    }
  }

  function unlock(e: FormEvent) {
    e.preventDefault();
    void act(() => post("admin/unlock", { password }));
  }

  function createVote(e: FormEvent) {
    e.preventDefault();
    if (!canCreate) return;
    void act(async () => {
      const round = await post<Pick<Round, "id">>("admin/rounds", { name: voteName, description: voteDescription });
      createdRound.current = round.id;
      setShowVoteForm(false);
      setVoteName("");
      setVoteDescription("");
    }, "สร้างกิจกรรมโหวตแล้ว");
  }

  function change(round: Round) {
    const action = round.status === "open" ? "close" : "open";
    void act(() => post("admin/round", { roundId: round.id, action, opening: round.opening }),
      action === "close" ? "ปิดรอบโหวตแล้ว" : "เปิดรอบโหวตแล้ว");
  }

  function reset(round: Round) {
    if (!window.confirm(`ล้างคะแนนทั้งหมดของ “${round.name}” และตั้งสถานะเป็นยังไม่เปิดหรือไม่? การล้างคะแนนย้อนกลับไม่ได้`)) return;
    void act(() => post("admin/round", { roundId: round.id, action: "reset", revision: round.revision }),
      `รีเซ็ตคะแนน “${round.name}” แล้ว`);
  }

  function deleteVote(round: Round) {
    if (!window.confirm(`ลบกิจกรรมโหวต “${round.name}” และคะแนนทั้งหมดของกิจกรรมนี้หรือไม่? เมื่อลบแล้วจะกู้คืนไม่ได้`)) return;
    void act(() => post("admin/round", { roundId: round.id, action: "delete", revision: round.revision }),
      `ลบกิจกรรมโหวต “${round.name}” แล้ว`);
  }

  function upload(person: Candidate, file: File) {
    void act(async () => {
      const body = await photoUpload(file);
      await request(`admin/photo/${person.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/octet-stream", "X-Awards-Request": "1" },
        body,
      });
    }, `บันทึกรูปของ ${fullName(person)} แล้ว`);
  }

  function navigateTabs(e: KeyboardEvent<HTMLButtonElement>) {
    const step = e.key === "Home" ? "rounds" : e.key === "End" ? "employees" :
      ["ArrowLeft", "ArrowRight"].includes(e.key) ? (section === "rounds" ? "employees" : "rounds") : null;
    if (!step) return;
    e.preventDefault();
    setSection(step);
    e.currentTarget.parentElement?.querySelector<HTMLButtonElement>(`#organizer-tab-${step}`)?.focus();
  }

  const feedback = notice && <div className={`notice ${notice.error ? "error" : "success"}`}
    role={notice.error ? "alert" : "status"}>{notice.message}</div>;

  if (event.viewer.role !== "organizer") {
    return <section className="empty"><LockKeyhole size={32} /><h1>หน้านี้สำหรับผู้จัดงาน</h1>
      <a className="secondary" href="/">กลับไปหน้าโหวต</a></section>;
  }
  if (!event.organizer) {
    return <section className="login-card admin-login">
      <div className="feature-icon"><LockKeyhole size={27} /></div>
      <h1>ผู้จัดการระบบ</h1>
      <p className="muted">ยืนยันรหัสผ่านเพื่อจัดการกิจกรรมและพนักงาน</p>
      <form className="form-stack" onSubmit={unlock}>
        <label htmlFor="password">รหัสผ่านผู้จัดงาน</label>
        <input id="password" type="password" autoComplete="current-password" required minLength={organizerPasswordMinLength} maxLength={256}
          value={password} onChange={(e) => setPassword(e.target.value)} />
        <button className="primary" disabled={pending || password.length < organizerPasswordMinLength}>เข้าสู่หน้าผู้จัดงาน</button>
      </form>
      {feedback}
    </section>;
  }
  return <>
    <section className="banner organizer-banner"><Stage /><div>
      <p className="banner-label"><ClipboardList size={17} /> ผู้จัดงาน</p>
      <h1>{event.currentEvent.name}</h1>
      <p>{active ? `กำลังเปิดรอบ ${active.order} · ${active.name}` : "ขณะนี้ไม่มีรอบเปิดโหวต"}</p>
    </div><div className="live-total"><Users size={21} />
      <strong>{active ? active.total : event.participants}</strong>
      <span>{active ? "โหวตในรอบนี้" : "รายชื่อผู้ถูกโหวต"}</span></div>
    </section>
    <div className="organizer-tabs" role="tablist" aria-label="เมนูผู้จัดงาน">
      {sections.map(({ id, label, Icon }) => <button key={id} id={`organizer-tab-${id}`}
        type="button" role="tab" aria-selected={section === id} tabIndex={section === id ? 0 : -1}
        aria-controls={`organizer-panel-${id}`} onClick={() => setSection(id)} onKeyDown={navigateTabs}>
        <Icon size={18} aria-hidden="true" /> {label}
      </button>)}
    </div>
    {feedback}
    <div role="tabpanel" id="organizer-panel-rounds" aria-labelledby="organizer-tab-rounds" hidden={section !== "rounds"}>
      <section className="panel" aria-labelledby="rounds-title">
        <div className="management-heading">
          <h2 id="rounds-title">กิจกรรมโหวต</h2>
          <div className="row-actions">
            <button className="secondary" type="button" disabled={pending} aria-expanded={showVoteForm}
              aria-controls={showVoteForm ? "create-vote-form" : undefined} onClick={() => setShowVoteForm(!showVoteForm)}>
              {showVoteForm ? "ยกเลิก" : "สร้างโหวตกิจกรรม"}
            </button>
          </div>
        </div>
        {showVoteForm && <form id="create-vote-form" className="form-stack management-form" onSubmit={createVote}>
          <label htmlFor="vote-name">ชื่อ</label>
          <input id="vote-name" value={voteName} onChange={(e) => setVoteName(e.target.value)} required maxLength={120} />
          <label htmlFor="vote-description">คำอธิบาย</label>
          <textarea id="vote-description" value={voteDescription} onChange={(e) => setVoteDescription(e.target.value)}
            required maxLength={500} rows={3} />
          <div className="row-actions">
            <button className="primary" disabled={!canCreate}>บันทึกกิจกรรมโหวต</button>
          </div>
        </form>}
        {event.rounds.length === 0 && <p className="muted">ยังไม่มีกิจกรรมโหวต</p>}
        <ul className="admin-card-grid round-card-grid">{event.rounds.map((round) => <li
          id={`organizer-round-${round.id}`}
          className={`admin-card round-card round-card-${round.status}`} key={round.id}>
          <div className="round-card-info">
            <div className="round-card-header"><span>รอบ {round.order}</span>
              <span className={`status ${round.status}`}>{statusNames[round.status]}</span></div>
            <h3>{round.name}</h3><p>
              {round.total} โหวต
            </p>
          </div>
          <div className="row-actions admin-card-actions">
            {round.status !== "waiting" && <a href={`/scores?round=${round.id}`} className="secondary">
              <Trophy size={16} /> ดูคะแนน</a>}
            <button className={round.status === "open" ? "danger" : "primary"} disabled={pending}
              onClick={() => change(round)}>
              {round.status === "open" ? "ปิดรอบ" : round.status === "closed" ? "เปิดรอบอีกครั้ง" : "เปิดรอบ"}
            </button>
            <button type="button" className="secondary" disabled={pending || round.status === "waiting"}
              onClick={() => reset(round)}>
              <RotateCcw size={16} /> รีเซ็ตคะแนน
            </button>
            <button type="button" className="danger" disabled={pending}
              aria-label={`ลบกิจกรรม ${round.name}`} onClick={() => deleteVote(round)}>
              <Trash2 size={16} /> ลบกิจกรรม
            </button>
          </div>
        </li>)}</ul>
      </section>
    </div>
    <div role="tabpanel" id="organizer-panel-employees" aria-labelledby="organizer-tab-employees" hidden={section !== "employees"}>
      <EmployeeManager pending={pending} act={act} roster={roster} upload={upload} />
    </div>
  </>;
}
