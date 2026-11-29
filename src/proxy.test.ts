import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { accessToken } from "./lib/auth/access";
import { proxy } from "./proxy";

const call = (path: string, headers: Record<string, string> = {}) =>
  proxy(new NextRequest(`https://app.example${path}`, { headers }));
const post = (path: string, headers: Record<string, string> = {}) =>
  proxy(new NextRequest(`https://app.example${path}`, { method: "POST", headers }));
const passed = (res: Response) => res.headers.get("x-middleware-next") === "1";

describe("proxy", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("lets an API call through with the key header", async () => {
    vi.stubEnv("APP_ACCESS_KEY", "s3cret-key");
    expect(passed(await call("/api/listing/refresh", { "x-elister-key": "s3cret-key" }))).toBe(true);
  });

  it("refuses a wrong or missing header with the locked message", async () => {
    vi.stubEnv("APP_ACCESS_KEY", "s3cret-key");
    for (const headers of [{ "x-elister-key": "wrong" }, {} as Record<string, string>]) {
      const res = await call("/api/listing/refresh", headers);
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "This app is locked. Open it and enter the access key." });
    }
  });

  it("does not open pages with the header", async () => {
    vi.stubEnv("APP_ACCESS_KEY", "s3cret-key");
    const res = await call("/auto", { "x-elister-key": "s3cret-key" });
    expect(res.headers.get("location")).toBe("https://app.example/unlock?next=%2Fauto");
  });

  it("still accepts the phone's cookie", async () => {
    vi.stubEnv("APP_ACCESS_KEY", "s3cret-key");
    const cookie = `el_access=${await accessToken("s3cret-key")}`;
    expect(passed(await call("/api/listing/refresh", { cookie }))).toBe(true);
  });

  it("refuses the key header where only the phone may act (starting, sending, dismissing batches)", async () => {
    vi.stubEnv("APP_ACCESS_KEY", "s3cret-key");
    for (const path of ["/api/batch/run", "/api/batch/apply", "/api/batch/dismiss", "/api/batch/apply/", "/api/batch/%61pply", "/api/Batch/Apply", "/api/batch/review", "/api/batch/edit"]) {
      const res = await post(path, { "x-elister-key": "s3cret-key" });
      expect(res.status, path).toBe(401);
    }
    const cookie = `el_access=${await accessToken("s3cret-key")}`;
    expect(passed(await post("/api/batch/apply", { cookie }))).toBe(true);
    expect(passed(await post("/api/batch/proposals", { "x-elister-key": "s3cret-key" }))).toBe(true);
    expect(passed(await post("/api/batch/runs/r1", { "x-elister-key": "s3cret-key" }))).toBe(true);
    for (const path of ["/api/batch/runs/r1", "/api/batch", "/api/comps", "/api/listing/refresh/read"]) {
      expect(passed(await call(path, { "x-elister-key": "s3cret-key" })), path).toBe(true);
    }
  });

  it("never lets the key header change eBay, only the phone or the write key", async () => {
    vi.stubEnv("APP_ACCESS_KEY", "s3cret-key");
    vi.stubEnv("APP_WRITE_KEY", "wr1te-key");
    const key = { "x-elister-key": "s3cret-key" };
    for (const path of ["/api/listing/publish", "/api/listing/revise", "/api/listing/update-details", "/api/listing/refresh/apply", "/api/ads/apply", "/api/listing/generate", "/api/listing/refresh/preview"]) {
      expect((await post(path, key)).status, path).toBe(401);
    }
    expect((await call("/api/ads/rates", key)).status).toBe(401);
    // A GET-only allowance never opens a POST to the same path.
    expect((await post("/api/comps", key)).status).toBe(401);
    const write = { "x-elister-write-key": "wr1te-key" };
    expect(passed(await post("/api/listing/refresh/apply", write))).toBe(true);
    expect(passed(await post("/api/listing/update-details", write))).toBe(true);
    expect((await post("/api/listing/publish", write)).status).toBe(401);
    expect((await post("/api/listing/refresh/apply", { "x-elister-write-key": "wrong" })).status).toBe(401);
  });

  it("refuses the write key header when no write key is set", async () => {
    vi.stubEnv("APP_ACCESS_KEY", "s3cret-key");
    vi.stubEnv("APP_WRITE_KEY", "");
    expect((await post("/api/listing/refresh/apply", { "x-elister-write-key": "" })).status).toBe(401);
  });

  it("never unlocks the phone's cookie for a request carrying a key header", async () => {
    vi.stubEnv("APP_ACCESS_KEY", "s3cret-key");
    const res = await post("/api/unlock", { "x-elister-key": "s3cret-key" });
    expect(res.status).toBe(401);
    expect(passed(await post("/api/unlock"))).toBe(true);
  });

  it("stays open when no key is set", async () => {
    vi.stubEnv("APP_ACCESS_KEY", "");
    expect(passed(await call("/api/listing/refresh"))).toBe(true);
  });
});
