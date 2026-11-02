import { expect, it } from "vitest";
import { formatTimestamp, urlExtension } from "./files";

it("formats the timestamp with local date parts", () => {
  const d = new Date(2024, 0, 5, 3, 4, 9);
  expect(formatTimestamp(d)).toBe("2024-01-05-03-04-09");
});

it("extracts the url extension with fallback", () => {
  expect(urlExtension("http://h/p/movie.MKV?token=a.b")).toBe("mkv");
  expect(urlExtension("http://h/p/stream")).toBe("mp4");
  expect(urlExtension("http://h.com/")).toBe("mp4");
  expect(urlExtension("not a url/file.avi")).toBe("avi");
});
