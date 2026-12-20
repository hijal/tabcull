const FOLDER_PATTERN = /^chrome-v(\d+)\.(\d+)\.(\d+)$/;
const SEMVER_PATTERN = /^(\d+)\.(\d+)\.(\d+)$/;

export function parseSemver(version) {
  if (typeof version !== 'string') return null;
  const match = version.trim().match(SEMVER_PATTERN);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3])
  };
}

export function formatSemver({ major, minor, patch }) {
  return `${major}.${minor}.${patch}`;
}

export function compareSemver(a, b) {
  if (a.major !== b.major) return a.major > b.major ? 1 : -1;
  if (a.minor !== b.minor) return a.minor > b.minor ? 1 : -1;
  if (a.patch !== b.patch) return a.patch > b.patch ? 1 : -1;
  return 0;
}

/**
 * Resolve the next chrome-vX.Y.Z build version & output folder name.
 *
 * - If no chrome-v* build folder exists yet, uses manifestVersion (e.g. chrome-v1.1.0).
 * - If manifestVersion was manually bumped higher than all existing folders, uses it.
 * - Otherwise auto-increments the highest existing patch version (e.g. 1.1.0 -> 1.1.1).
 */
export function getNextBuildVersion({ manifestVersion, existingDirs = [] }) {
  const manifest = parseSemver(manifestVersion) || { major: 1, minor: 0, patch: 0 };

  const existingVersions = existingDirs
    .map((name) => {
      const match = String(name).match(FOLDER_PATTERN);
      if (!match) return null;
      return {
        major: Number(match[1]),
        minor: Number(match[2]),
        patch: Number(match[3])
      };
    })
    .filter(Boolean);

  if (existingVersions.length === 0) {
    const version = formatSemver(manifest);
    return { version, folder: `chrome-v${version}`, bumped: false };
  }

  let highest = existingVersions[0];
  for (const candidate of existingVersions.slice(1)) {
    if (compareSemver(candidate, highest) > 0) {
      highest = candidate;
    }
  }

  if (compareSemver(manifest, highest) > 0) {
    const version = formatSemver(manifest);
    return { version, folder: `chrome-v${version}`, bumped: false };
  }

  const next = {
    major: highest.major,
    minor: highest.minor,
    patch: highest.patch + 1
  };
  const version = formatSemver(next);
  return { version, folder: `chrome-v${version}`, bumped: true };
}
