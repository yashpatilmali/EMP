// Small fetch wrapper: JSON in/out, server errors surfaced as `err.errors`.

export class ApiError extends Error {
  constructor(errors) {
    super(errors.join("; "));
    this.errors = errors;
  }
}

async function request(method, url, body) {
  const options = { method, headers: {} };
  if (body instanceof FormData) options.body = body;
  else if (body !== undefined) {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  const res = await fetch(url, options);
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.errors || [`Request failed (${res.status})`]);
  return data;
}

export const api = {
  get: (url) => request("GET", url),
  post: (url, body) => request("POST", url, body),
  put: (url, body) => request("PUT", url, body),
  del: (url) => request("DELETE", url),
};

export const errorList = (err) => (err instanceof ApiError ? err.errors : [err.message]);

/** "attachment; filename*=UTF-8''SP%2002-05-2026.docx" -> "SP 02-05-2026.docx" */
export function downloadName(header, fallback) {
  const star = /filename\*=UTF-8''([^;]+)/i.exec(header || "");
  if (star) return decodeURIComponent(star[1]);
  const plain = /filename="([^"]+)"/i.exec(header || "");
  return plain ? plain[1] : fallback;
}

/** POST `body` and save the file the server returns; resolves to the file name and the response. */
export async function downloadFile(url, body, fallback) {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError(data.errors || [`Request failed (${res.status})`]);
  }
  const blob = await res.blob();
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = downloadName(res.headers.get("Content-Disposition"), fallback);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return { name: a.download, res };
}
