import { CalendarDays, CircleCheck, Sparkles, Trophy } from "lucide-react";
import type { Candidate, ScoreRound } from "../lib/contracts";
import { fullName } from "../lib/contracts";
import { siteBrand, siteSubtitle } from "../lib/branding";

export function Stage() {
  return <div className="stage" aria-hidden="true">
    <span className="glint one">✦</span><span className="glint two">✧</span><span className="glint three">✦</span>
  </div>;
}

export function Hero() {
  return <section className="hero">
    <div className="hero-content">
      <p className="hero-label"><CalendarDays size={17} /> <time dateTime="2026-12-24">24 ธันวาคม 2026</time></p>
      <h1>{siteBrand}{" "}<span className="hero-subtitle">{siteSubtitle}</span></h1>
    </div>
  </section>;
}

export function Portrait({ person }: { person: Candidate }) {
  return <div className="portrait" aria-hidden="true">
    {person.photo ? <img src={person.photo} alt="" /> :
      <span>{Array.from(person.firstName)[0]}{Array.from(person.lastName)[0]}</span>}
  </div>;
}

export function Scoreboard({ round, roster, submitted }: {
  round: ScoreRound; roster: Candidate[]; submitted?: boolean;
}) {
  return <>
    {submitted && <div className="notice success" role="status"><CircleCheck size={20} /> คุณโหวตรอบนี้แล้ว</div>}
    <section className="banner score-banner">
      <Stage />
      <div>
        <p className="banner-label">{round.status === "open" ? "● คะแนนสด" : "ผลโหวต"} · รอบ {round.order} / {round.roundCount}</p>
        <h1>{round.name}</h1>
        <p>{round.eventName}</p>
        <p>{round.status === "open" ? "อัปเดตคะแนนอัตโนมัติ" : "ปิดโหวตแล้ว"}</p>
      </div>
      <div className="live-total"><Trophy size={20} /><strong>{round.total}</strong><span>คะแนนรวม</span></div>
    </section>
    <section className="score-section" aria-label="อันดับคะแนน">
      <h2>อันดับคะแนน</h2>
      {!round.scores.length ? <div className="empty"><Trophy size={34} /><p>ยังไม่มีคะแนนในรอบนี้</p></div> :
        <ol className="ranking">
          {round.scores.map(({ id, rank, count }) => {
            const person = roster.find((entry) => entry.id === id);
            if (!person) return null;
            return <li className="ranking-row" key={id}>
              <span className="rank" data-rank={rank} aria-label={`อันดับ ${rank}`}>{rank}</span>
              <Portrait person={person} />
              <div className="rank-person"><strong>{fullName(person)}</strong>
                <div className="meter" aria-hidden="true"><span style={{ width: `${100 * count / round.total}%` }} /></div>
              </div>
              <div className="score-count"><strong>{count}</strong><small>คะแนน</small></div>
            </li>;
          })}
        </ol>}
    </section>
  </>;
}

export function Waiting() {
  return <section className="banner waiting"><Stage /><div>
    <Sparkles size={30} /><h1>รอผู้จัดเปิดรอบโหวต</h1>
    <p>เมื่อเปิดรอบแล้ว หน้านี้จะเปลี่ยนให้โดยอัตโนมัติ</p>
  </div></section>;
}
