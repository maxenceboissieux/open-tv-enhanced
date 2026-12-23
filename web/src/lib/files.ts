export function sanitizeFileName(name: string): string {
  return (
    name
      .replace(/[/\\:*?"<>|]/g, "_")
      // eslint-disable-next-line no-control-regex
      .replace(/[\x00-\x1F\x7F]/g, "")
      .replace(/^\.+/, "")
      .replace(/\.+$/, "")
      .trim() || "untitled"
  );
}

/** Local-time timestamp YYYY-MM-DD-HH-mm-ss. */
export function formatTimestamp(date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}-${p(date.getHours())}-${p(date.getMinutes())}-${p(date.getSeconds())}`;
}

/** Extension of the URL path (without dot), or `fallback`. */
export function urlExtension(url: string, fallback = "mp4"): string {
  let path = url;
  try {
    path = new URL(url).pathname;
  } catch {
    path = url.split(/[?#]/)[0];
  }
  const m = /\.([A-Za-z0-9]{1,5})$/.exec(path.split("/").pop() ?? "");
  return m ? m[1].toLowerCase() : fallback;
}
