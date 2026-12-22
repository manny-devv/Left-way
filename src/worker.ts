interface Env {
  ASSETS: {
    fetch(request: Request): Promise<Response>;
  };
}

type ByteRange =
  | { kind: "range"; start: number; end: number }
  | { kind: "unsatisfiable" }
  | { kind: "ignore" };

function parseByteRange(header: string, total: number): ByteRange {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!match || (!match[1] && !match[2])) {
    return { kind: "ignore" };
  }

  if (!match[1]) {
    const suffixLength = Number(match[2]);
    if (!Number.isSafeInteger(suffixLength)) {
      return { kind: "ignore" };
    }
    if (suffixLength <= 0 || total <= 0) {
      return { kind: "unsatisfiable" };
    }

    return {
      kind: "range",
      start: Math.max(total - suffixLength, 0),
      end: total - 1,
    };
  }

  const start = Number(match[1]);
  const requestedEnd = match[2] ? Number(match[2]) : total - 1;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(requestedEnd)) {
    return { kind: "ignore" };
  }
  if (start >= total || requestedEnd < start) {
    return { kind: "unsatisfiable" };
  }

  return {
    kind: "range",
    start,
    end: Math.min(requestedEnd, total - 1),
  };
}

function withAcceptRanges(
  response: Response,
  body: BodyInit | null = response.body,
): Response {
  if (response.status !== 200) {
    return response;
  }

  const headers = new Headers(response.headers);
  headers.set("Accept-Ranges", "bytes");
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function ifRangeMatches(value: string | null, headers: Headers): boolean {
  if (!value) {
    return true;
  }

  const etag = headers.get("ETag");
  if (etag && !etag.startsWith("W/") && value === etag) {
    return true;
  }

  return value === headers.get("Last-Modified");
}

function errorResponse(message: string, status: number): Response {
  return new Response(message, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const isMediaAsset =
      url.pathname.startsWith("/audio/") || url.pathname.startsWith("/videos/");
    if (
      !isMediaAsset ||
      (request.method !== "GET" && request.method !== "HEAD")
    ) {
      return env.ASSETS.fetch(request);
    }

    const asset = await env.ASSETS.fetch(request);
    if (asset.status !== 200) {
      return asset;
    }

    const rangeHeader = request.headers.get("Range");
    if (!rangeHeader) {
      return withAcceptRanges(asset);
    }

    const contentLength = asset.headers.get("Content-Length");
    let fullAsset: ArrayBuffer | undefined;
    if (request.method === "GET") {
      fullAsset = await asset.arrayBuffer();
    } else if (contentLength === null) {
      const getRequest = new Request(request.url, {
        method: "GET",
        headers: request.headers,
      });
      const getAsset = await env.ASSETS.fetch(getRequest);
      if (getAsset.status !== 200) {
        return getAsset;
      }
      fullAsset = await getAsset.arrayBuffer();
    }

    const total =
      contentLength === null
        ? fullAsset?.byteLength ?? Number.NaN
        : Number(contentLength);
    if (!Number.isSafeInteger(total) || total < 0) {
      return errorResponse("Media asset has no valid Content-Length.", 502);
    }
    if (fullAsset && fullAsset.byteLength !== total) {
      return errorResponse("Media asset size does not match Content-Length.", 502);
    }

    const range = parseByteRange(rangeHeader, total);
    if (range.kind === "ignore" || !ifRangeMatches(request.headers.get("If-Range"), asset.headers)) {
      return withAcceptRanges(asset, fullAsset ?? asset.body);
    }

    const headers = new Headers(asset.headers);
    headers.set("Accept-Ranges", "bytes");

    if (range.kind === "unsatisfiable") {
      headers.set("Content-Range", `bytes */${total}`);
      headers.set("Content-Length", "0");
      return new Response(null, { status: 416, headers });
    }

    const partialLength = range.end - range.start + 1;
    headers.set("Content-Range", `bytes ${range.start}-${range.end}/${total}`);
    headers.set("Content-Length", String(partialLength));

    if (request.method === "HEAD") {
      return new Response(null, { status: 206, headers });
    }

    if (!fullAsset) {
      return errorResponse("Media asset body is unavailable for range response.", 502);
    }

    return new Response(fullAsset.slice(range.start, range.end + 1), {
      status: 206,
      headers,
    });
  },
};
