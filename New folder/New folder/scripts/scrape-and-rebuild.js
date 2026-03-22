#!/usr/bin/env node
/*
  scrape-and-rebuild.js

  A utility to "scrape" GitHub for the latest release/tag and rebuild the project for multiple versions (e.g., main branch + latest release).

  Usage:
    node scripts/scrape-and-rebuild.js [--dry-run] [--versions main,latest] [--repo <git-url>] [--workdir <path>] [--skip-install] [--skip-build]

  This script is intended to be run from the repo root where a .git directory exists.
*/

import { execSync, spawnSync } from 'child_process';
import { existsSync, mkdirSync, readdirSync, statSync } from 'fs';
import { join, resolve, basename } from 'path';
import https from 'https';

const argv = process.argv.slice(2);
const opts = {
  dryRun: false,
  versions: ['main', 'latest'],
  repo: undefined,
  workdir: '.build',
  skipInstall: false,
  skipBuild: false
};

function parseArgs() {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case '--dry-run':
        opts.dryRun = true;
        break;
      case '--versions':
        i++;
        opts.versions = (argv[i] || '').split(',').map(v => v.trim()).filter(Boolean);
        break;
      case '--repo':
        i++;
        opts.repo = argv[i];
        break;
      case '--workdir':
        i++;
        opts.workdir = argv[i];
        break;
      case '--skip-install':
        opts.skipInstall = true;
        break;
      case '--skip-build':
        opts.skipBuild = true;
        break;
      case '--help':
      case '-h':
        printHelp();
        process.exit(0);
      default:
        console.warn(`Unknown argument: ${arg}`);
        printHelp();
        process.exit(1);
    }
  }
}

function printHelp() {
  console.log(`
Usage: node scripts/scrape-and-rebuild.js [options]

Options:
  --dry-run             Print the planned actions without executing them
  --versions <list>     Comma-separated list of refs to build (default: main,latest)
  --repo <url>          GitHub repository URL (defaults to origin remote)
  --workdir <path>      Directory where worktrees/builds will be created (default: .build)
  --skip-install        Skip running npm install
  --skip-build          Skip running npm run build
  --help, -h            Show this help message
`);
}

function run(cmd, opts = {}) {
  const { cwd } = opts;
  console.log(`> ${cmd} ${cwd ? `(cwd: ${cwd})` : ''}`);
  if (opts.dryRun) return { status: 0 };
  const result = execSync(cmd, { stdio: 'inherit', cwd: cwd || process.cwd() });
  return result;
}

function git(cmd, options = {}) {
  const { cwd } = options;
  return run(`git ${cmd}`, { cwd, dryRun: opts.dryRun });
}

function parseGitUrl(url) {
  // Supports https://github.com/owner/repo.git or git@github.com:owner/repo.git
  const httpsMatch = url.match(/https:\/\/github\.com\/(?<owner>[^/]+)\/(?<repo>[^/]+)(?:\.git)?/i);
  if (httpsMatch && httpsMatch.groups) {
    return { owner: httpsMatch.groups.owner, repo: httpsMatch.groups.repo.replace(/\.git$/i, '') };
  }

  const sshMatch = url.match(/git@github\.com:(?<owner>[^/]+)\/(?<repo>[^/]+)(?:\.git)?/i);
  if (sshMatch && sshMatch.groups) {
    return { owner: sshMatch.groups.owner, repo: sshMatch.groups.repo.replace(/\.git$/i, '') };
  }

  throw new Error(`Unable to parse GitHub repo from URL: ${url}`);
}

function getRemoteOriginUrl() {
  try {
    const out = execSync('git config --get remote.origin.url', { encoding: 'utf8' }).trim();
    return out || undefined;
  } catch (err) {
    return undefined;
  }
}

function getLatestRelease(owner, repo) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: 'api.github.com',
      path: `/repos/${owner}/${repo}/releases/latest`,
      method: 'GET',
      headers: {
        'User-Agent': 'networkbuster-scrape-rebuild',
        Accept: 'application/vnd.github.v3+json'
      }
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => {
        if (res.statusCode === 200) {
          try {
            const json = JSON.parse(data);
            resolve(json.tag_name || json.name);
          } catch (err) {
            reject(err);
          }
        } else if (res.statusCode === 404) {
          resolve(null);
        } else {
          reject(new Error(`GitHub API returned status ${res.statusCode}`));
        }
      });
    });

    req.on('error', (err) => reject(err));
    req.end();
  });
}

function ensureDir(dir) {
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
}

function findPackageJsonDirs(root) {
  const results = [];
  function walk(dir) {
    const entries = readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      // skip node_modules and .git
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile() && entry.name === 'package.json') {
        results.push(dir);
      }
    }
  }
  walk(root);
  return results;
}

async function main() {
  parseArgs();

  const repoUrl = opts.repo || getRemoteOriginUrl();
  if (!repoUrl) {
    throw new Error('Unable to determine Git repository URL. Pass it using --repo.');
  }

  const { owner, repo } = parseGitUrl(repoUrl);
  console.log(`Repository: ${owner}/${repo}`);

  // Determine versions to process
  let versions = [...opts.versions];
  if (versions.includes('latest')) {
    const tag = await getLatestRelease(owner, repo);
    if (tag) {
      const index = versions.indexOf('latest');
      versions[index] = tag;
      console.log(`Detected latest release tag: ${tag}`);
    } else {
      console.log('No latest release found; skipping "latest" target.');
      versions = versions.filter(v => v !== 'latest');
    }
  }

  const workRoot = resolve(opts.workdir);
  ensureDir(workRoot);
  console.log(`Work directory: ${workRoot}`);

  for (const version of versions) {
    const sanitized = version.replace(/[^a-zA-Z0-9._-]/g, '_');
    const worktreePath = join(workRoot, sanitized);

    // Ensure git treats the worktree as safe (some filesystems omit ownership info)
    git(`config --global --add safe.directory "${worktreePath}"`);

    // Prepare worktree
    if (!existsSync(worktreePath)) {
      console.log(`Creating worktree for '${version}' at ${worktreePath}`);
      git(`worktree add --detach "${worktreePath}" ${version}`);
    } else {
      console.log(`Worktree already exists for '${version}' at ${worktreePath}`);
      // update
      git(`-C "${worktreePath}" fetch --all`);
      git(`-C "${worktreePath}" reset --hard ${version}`);
    }

    if (opts.dryRun) {
      console.log('Dry run enabled; skipping npm install/build steps for worktree.');
      continue;
    }

    // Find package.json directories and run build steps
    const pkgDirs = findPackageJsonDirs(worktreePath);
    if (pkgDirs.length === 0) {
      console.warn(`No package.json found in worktree '${version}'. Skipping npm steps.`);
      continue;
    }

    for (const pkgDir of pkgDirs) {
      console.log(`\n=== Processing package.json in ${pkgDir} ===`);

      if (!opts.skipInstall) {
        console.log('Installing dependencies...');
        if (!opts.dryRun) {
          execSync('npm install', { cwd: pkgDir, stdio: 'inherit' });
        }
      }

      if (!opts.skipBuild) {
        // only run build if package.json has a build script
        let hasBuild = false;
        try {
          const pkgPath = join(pkgDir, 'package.json');
          const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
          if (pkg.scripts && pkg.scripts.build) {
            hasBuild = true;
          }
        } catch (err) {
          // ignore
        }

        if (hasBuild) {
          console.log('Running npm run build...');
          if (!opts.dryRun) {
            execSync('npm run build', { cwd: pkgDir, stdio: 'inherit' });
          }
        } else {
          console.log('No build script defined; skipping npm run build.');
        }
      }
    }

    console.log(`\n✅ Completed processing version: ${version}`);
  }

  console.log('\nAll versions processed successfully.');
}

main().catch((err) => {
  console.error('ERROR:', err);
  process.exit(1);
});
