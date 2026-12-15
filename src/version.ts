/** True when `next` is a newer dotted version than `current`. `v` prefixes are ignored. */
export function isNewerVersion(current: string, next: string): boolean {
  const parse = (value: string) =>
    value
      .trim()
      .replace(/^v/i, "")
      .split(".")
      .map((part) => {
        const number = Number(part);
        return Number.isFinite(number) ? number : 0;
      });
  const left = parse(current);
  const right = parse(next);
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const currentPart = left[index] ?? 0;
    const nextPart = right[index] ?? 0;
    if (nextPart > currentPart) return true;
    if (nextPart < currentPart) return false;
  }
  return false;
}
