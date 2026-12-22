import assert from "node:assert/strict";
import test from "node:test";
import worker from "../src/worker.ts";

const audioBytes = new Uint8Array([10, 20, 30, 40, 50, 60]);

function createEnv({ includeContentLength = true, contentType = "audio/mpeg" } = {}) {
  const headers = {
    "Content-Type": contentType,
    ETag: '"audio-v1"',
    "Last-Modified": "Mon, 22 Dec 2026 08:00:00 GMT",
  };
  if (includeContentLength) {
    headers["Content-Length"] = String(audioBytes.length);
  }

  return {
    ASSETS: {
      fetch: async () =>
        new Response(audioBytes, {
          headers,
        }),
    },
  };
}

test("returns the requested byte range for audio GET requests", async () => {
  const request = new Request("https://example.com/audio/song.mp3", {
    headers: { Range: "bytes=1-3" },
  });
  const response = await worker.fetch(request, createEnv());

  assert.equal(response.status, 206);
  assert.equal(response.headers.get("Accept-Ranges"), "bytes");
  assert.equal(response.headers.get("Content-Range"), "bytes 1-3/6");
  assert.equal(response.headers.get("Content-Length"), "3");
  assert.deepEqual([...new Uint8Array(await response.arrayBuffer())], [20, 30, 40]);
});

test("supports suffix byte ranges", async () => {
  const request = new Request("https://example.com/audio/song.mp3", {
    headers: { Range: "bytes=-2" },
  });
  const response = await worker.fetch(request, createEnv());

  assert.equal(response.status, 206);
  assert.equal(response.headers.get("Content-Range"), "bytes 4-5/6");
  assert.deepEqual([...new Uint8Array(await response.arrayBuffer())], [50, 60]);
});

test("infers asset length when the binding omits Content-Length", async () => {
  const request = new Request("https://example.com/audio/song.mp3", {
    headers: { Range: "bytes=2-4" },
  });
  const response = await worker.fetch(request, createEnv({ includeContentLength: false }));

  assert.equal(response.status, 206);
  assert.equal(response.headers.get("Content-Range"), "bytes 2-4/6");
  assert.deepEqual([...new Uint8Array(await response.arrayBuffer())], [30, 40, 50]);
});

test("returns 416 for ranges outside a media asset", async () => {
  const request = new Request("https://example.com/audio/song.mp3", {
    headers: { Range: "bytes=6-" },
  });
  const response = await worker.fetch(request, createEnv());

  assert.equal(response.status, 416);
  assert.equal(response.headers.get("Content-Range"), "bytes */6");
  assert.equal(response.headers.get("Accept-Ranges"), "bytes");
});

test("answers range HEAD requests with partial content headers and no body", async () => {
  const request = new Request("https://example.com/audio/song.mp3", {
    method: "HEAD",
    headers: { Range: "bytes=0-1" },
  });
  const response = await worker.fetch(request, createEnv());

  assert.equal(response.status, 206);
  assert.equal(response.headers.get("Content-Range"), "bytes 0-1/6");
  assert.equal(response.headers.get("Content-Length"), "2");
  assert.equal(await response.text(), "");
});

test("adds Accept-Ranges to full audio responses", async () => {
  const request = new Request("https://example.com/audio/song.mp3");
  const response = await worker.fetch(request, createEnv());

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Accept-Ranges"), "bytes");
});

test("returns byte ranges for video assets too", async () => {
  const request = new Request("https://example.com/videos/clip.mp4", {
    headers: { Range: "bytes=1-3" },
  });
  const response = await worker.fetch(
    request,
    createEnv({ contentType: "video/mp4" }),
  );

  assert.equal(response.status, 206);
  assert.equal(response.headers.get("Content-Type"), "video/mp4");
  assert.equal(response.headers.get("Content-Range"), "bytes 1-3/6");
  assert.deepEqual([...new Uint8Array(await response.arrayBuffer())], [20, 30, 40]);
});

test("does not apply byte ranges outside media directories", async () => {
  const nonMediaRequest = new Request("https://example.com/archive/clip.mp4", {
    headers: { Range: "bytes=1-3" },
  });
  const response = await worker.fetch(nonMediaRequest, createEnv());

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Accept-Ranges"), null);
});
