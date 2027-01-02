import { describe, expect, it } from "vitest";
import { jolpica, openF1 } from "@/collector/sources/f1";
import { fetchStandings } from "@/collector/standings";
import type { Fetcher } from "@/collector/types";

// 해가 바뀐 직후(새 시즌 자료가 아직 없을 때) 수집이 실패로 남지 않는지
const res = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, statusText: status === 404 ? "Not Found" : "OK" });

describe("새해 첫 주 (새 시즌 자료 없음)", () => {
  it("OpenF1 이 자료 없는 해에 404 를 주면 그 해는 건너뛴다", async () => {
    const urls: string[] = [];
    const fetcher: Fetcher = async (input) => {
      const url = String(input);
      urls.push(url);
      if (url.includes("year=2028")) return res({ detail: "No results found." }, 404);
      if (url.includes("/sessions"))
        return res([{ session_key: 1, session_name: "Race", date_start: "2027-03-14T04:00:00Z", meeting_key: 9, circuit_short_name: "Melbourne", year: 2027 }]);
      return res([{ meeting_key: 9, meeting_name: "Australian Grand Prix" }]);
    };
    const matches = await openF1(fetcher, () => new Date("2027-01-02T00:00:00Z"), { delayMs: 0, retryWaitMs: 0 }).fetchMatches("current");
    expect(matches).toHaveLength(1);
    expect(urls.some((u) => u.includes("year=2028"))).toBe(true);
  });

  it("OpenF1 의 다른 오류는 그대로 실패", async () => {
    const fetcher: Fetcher = async () => res({}, 400);
    await expect(openF1(fetcher, () => new Date("2027-01-02T00:00:00Z"), { delayMs: 0 }).fetchMatches("current")).rejects.toThrow("400");
  });

  it("Jolpica 'current' 가 비어 있으면 지난 시즌 일정을 받는다", async () => {
    const urls: string[] = [];
    const fetcher: Fetcher = async (input) => {
      const url = String(input);
      urls.push(url);
      if (url.includes("/current/races/")) return res({ MRData: { RaceTable: { season: "2027", Races: [] } } });
      if (url.includes("/2026/races/"))
        return res({
          MRData: {
            RaceTable: {
              season: "2026",
              Races: [{ season: "2026", round: "24", raceName: "Abu Dhabi Grand Prix", date: "2026-12-06", time: "13:00:00Z", Circuit: { circuitName: "Yas Marina" } }],
            },
          },
        });
      return res({ MRData: { total: "0", RaceTable: { Races: [] } } });
    };
    const matches = await jolpica(fetcher, { delayMs: 0 }).fetchMatches("current");
    expect(matches.length).toBeGreaterThan(0);
    expect(matches[0].season).toBe("2026");
    // 결과도 지난 시즌 것을 받는다
    expect(urls.filter((u) => u.includes("/2026/results/")).length).toBeGreaterThan(0);
  });

  it("K리그 순위가 올해 비어 있으면 지난 시즌 순위를 준다", async () => {
    const years: string[] = [];
    const fetcher: Fetcher = async (input) => {
      const year = new URL(String(input)).searchParams.get("year")!;
      years.push(year);
      if (year === "2027") return res({ data: { teamRank: [] } });
      return res({
        data: {
          teamRank: [{ rank: 1, teamId: "K05", teamName: "전북", gainPoint: 76, winCnt: 23, tieCnt: 7, lossCnt: 8, gameCount: 38, gainGoal: 60, lossGoal: 30, gapCnt: 30 }],
        },
      });
    };
    const [table] = await fetchStandings({ source: "kleague", league: "1" }, { fetcher, now: new Date("2027-01-02T00:00:00Z") });
    expect(years).toEqual(["2027", "2026"]);
    expect(table.season).toBe("2026");
    expect(table.groups[0].rows).toHaveLength(1);
  });
});
