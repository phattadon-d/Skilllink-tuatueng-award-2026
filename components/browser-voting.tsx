import { useCallback, useEffect, useRef, useState } from "react";
import { Check, ChevronRight } from "lucide-react";
import { nameWithNickname, type BrowserBallot, type Candidate } from "../lib/contracts";
import { ApiError, post, request } from "./api";
import { Hero, Portrait, Stage, Waiting } from "./presentation";
import { PublicScores } from "./public-scores";

type Selection = { person: Candidate; roundId: number; opening: string };

function Confirmation({ selection, busy, dismiss, submit }: {
  selection: Selection; busy: boolean; dismiss: () => void; submit: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} className="confirm-dialog" aria-labelledby="confirmation-title"
    onCancel={(event) => { event.preventDefault(); if (!busy) dismiss(); }}>
    <h2 id="confirmation-title">ยืนยันการโหวต</h2>
    <Portrait person={selection.person} />
    <strong>{nameWithNickname(selection.person)}</strong>
    <p className="muted">ส่งโหวตแล้วจะไม่สามารถแก้ไขได้</p>
    <div className="row-actions">
      <button className="secondary" disabled={busy} onClick={dismiss}>กลับไปเลือก</button>
      <button className="primary" disabled={busy} onClick={submit}>{busy ? "กำลังส่ง…" : "ส่งโหวต"}</button>
    </div>
  </dialog>;
}

function Candidates({ round, roster, busy, choose }: {
  round: BrowserBallot; roster: Candidate[] | null; busy: boolean; choose: (selection: Selection) => void;
}) {
  const [selected, setSelected] = useState<number | null>(null);
  const person = roster?.find((entry) => entry.id === selected);
  return <>
    <section className="banner vote-banner"><Stage /><div>
      <p className="banner-label">รอบ {round.order} / {round.roundCount} · {round.eventName}</p>
      <h1>{round.name}</h1><p>{round.description}</p>
    </div><span className="status open">เปิดโหวต</span></section>
    <div className="section-heading"><h2>เลือกโหวต1 คน</h2>
      <span className="status">{person ? "เลือกแล้ว 1 / 1" : "ยังไม่ได้เลือก"}</span></div>
    {!roster ? <div className="empty" role="status">กำลังโหลดรายชื่อ…</div> : !roster.length ?
      <div className="empty">ยังไม่มีเพื่อนร่วมงานให้เลือก</div> :
      <div className="candidate-grid">{roster.map((entry) => <button type="button" key={entry.id}
        className={`candidate ${entry.id === person?.id ? "selected" : ""}`} aria-pressed={entry.id === person?.id}
        disabled={busy} onClick={() => setSelected(entry.id)}>
        <Portrait person={entry} />
        <div className="candidate-info"><strong>{nameWithNickname(entry)}</strong>
          <span className="radio" aria-hidden="true">{entry.id === person?.id && <Check size={15} />}</span>
        </div>
      </button>)}</div>}
    {!!roster?.length && <div className="vote-bar">
      <strong>{person ? nameWithNickname(person) : "เลือกเพื่อนร่วมงานเพื่อโหวต"}</strong>
      <button className="primary" disabled={!person || busy} onClick={() => {
        if (person) choose({ person, roundId: round.id, opening: round.opening });
      }}>ตรวจสอบการโหวต <ChevronRight size={19} /></button>
    </div>}
  </>;
}

export function BrowserVoting() {
  const [ballot, setBallot] = useState<BrowserBallot | null | undefined>();
  const [roster, setRoster] = useState<{ revision: string; people: Candidate[] } | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [accepted, setAccepted] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState("");
  const [retryRoster, setRetryRoster] = useState(0);
  const requestController = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    requestController.current?.abort();
    const controller = new AbortController();
    requestController.current = controller;
    try {
      const result = await request<{ ballot: BrowserBallot | null }>("voting", { signal: controller.signal });
      if (controller.signal.aborted) return;
      setBallot(result.ballot);
      setOffline(false);
    } catch {
      if (!controller.signal.aborted) setOffline(true);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      const start = Date.now();
      if (document.visibilityState === "visible") await refresh();
      if (!cancelled) timer = setTimeout(poll, Math.max(100, 1_500 - (Date.now() - start)));
    }
    const onVisible = () => { if (document.visibilityState === "visible") void refresh(); };
    void poll();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      requestController.current?.abort();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  const revision = ballot && !ballot.voted && accepted !== ballot.opening ?
    `${ballot.opening}:${ballot.rosterVersion}` : null;
  useEffect(() => {
    if (!revision) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    void request<Candidate[]>("voting/roster", { signal: controller.signal }).then((people) => {
      if (!controller.signal.aborted) setRoster({ revision, people });
    }, () => {
      if (!controller.signal.aborted) timer = setTimeout(() => setRetryRoster((value) => value + 1), 1_500);
    });
    return () => { controller.abort(); clearTimeout(timer); };
  }, [revision, retryRoster]);

  async function submit() {
    if (!selection || busy) return;
    setBusy(true);
    setError("");
    try {
      await post("vote", { roundId: selection.roundId, opening: selection.opening, answer: selection.person.id });
      setAccepted(selection.opening);
    } catch (problem) {
      if (problem instanceof ApiError && problem.code === "ALREADY_VOTED") setAccepted(selection.opening);
      else setError((problem as Error).message);
    } finally {
      setSelection(null);
      await refresh();
      setBusy(false);
    }
  }

  return <>
    {offline && <p className="notice error" role="status">การเชื่อมต่อสะดุด ระบบกำลังลองเชื่อมต่ออีกครั้ง</p>}
    {error && <p className="notice error" role="alert">{error}</p>}
    {ballot === undefined ? <div className="empty" role="status">กำลังเชื่อมต่อ…</div> :
      !ballot ? <>
        {accepted && <p className="notice success" role="status">คุณโหวตรอบนี้แล้ว</p>}
        <div className="login-layout"><Hero /><Waiting /></div>
      </> :
      ballot.voted || accepted === ballot.opening ? <PublicScores submitted showLinks={false} /> :
      <Candidates key={ballot.opening} round={ballot} roster={roster && roster.revision === revision ? roster.people : null}
        busy={busy} choose={setSelection} />}
    {selection && <Confirmation selection={selection} busy={busy} dismiss={() => setSelection(null)} submit={submit} />}
  </>;
}
