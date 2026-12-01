/** Internal Prisma 5.17 runtime fields are version-sensitive. Fail closed if
 * absent or unfamiliar: this diagnostic must never infer native use from a
 * successful database query alone. Run only after a query initialized engine. */
export function assessNativeClient(prisma, expectedCommit) {
  const configType = prisma?._engineConfig?.generator?.config?.engineType;
  const engine = prisma?._engine;
  const commit = engine?.versionInfo?.commit;
  const ok = configType === "library" && engine?.name === "LibraryEngine" &&
    engine?.libraryStarted === true && typeof engine?.library?.QueryEngine === "function" &&
    commit === expectedCommit;
  return { ok, configType: configType ?? null, engineName: engine?.name ?? null,
    libraryStarted: engine?.libraryStarted === true, commit: commit ?? null };
}
