// test/git-purge.test.js

const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { afterEach, describe, it } = require("node:test");
const { getRepoRoot } = require("../commands/git-purge");

const BIN_PATH = path.resolve(__dirname, "../bin/ktu.js");

const tempDirs = [];

function makeTempDir(prefix = "ktu-purge-") {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
	tempDirs.push(dir);
	return dir;
}

function git(args, cwd) {
	return execFileSync("git", args, {
		cwd,
		encoding: "utf8",
		env: {
			...process.env,
			GIT_AUTHOR_NAME: "Test User",
			GIT_AUTHOR_EMAIL: "test@example.com",
			GIT_COMMITTER_NAME: "Test User",
			GIT_COMMITTER_EMAIL: "test@example.com",
		},
	});
}

function createTestRepo() {
	const dir = makeTempDir("ktu-purge-repo-");
	git(["init", "-b", "feature/test"], dir);

	fs.writeFileSync(path.join(dir, ".gitignore"), "*.log\nignored-dir/\n");
	fs.writeFileSync(path.join(dir, "tracked.txt"), "original tracked\n");
	fs.mkdirSync(path.join(dir, "sub"), { recursive: true });
	fs.writeFileSync(path.join(dir, "sub", "nested.txt"), "original nested\n");

	git(["add", "."], dir);
	git(["commit", "-m", "initial commit"], dir);

	return dir;
}

function dirtyRepo(dir) {
	// Untracked file & directory
	fs.writeFileSync(path.join(dir, "untracked.txt"), "untracked\n");
	fs.mkdirSync(path.join(dir, "untracked-dir"), { recursive: true });
	fs.writeFileSync(
		path.join(dir, "untracked-dir", "temp.txt"),
		"untracked nested\n",
	);

	// Ignored file & directory
	fs.writeFileSync(path.join(dir, "debug.log"), "ignored log\n");
	fs.mkdirSync(path.join(dir, "ignored-dir"), { recursive: true });
	fs.writeFileSync(
		path.join(dir, "ignored-dir", "cache.txt"),
		"ignored cache\n",
	);

	// Nested untracked Git repository (requires -ffdx to remove)
	const nestedRepo = path.join(dir, "nested-repo");
	fs.mkdirSync(nestedRepo, { recursive: true });
	git(["init", "-b", "main"], nestedRepo);
	fs.writeFileSync(path.join(nestedRepo, "inner.txt"), "inner\n");
	git(["add", "."], nestedRepo);
	git(["commit", "-m", "inner commit"], nestedRepo);

	// Modified tracked file (unstaged)
	fs.writeFileSync(path.join(dir, "tracked.txt"), "modified tracked\n");

	// Staged modification to another tracked file
	fs.writeFileSync(path.join(dir, "sub", "nested.txt"), "staged nested\n");
	git(["add", "sub/nested.txt"], dir);
}

function runKtu(args, { cwd } = {}) {
	return spawnSync(process.execPath, [BIN_PATH, ...args], {
		cwd,
		encoding: "utf8",
	});
}

function assertPurgedState(dir, expectedHead) {
	assert.equal(fs.existsSync(path.join(dir, "untracked.txt")), false);
	assert.equal(fs.existsSync(path.join(dir, "untracked-dir")), false);
	assert.equal(fs.existsSync(path.join(dir, "debug.log")), false);
	assert.equal(fs.existsSync(path.join(dir, "ignored-dir")), false);
	assert.equal(fs.existsSync(path.join(dir, "nested-repo")), false);
	assert.equal(
		fs.readFileSync(path.join(dir, "tracked.txt"), "utf8"),
		"original tracked\n",
	);
	assert.equal(
		fs.readFileSync(path.join(dir, "sub", "nested.txt"), "utf8"),
		"original nested\n",
	);
	assert.equal(git(["status", "--porcelain", "--ignored"], dir).trim(), "");
	assert.equal(git(["branch", "--show-current"], dir).trim(), "feature/test");
	assert.equal(git(["rev-parse", "HEAD"], dir).trim(), expectedHead);
}

afterEach(() => {
	while (tempDirs.length > 0) {
		const dir = tempDirs.pop();
		fs.rmSync(dir, { recursive: true, force: true });
	}
});

describe("ktu purge / gp", () => {
	it("registers purge command and gp alias in help output", () => {
		const mainHelp = runKtu(["--help"]);
		assert.equal(mainHelp.status, 0);
		assert.match(mainHelp.stdout, /purge\|gp/);

		for (const cmd of ["purge", "gp"]) {
			const cmdHelp = runKtu([cmd, "--help"]);
			assert.equal(cmdHelp.status, 0);
			assert.match(cmdHelp.stdout, /git clean -ffdx/);
			assert.match(cmdHelp.stdout, /git reset --hard/);
		}
	});

	it("fails cleanly outside a Git repository", () => {
		const nonRepo = makeTempDir("ktu-purge-nonrepo-");
		fs.writeFileSync(path.join(nonRepo, "keep.txt"), "keep\n");

		for (const cmd of ["purge", "gp"]) {
			const res = runKtu([cmd], { cwd: nonRepo });
			assert.equal(res.status, 1);
			assert.match(res.stderr, /Not inside a Git repository/i);
			assert.doesNotMatch(res.stderr, /fatal:/i);
			assert.equal(fs.existsSync(path.join(nonRepo, "keep.txt")), true);
		}
	});

	it("fails cleanly when run inside the .git directory", () => {
		const repo = createTestRepo();
		const gitDir = path.join(repo, ".git");
		assert.equal(getRepoRoot(gitDir), null);

		const res = runKtu(["purge"], { cwd: gitDir });
		assert.equal(res.status, 1);
		assert.match(res.stderr, /Not inside a Git repository/i);
	});

	it("runs git clean -ffdx and git reset --hard for purge and gp", () => {
		for (const cmd of ["purge", "gp"]) {
			const repo = createTestRepo();
			const head = git(["rev-parse", "HEAD"], repo).trim();
			dirtyRepo(repo);

			const res = runKtu([cmd], { cwd: repo });
			assert.equal(res.status, 0);
			assertPurgedState(repo, head);
		}
	});

	it("purges the entire repo when run from a subdirectory", () => {
		const repo = createTestRepo();
		const head = git(["rev-parse", "HEAD"], repo).trim();
		dirtyRepo(repo);

		const res = runKtu(["gp"], { cwd: path.join(repo, "sub") });
		assert.equal(res.status, 0);
		assertPurgedState(repo, head);
	});

	it("resets tracked modifications even when no untracked files exist", () => {
		const repo = createTestRepo();
		const head = git(["rev-parse", "HEAD"], repo).trim();
		fs.writeFileSync(path.join(repo, "tracked.txt"), "changed\n");

		const res = runKtu(["purge"], { cwd: repo });
		assert.equal(res.status, 0);
		assertPurgedState(repo, head);
	});
});
