export const styles = {
  tryhard: { label: "Tryhard", description: "Frases curtas, placar e objetivos." },
  fun: { label: "For Fun", description: "Reações bem-humoradas às suas jogadas." },
};
export const frequencies = {
  quiet: { name: "Discreta", gap: 20, chatter: 180 },
  balanced: { name: "Equilibrada", gap: 12, chatter: 100 },
  frequent: { name: "Frequente", gap: 5, chatter: 60 },
};

export interface Personality {
  style: keyof typeof styles;
  frequency: keyof typeof frequencies;
  gossip: boolean;
  muted: boolean;
}

export function personality(coach: Partial<Personality>): Personality {
  return {
    style: coach.style === "fun" ? "fun" : "tryhard",
    frequency: coach.frequency === "frequent" || coach.frequency === "quiet" ? coach.frequency : "balanced",
    gossip: coach.gossip === true,
    muted: coach.muted === true,
  };
}

export const commentLimit = 5;
export const commentInterval = 90;
export interface CommentaryState {
  enabled: boolean;
  requests: number;
  status: "off" | "waiting" | "loading" | "ready" | "fallback";
}
