import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ChevronRight, LockKeyhole, LogOut, Trophy, UserRound, Vote } from "lucide-react";
import { fullName, roundOptionLabel, type Candidate, type EventState, type Person } from "../lib/contracts";
import { siteBrand, siteName, siteSubtitle } from "../lib/branding";
import { ApiError, post, request } from "./api";
import { Organizer } from "./organizer";
import { BrowserVoting } from "./browser-voting";
import { PublicScores } from "./public-scores";
import { Hero, Scoreboard, Waiting } from "./presentation";

type View = "vote" | "scores" | "admin";
function Login({ onSuccess, control }: { onSuccess: () => Promise<void>; control: boolean }) {
  const [code, setCode] = useState("");
  const [person, setPerson] = useState<Person | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (person) {
        await post("auth/confirm", { personId: person.id });
        await onSuccess();
      } else {
        setPerson(await post<Person>("auth/identify", { empCode: code }));
      }
    } catch (problem) {
      setError((problem as Error).message);
      if (problem instanceof ApiError && problem.code === "CONFIRM_REQUIRED") setPerson(null);
    } finally {
      setBusy(false);
    }
  }

  return <div className="login-layout"><Hero /><section className="login-card" aria-labelledby="login-title">
    <div className="login-heading">
      <div className="feature-icon"><Vote size={27} /></div>
      <div>
        <h2 id="login-title">{person ? "ยืนยันชื่อของคุณ" : control ? "เข้าสู่ระบบผู้ควบคุมงาน" : "เข้าสู่ระบบดูผลโหวต"}</h2>
        {person && <p className="muted">ตรวจสอบชื่อก่อนเข้าใช้งาน</p>}
      </div>
    </div>
    <form className="form-stack" onSubmit={submit}>
      {person ? <div className="person-confirm"><UserRound size={22} /><strong>{fullName(person)}</strong></div> : <>
        <label htmlFor="emp-code">{control ? "รหัสผู้ควบคุมงาน" : "รหัสพนักงาน"}</label>
        <input id="emp-code" value={code} maxLength={80} onChange={(e) => setCode(e.target.value)}
          autoCapitalize="none" spellCheck={false} autoComplete="username" required />
      </>}
      <button className="primary" disabled={busy || !code.trim()}>
        {busy ? "กำลังตรวจสอบ…" : person ? "ยืนยันและเข้าใช้งาน" : "ตรวจสอบรหัส"} <ChevronRight size={19} />
      </button>
      {person && <button type="button" className="secondary" disabled={busy} onClick={() => {
        setPerson(null); setError("");
      }}>แก้ไขรหัส</button>}
    </form>
    {error && <p className="notice error" role="alert">{error}</p>}
  </section></div>;
}

export function Awards({ view }: { view: View }) {
  const [event, setEvent] = useState<EventState | null | undefined>();
  const [roster, setRoster] = useState<Candidate[] | null>(null);
  const [retryRoster, setRetryRoster] = useState(0);
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ message: string; error?: boolean } | null>(null);
  const [chosenRound, setChosenRound] = useState<number | null>(null);
  const [historyLogin, setHistoryLogin] = useState(false);
  const stateRequest = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    stateRequest.current?.abort();
    const controller = new AbortController();
    stateRequest.current = controller;
    try {
      const state = await request<EventState>("state", { signal: controller.signal });
      if (controller.signal.aborted) return;
      setEvent(state);
      setOffline(false);
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof ApiError && error.code === "AUTH_REQUIRED") {
        setEvent(null);
        setRoster(null);
        setOffline(false);
      } else {
        setOffline(true);
      }
    }
  }, []);

  useEffect(() => {
    void refresh();
    return () => stateRequest.current?.abort();
  }, [refresh]);

  const canPoll = event !== null;
  useEffect(() => {
    if (!canPoll) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      if (cancelled) return;
      const start = Date.now();
      if (document.visibilityState === "visible") await refresh();
      if (!cancelled) timer = setTimeout(poll, Math.max(100, 1_500 - (Date.now() - start)));
    }
    timer = setTimeout(poll, 1_500);
    const onVisible = () => { if (document.visibilityState === "visible") void refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [canPoll, refresh]);

  const rosterVersion = view === "vote" ? undefined : event?.rosterVersion;
  const viewer = event?.viewer.id;
  const [rosterProblem, setRosterProblem] = useState(false);
  useEffect(() => {
    if (!rosterVersion || !viewer) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    void request<Candidate[]>("roster", { signal: controller.signal }).then((data) => {
      if (controller.signal.aborted) return;
      setRoster(data);
      setRosterProblem(false);
    }, () => {
      if (controller.signal.aborted) return;
      setRosterProblem(true);
      timer = setTimeout(() => setRetryRoster((value) => value + 1), 2_000);
    });
    return () => { controller.abort(); clearTimeout(timer); };
  }, [rosterVersion, viewer, retryRoster]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setChosenRound(Number(params.get("round")) || null);
    setHistoryLogin(params.get("history") === "1");
  }, []);

  async function changePerson() {
    setBusy(true);
    setNotice(null);
    try {
      await post("auth/logout");
      await refresh();
    } catch (error) {
      setNotice({ message: (error as Error).message, error: true });
    } finally {
      setBusy(false);
    }
  }

  const active = event?.rounds.find((round) => round.status === "open");
  const currentScores = event?.rounds.filter((round) => round.status !== "waiting") ?? [];
  const scoredRounds = [...currentScores, ...(event?.pastRounds ?? [])];
  const scoreRound = scoredRounds.find((round) => round.id === chosenRound) ?? active ?? currentScores.at(-1) ?? scoredRounds[0];

  return <>
    <header className="topbar"><div className="topbar-inner">
      <a className="brand" href="/" aria-label={siteName}>
        <img className="brand-mark" src="/skilllink-mark.webp" alt="" width={288} height={166} />
        <span className="brand-name"><strong>{siteBrand}</strong><span>{siteSubtitle}</span></span>
      </a>
      <nav aria-label="เมนูหลัก">
        <a href="/" aria-current={view === "vote" ? "page" : undefined}><Vote size={17} /> โหวต</a>
        <a href="/scores" aria-current={view === "scores" ? "page" : undefined}><Trophy size={17} /> คะแนนสด</a>
        <a href="/admin" aria-current={view === "admin" ? "page" : undefined}>
          <LockKeyhole size={16} /> ผู้ควบคุมงาน</a>
      </nav>
    </div></header>
    <main className="shell">
      {event && <div className="account"><span><UserRound size={17} /> {fullName(event.viewer)}</span>
        <button onClick={changePerson} disabled={busy} className="text-button"><LogOut size={16} /> ออกจากระบบ</button>
      </div>}
      {offline && view !== "vote" && <p className="notice error" role="status">
        การเชื่อมต่อสะดุด ระบบกำลังลองเชื่อมต่ออีกครั้ง
      </p>}
      {rosterProblem && event && <p className="notice error" role="status">กำลังลองโหลดรายชื่ออีกครั้ง</p>}
      {notice && <p className={`notice ${notice.error ? "error" : "success"}`} role={notice.error ? "alert" : "status"}>
        {notice.message}
      </p>}
      {view === "vote" ? <BrowserVoting /> :
        event === undefined ? <div className="empty" role="status">กำลังเชื่อมต่อ…</div> :
        event === null ? (view === "scores" && !historyLogin ? <PublicScores /> :
          <Login onSuccess={refresh} control={view === "admin"} />) :
        view === "admin" ? <Organizer key={viewer} event={event} roster={roster} refresh={refresh} /> :
        <>
          {!!scoredRounds.length && <label className="score-picker">เลือกรอบ
            <select value={scoreRound?.id ?? ""} onChange={(e) => setChosenRound(Number(e.target.value))}>
              {scoredRounds.map((round) => <option key={round.id} value={round.id}>
                {roundOptionLabel(round)}
              </option>)}
            </select>
          </label>}
          {scoreRound && roster ? <Scoreboard round={scoreRound} roster={roster} /> :
            scoreRound ? <div className="empty">กำลังโหลดรายชื่อ…</div> : <Waiting />}
        </>}
    </main>
  </>;
}
