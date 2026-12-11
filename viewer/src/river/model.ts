export type Lens = "City" | "Trade" | "Designs" | "Wealth" | "Wake";
export const lenses: Lens[] = ["City", "Trade", "Designs", "Wealth", "Wake"];

export interface District {
  wealth: number;
  workers: number;
  awake: boolean | null;
  fired: number | null;
  buildings: Record<string, number>;
}
export interface Trade { from: number; to: number; good: string; qty: number }
export interface Tower { from: number; to: number; built: number; adopted: boolean; tier: number; design: string }
export interface Day {
  day: number;
  score: number;
  compute?: number | null;
  castle: number;
  districts: District[];
  trades: Trade[] | null;
  towers: Tower[];
}
export interface River {
  format: "eridu.river/1";
  run: string;
  seats: string[];
  seed: string;
  rules: string;
  days: Day[];
}

export const metro = "openeridu-ziggurat-metro-01";
export interface City {
  slug: string;
  title: string;
  runMode: string;
  verifiedStatus: string;
  score: number;
  days: number;
  agents: number;
  seed: string;
}

const whole = (n: number) => Number.isSafeInteger(n) && n >= 0;
const identifier = (s: string) => typeof s === "string" && /^[\w .@+-]{1,140}$/.test(s);

// Imported files are observations only. Never treat a claimed run id as a path or a trust badge.
export function readRiver(raw: unknown): River {
  const r = raw as River;
  if (r?.format !== "eridu.river/1" || !identifier(r.run) || !identifier(r.seed) ||
      !identifier(r.rules) || !Array.isArray(r.seats) || !r.seats.every(identifier) ||
      !r.seats.length || r.seats.length > 100 || new Set(r.seats).size !== r.seats.length ||
      !Array.isArray(r.days) || !r.days.length || r.days.length > 5000) {
    throw Error("Expected an eridu.river/1 replay with 1–100 seats and 1–5,000 days.");
  }
  const seat = (i: number) => whole(i) && i < r.seats.length;
  for (const [i, d] of r.days.entries()) {
    if (d?.day !== i + 1 || !Number.isSafeInteger(d.score) || !whole(d.castle) ||
        (d.compute != null && !Number.isFinite(d.compute)) ||
        !Array.isArray(d.districts) || d.districts.length !== r.seats.length ||
        !d.districts.every(s => Number.isSafeInteger(s.wealth) && whole(s.workers) &&
          (s.awake === null || typeof s.awake === "boolean") && (s.fired === null || whole(s.fired)) &&
          (s.fired === null) === (d.trades === null) &&
          s.buildings && typeof s.buildings === "object" && !Array.isArray(s.buildings) &&
          Object.entries(s.buildings).every(([k, v]) => identifier(k) && whole(v))) ||
        !(d.trades === null || (Array.isArray(d.trades) && d.trades.every(t =>
          seat(t.from) && seat(t.to) && t.from !== t.to && identifier(t.good) && whole(t.qty) && t.qty > 0))) ||
        !Array.isArray(d.towers) || !d.towers.every(t => seat(t.from) && seat(t.to) &&
          whole(t.built) && t.built >= 1 && t.built <= d.day && typeof t.adopted === "boolean" &&
          identifier(t.design) && whole(t.tier) && t.tier > 0)) {
      throw Error("Invalid or incomplete observation on day " + (i + 1));
    }
  }
  return r;
}

export const countBuildings = (s: District) => Object.values(s.buildings).reduce((a, b) => a + b, 0);
export const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
export const change = (n: number) => (n > 0 ? "+" : "") + fmt(n);
export const compact = (n: number) => n.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 });
export const leader = (d: Day) => d.districts.reduce((best, s, i) => s.wealth > d.districts[best]!.wealth ? i : best, 0);
export function wealthShare(d: Day, i: number) {
  const total = d.districts.reduce((sum, s) => sum + s.wealth, 0);
  return total > 0 && d.districts.every(s => s.wealth >= 0) ? 100 * d.districts[i]!.wealth / total : null;
}

export interface Stop { day: number; lens: Lens; seat?: number; question: string; clue: string }
export function fieldGuide({ days }: River): Stop[] {
  const stops: Stop[] = [];
  const firstTrade = days.find(d => d.trades?.length);
  if (firstTrade) {
    stops.push({ day: firstTrade.day, lens: "Trade", question: "Who moves goods between districts?",
      clue: "Follow each arrow from sender to recipient. A payment and a shipment count as separate transfers." });
  }
  const firstCopy = days.find(d => d.towers.some(t => t.adopted && t.built === d.day));
  if (firstCopy) {
    const t = firstCopy.towers.find(t => t.adopted && t.built === firstCopy.day)!;
    stops.push({ day: firstCopy.day, lens: "Designs", seat: t.to, question: "Where did this design start?",
      clue: "The line runs from the original designer to the builder. Step back one day to see which tower is new." });
  }
  const asleep = days.find(d => d.districts.some(s => s.awake === false && s.fired));
  if (asleep) stops.push({ day: asleep.day, lens: "Wake", seat: asleep.districts.findIndex(s => s.awake === false && !!s.fired),
    question: "Can a sleeping seat still act?", clue: "Compare its end-of-day wake flag with policy events across the whole day. These measurements cover different times." });
  const last = days[days.length - 1]!;
  stops.push({ day: last.day, lens: "Wealth", question: "How evenly did wealth spread?",
    clue: "Compare the leading district with an equal share. Seat wealth excludes public works. The city score uses a different baseline." });
  return stops;
}

export function download(name: string, value: string, type = "text/csv") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([value], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export function districtCsv(r: River) {
  const rows = ["day,seat_index,score,wealth,workers,buildings,awake,policy_fired,transfers_sent,transfers_received,towers,adopted"];
  for (const d of r.days) d.districts.forEach((s, i) => {
    const standing = d.towers.filter(t => t.to === i);
    rows.push([d.day, i, d.score, s.wealth, s.workers, countBuildings(s), s.awake, s.fired,
      d.trades?.filter(t => t.from === i).length, d.trades?.filter(t => t.to === i).length,
      standing.length, standing.filter(t => t.adopted).length].join(","));
  });
  return rows.join("\n");
}
