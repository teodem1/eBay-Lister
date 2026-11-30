import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { pickGenres } = await import("./pickGenres");

const fake = (parsed: unknown) => {
  const parse = vi.fn().mockResolvedValue({ parsed_output: parsed });
  return { client: { beta: { messages: { parse } } } as unknown as Anthropic, parse };
};

describe("pickGenres", () => {
  it("asks Haiku once for the whole batch and keeps only ids it was given", async () => {
    const { client, parse } = fake({ picks: [{ id: "a", genre: "Blues" }, { id: "x", genre: "Jazz" }] });
    const out = await pickGenres([{ id: "a", artist: "John Lee Hooker", title: "The Definitive Collection", year: 1997, hints: ["Rock"] }], client);
    expect(out).toEqual([{ id: "a", genre: "Blues" }]);
    expect(parse).toHaveBeenCalledTimes(1);
    const req = parse.mock.calls[0][0];
    expect(req.model).toBe("claude-haiku-5-5");
    expect(req.messages[0].content).toContain("artist=John Lee Hooker | album=The Definitive Collection | year=1997 | hints=Rock");
  });
  it("makes no call for an empty list", async () => {
    const { client, parse } = fake({ picks: [] });
    expect(await pickGenres([], client)).toEqual([]);
    expect(parse).not.toHaveBeenCalled();
  });
});
