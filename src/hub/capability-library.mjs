import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_HUB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

const LIBRARY_SOURCES = [
  { category: "agent-docs", relDir: "docs/agent-docs", extensions: [".md"] },
  { category: "design-skills", relDir: ".github/skills/design", extensions: [".md"] },
  { category: "design-systems", relDir: ".github/skills/design-systems", extensions: [".md"], onlyFiles: ["fluent-design-system.md"] },
  { category: "playbooks", relDir: "playbooks", extensions: [".md"] },
  { category: "routing", relFile: "config/model-routing.json" },
];

function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

/**
 * Scans the Hub's canonical capability library (agent-docs, Fluent 2 design skills,
 * playbooks, and model-routing config) and builds a deterministic versioned manifest.
 */
export function buildLibraryManifest(hubRoot = DEFAULT_HUB_ROOT) {
  const assets = [];
  for (const src of LIBRARY_SOURCES) {
    if (src.relFile) {
      const fullPath = join(hubRoot, src.relFile);
      if (!existsSync(fullPath) || !statSync(fullPath).isFile()) continue;
      const content = readFileSync(fullPath);
      assets.push({
        id: src.relFile.replaceAll("\\", "/"),
        category: src.category,
        relativePath: src.relFile.replaceAll("\\", "/"),
        sourcePath: fullPath,
        sha256: sha256(content),
        bytes: content.byteLength,
      });
      continue;
    }

    const dirPath = join(hubRoot, src.relDir);
    if (!existsSync(dirPath) || !statSync(dirPath).isDirectory()) continue;

    // Shallow scan only (avoids accidental nested duplicate subdirectories).
    const entries = readdirSync(dirPath, { withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => e.name)
      .sort();

    for (const name of entries) {
      if (src.onlyFiles && !src.onlyFiles.includes(name)) continue;
      if (src.extensions && !src.extensions.some((ext) => name.toLowerCase().endsWith(ext))) continue;
      const fullPath = join(dirPath, name);
      const relPath = relative(hubRoot, fullPath).replaceAll("\\", "/");
      const content = readFileSync(fullPath);
      assets.push({
        id: relPath,
        category: src.category,
        relativePath: relPath,
        sourcePath: fullPath,
        sha256: sha256(content),
        bytes: content.byteLength,
      });
    }
  }

  assets.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
  const versionHash = createHash("sha256");
  for (const asset of assets) {
    versionHash.update(`${asset.relativePath}:${asset.sha256}\n`);
  }
  const version = versionHash.digest("hex").slice(0, 12);

  const byCategory = {};
  for (const a of assets) {
    byCategory[a.category] = (byCategory[a.category] || 0) + 1;
  }

  return {
    version,
    assetCount: assets.length,
    byCategory,
    assets: assets.map(({ sourcePath: _omit, ...pub }) => pub),
    _internalAssets: assets,
  };
}

/**
 * Inspects a project's `.command-hub/library-manifest.json` against the Hub's canonical version.
 */
export function inspectProjectLibraryStatus(project, manifest) {
  const localPath = project?.localPath;
  if (!localPath || !existsSync(localPath)) {
    return {
      projectId: project.id,
      projectName: project.name,
      status: "missing_checkout",
      installedVersion: null,
      canonicalVersion: manifest.version,
      driftedFiles: [],
      syncedAt: null,
    };
  }
  const manifestPath = join(localPath, ".command-hub", "library-manifest.json");
  if (!existsSync(manifestPath)) {
    return {
      projectId: project.id,
      projectName: project.name,
      status: "never_synced",
      installedVersion: null,
      canonicalVersion: manifest.version,
      driftedFiles: manifest.assets.map((a) => a.relativePath),
      syncedAt: null,
    };
  }
  try {
    const installed = JSON.parse(readFileSync(manifestPath, "utf8"));
    const driftedFiles = [];
    for (const asset of manifest.assets) {
      const targetPath = join(localPath, ".command-hub", "library", asset.relativePath);
      if (!existsSync(targetPath)) {
        driftedFiles.push(asset.relativePath);
        continue;
      }
      const actualHash = sha256(readFileSync(targetPath));
      if (actualHash !== asset.sha256) {
        driftedFiles.push(asset.relativePath);
      }
    }
    const upToDate = installed.version === manifest.version && driftedFiles.length === 0;
    return {
      projectId: project.id,
      projectName: project.name,
      status: upToDate ? "up_to_date" : "drift",
      installedVersion: installed.version || null,
      canonicalVersion: manifest.version,
      driftedFiles,
      syncedAt: installed.syncedAt || null,
    };
  } catch {
    return {
      projectId: project.id,
      projectName: project.name,
      status: "drift",
      installedVersion: null,
      canonicalVersion: manifest.version,
      driftedFiles: manifest.assets.map((a) => a.relativePath),
      syncedAt: null,
    };
  }
}

/**
 * Syncs the Hub's canonical capability library into `<project.localPath>/.command-hub/library/`
 * and writes `.command-hub/library-manifest.json`.
 */
export function syncLibraryToProject(project, { hubRoot = DEFAULT_HUB_ROOT, dryRun = false } = {}) {
  const manifest = buildLibraryManifest(hubRoot);
  const localPath = project?.localPath;
  if (!localPath || !existsSync(localPath)) {
    const err = new Error(`Project "${project?.name || project?.id}" checkout path does not exist: ${localPath}`);
    err.statusCode = 400;
    throw err;
  }

  const libraryRoot = join(localPath, ".command-hub", "library");
  const updatedFiles = [];
  const skippedFiles = [];

  for (const asset of manifest._internalAssets) {
    const targetPath = join(libraryRoot, asset.relativePath);
    const content = readFileSync(asset.sourcePath);
    let needsWrite = true;
    if (existsSync(targetPath)) {
      const existingHash = sha256(readFileSync(targetPath));
      if (existingHash === asset.sha256) {
        needsWrite = false;
      }
    }
    if (needsWrite) {
      if (!dryRun) {
        mkdirSync(dirname(targetPath), { recursive: true });
        writeFileSync(targetPath, content);
      }
      updatedFiles.push(asset.relativePath);
    } else {
      skippedFiles.push(asset.relativePath);
    }
  }

  const syncedAt = new Date().toISOString();
  if (!dryRun) {
    const manifestPath = join(localPath, ".command-hub", "library-manifest.json");
    mkdirSync(dirname(manifestPath), { recursive: true });
    writeFileSync(
      manifestPath,
      JSON.stringify(
        {
          version: manifest.version,
          syncedAt,
          assetCount: manifest.assetCount,
          assets: manifest.assets,
        },
        null,
        2,
      ) + "\n",
      "utf8",
    );
  }

  return {
    projectId: project.id,
    projectName: project.name,
    version: manifest.version,
    syncedAt,
    dryRun,
    updatedFiles,
    skippedFiles,
    totalFiles: manifest.assetCount,
  };
}
