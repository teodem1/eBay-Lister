import { beforeEach, describe, expect, it, vi } from "vitest";

const blob = vi.hoisted(() => ({ head: vi.fn(), get: vi.fn(), put: vi.fn() }));

vi.mock("@vercel/blob", async (orig) => ({ ...(await orig<typeof import("@vercel/blob")>()), ...blob }));

import { BlobNotFoundError } from "@vercel/blob";
import { blobBackend, updateFile } from "./store";

const body = (text: string) => ({
  statusCode: 200,
  stream: new Response(text).body,
  blob: { etag: '"cdn-etag"' },
});

describe("blobBackend conditional writes", () => {
  beforeEach(() => vi.resetAllMocks());

  it("writes with the ETag from head(), not the download's CDN ETag", async () => {
    blob.head.mockResolvedValue({ etag: '"api-etag"' });
    blob.get.mockResolvedValue(body("[1]"));
    blob.put.mockResolvedValue({});
    const b = blobBackend({ BLOB_READ_WRITE_TOKEN: "x" })!;

    await updateFile<number[]>(b, "batch/x.json", (t) => (t ? JSON.parse(t) : []), (v) => [...v, 2]);

    expect(blob.put).toHaveBeenCalledTimes(1);
    expect(blob.put.mock.calls[0][1]).toBe("[1,2]");
    expect(blob.put.mock.calls[0][2]).toMatchObject({ ifMatch: '"api-etag"' });
    // head before get: a write in between then conflicts instead of being lost.
    expect(blob.head.mock.invocationCallOrder[0]).toBeLessThan(blob.get.mock.invocationCallOrder[0]);
  });

  it("treats a missing file as empty and writes it without a condition", async () => {
    blob.head.mockRejectedValue(new BlobNotFoundError());
    blob.put.mockResolvedValue({});
    const b = blobBackend({ BLOB_READ_WRITE_TOKEN: "x" })!;

    await updateFile<number[]>(b, "batch/x.json", (t) => (t ? JSON.parse(t) : []), (v) => [...v, 1]);

    expect(blob.get).not.toHaveBeenCalled();
    expect(blob.put.mock.calls[0][2]).not.toHaveProperty("ifMatch");
  });
});
