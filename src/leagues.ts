export interface League {
  id: string;
  text: string;
}

/** Current softcore trade league: the challenge league, not HC and not Standard. */
export function pickSoftcoreLeague(leagues: { id: string }[]): string {
  const soft = leagues.filter((league) => !/^(hc\b|hardcore\b)/i.test(league.id));
  const challenge = soft.find((league) => !/^standard$/i.test(league.id));
  return (challenge ?? soft[0] ?? leagues[0])?.id ?? "Standard";
}

export function parseTradeLeagues(payload: unknown): League[] {
  const result = (payload as { result?: { id?: string; text?: string }[] })?.result;
  if (!Array.isArray(result)) return [];
  return result
    .filter((league) => league.id)
    .map((league) => ({ id: league.id as string, text: league.text || (league.id as string) }));
}

export function parseNinjaLeagues(payload: unknown): League[] {
  if (!Array.isArray(payload)) return [];
  return payload
    .filter((league) => league && typeof league.id === "string")
    .map((league) => ({ id: league.id as string, text: (league.name as string) || (league.id as string) }));
}
