import { useEffect, useState } from "react";
import type { Candidate, PublicScores as Snapshot } from "../lib/contracts";
import { request } from "./api";
import { Scoreboard, Waiting } from "./presentation";

export function PublicScores({ submitted = false, showLinks = true }: { submitted?: boolean; showLinks?: boolean } = {}) {
  const [snapshot, setSnapshot] = useState<Snapshot | null | undefined>();
  const [roster, setRoster] = useState<Candidate[]>([]);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let portraitVersion = "";
    async function poll() {
      if (controller.signal.aborted) return;
      const start = Date.now();
      try {
        const { live } = await request<{ live: Snapshot | null }>(
          `scores/live?portraits=${portraitVersion}`, { signal: controller.signal });
        if (controller.signal.aborted) return;
        portraitVersion = live?.portraitVersion ?? "";
        if (!live) setRoster([]);
        else if (live.people) setRoster(live.people);
        setSnapshot(live);
        setOffline(false);
      } catch {
        if (controller.signal.aborted) return;
        setOffline(true);
      }
      timer = setTimeout(poll, Math.max(100, 1_500 - (Date.now() - start)));
    }
    void poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, []);

  return <>
    {offline ? <p className="notice error" role="status">การเชื่อมต่อสะดุด ระบบกำลังลองเชื่อมต่ออีกครั้ง</p> :
      snapshot === undefined ? <div className="empty" role="status">กำลังโหลดคะแนน…</div> :
      snapshot ? <Scoreboard round={snapshot.round} roster={roster} submitted={submitted} /> : <Waiting />}
    {showLinks && <div className="row-actions score-signin">
      <a href="/" className="secondary">ไปหน้าโหวต</a>
      <a href="/scores?history=1" className="secondary">เข้าสู่ระบบเพื่อดูผลรอบที่ปิดแล้ว</a>
    </div>}
  </>;
}
