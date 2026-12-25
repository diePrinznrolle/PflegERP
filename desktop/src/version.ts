export function parseVersion(version: string): number[] {
  const parts = version.replace(/^v/i, '').split('.').map((part) => Number.parseInt(part, 10) || 0);
  while (parts.length < 3) parts.push(0);
  return parts;
}

export function isNewerVersion(remote: string, local: string): boolean {
  const r = parseVersion(remote);
  const l = parseVersion(local);
  for (let i = 0; i < 3; i += 1) {
    if (r[i] !== l[i]) return r[i] > l[i];
  }
  return false;
}

export function displayVersion(version: string): string {
  const parts = version.replace(/^v/i, '').split('.');
  while (parts.length > 2 && parts[parts.length - 1] === '0') parts.pop();
  return parts.join('.');
}
