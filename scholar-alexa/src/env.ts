/** Reads the first set environment variable among `names`, or exits with a clear message. */
export function requiredEnv(...names: string[]): string {
  for (const n of names) {
    const v = process.env[n]?.trim();
    if (v) return v;
  }
  console.error(`Missing environment variable: set ${names.join(' or ')} (see .env.example).`);
  process.exit(1);
}
