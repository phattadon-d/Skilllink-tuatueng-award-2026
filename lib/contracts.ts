export const employeeRoles = ["employee", "ceo", "organizer"] as const;
export type Role = typeof employeeRoles[number];
export const roleNames: Record<Role, string> = {
  employee: "พนักงาน",
  ceo: "CEO",
  organizer: "ผู้จัดงาน",
};
export type RoundStatus = "waiting" | "open" | "closed";
export const organizerPasswordMinLength = 4;

export interface Person {
  id: number;
  firstName: string;
  lastName: string;
}

export interface Candidate extends Person {
  photo: string | null;
  active?: boolean;
  nickname?: string | null;
}

export interface ManagedEmployee extends Person {
  empCode: string;
  role: Role;
  active: boolean;
  nickname?: string | null;
}

export interface Score {
  id: number;
  count: number;
  rank: number;
}

export interface Round {
  id: number;
  order: number;
  eventName: string;
  roundCount: number;
  name: string;
  description: string;
  status: RoundStatus;
  opening: string | null;
  revision: string;
  voted: boolean;
  total: number;
  scores: Score[];
}

export interface EventState {
  viewer: Person & { role: Role };
  organizer: boolean;
  participants: number;
  currentEvent: { id: number; name: string };
  rosterVersion: string;
  rounds: Round[];
  pastRounds: Round[];
}

export type ScoreRound = Pick<Round, "id" | "order" | "eventName" | "roundCount" | "name" | "status" | "total" | "scores">;

export interface PublicScores {
  round: ScoreRound;
  portraitVersion: string;
  people: Candidate[] | null;
}

export interface BrowserBallot {
  id: number;
  order: number;
  eventName: string;
  roundCount: number;
  name: string;
  description: string;
  opening: string;
  voted: boolean;
  rosterVersion: string;
}

export const fullName = (person: Person) => `${person.firstName} ${person.lastName}`;
export const nameWithNickname = (person: Person & { nickname?: string | null }) =>
  person.nickname ? `${fullName(person)} (${person.nickname})` : fullName(person);
export const statusNames = { waiting: "ยังไม่เปิด", open: "เปิดโหวต", closed: "ปิดแล้ว" } as const;
export const roundOptionLabel = (round: Pick<Round, "order" | "name" | "status">) =>
  `รอบที่ ${round.order} · ${round.name} · ${statusNames[round.status]}`;
