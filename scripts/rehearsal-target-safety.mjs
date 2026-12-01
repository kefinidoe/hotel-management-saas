/** Reject libpq parameters that can change the server/database or inject server
 * options after a caller has validated the visible URL. This is necessary but
 * not sufficient: a loopback proxy may still forward to a non-disposable host. */
/** @param {URL} url @param {Record<string, string | undefined>} env */
export function assertNoLibpqTargetOverrides(url, env = process.env) {
  const forbidden = new Set(["host", "hostaddr", "port", "dbname", "service", "options"]);
  if (url.hash || [...url.searchParams.keys()].some(key => forbidden.has(key.toLowerCase()))) {
    throw new Error("Rehearsal target refuses libpq target or options overrides in the URL.");
  }
  // A service can supply a hostaddr even when the URL supplies a hostname.
  // PGHOSTADDR can similarly override DNS resolution for an otherwise local URL.
  for (const name of ["PGHOSTADDR", "PGSERVICE", "PGSERVICEFILE", "PGOPTIONS"]) {
    if (env[name]) throw new Error(`Rehearsal target refuses ambient ${name}; unset it before running.`);
  }
}
