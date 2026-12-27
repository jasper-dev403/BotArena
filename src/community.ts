// The only data allowed to cross from a community author to review.
type Rules = { id: string; version: string; prompt: string };
export function communityDraft(value: unknown, game: Rules) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("Choose a BotArena submission file.");
  const v = value as Record<string, unknown>;
  const { name, source, generation, kind, customPrompt, share } = v;
  if (
    v.format !== "botarena-1" ||
    v.game !== game.id ||
    v.version !== game.version
  )
    throw Error("This file is for a different game or ruleset.");
  if (
    typeof name !== "string" ||
    !name.trim() ||
    name.length > 40 ||
    /[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(name)
  )
    throw Error("Use a plain bot name of up to 40 characters.");
  if (
    typeof source !== "string" ||
    !source.trim() ||
    source.includes("\0") ||
    new TextEncoder().encode(source).length > 32768
  )
    throw Error("Supply JavaScript up to 32 KiB.");
  if (
    typeof kind !== "string" ||
    !["manual", "custom", "standard", "unspecified"].includes(kind) ||
    typeof generation !== "string" ||
    generation.length > 160 ||
    typeof customPrompt !== "string" ||
    customPrompt.length > 12000 ||
    typeof share !== "boolean"
  )
    throw Error("Invalid submission details.");
  if (kind === "standard" && v.standardPrompt !== game.prompt)
    throw Error(
      "The Standard prompt has changed. Check the prompt before submitting.",
    );
  return {
    format: "botarena-1",
    game: game.id,
    version: game.version,
    name: name.trim(),
    source,
    kind,
    customPrompt: kind === "custom" ? customPrompt : "",
    generation,
    share,
    standardPrompt: kind === "standard" ? game.prompt : "",
  };
}
export type Draft = ReturnType<typeof communityDraft>;
