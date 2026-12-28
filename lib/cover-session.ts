import { isActiveSession } from "./auth";
import { getDb } from "./db-adapter";

/** Skip the lock cover only if the signed token is still active in D1.
 * The normal 30-day expiry is unchanged; no cookie is reissued or extended.
 * Anonymous and malformed sessions never query the database.
 */
export async function canResumeDiary(token: string | null | undefined): Promise<boolean> {
  if (!token || !/^v2\.[0-9a-f]{64}\.\d{1,12}\.[0-9a-f]{64}$/.test(token)) return false;
  try {
    const db = await getDb();
    return db !== null && await isActiveSession(db, token);
  } catch {
    return false;
  }
}
