// commands/git-purge.js

const { execFileSync } = require("node:child_process");
const { log, run } = require("../lib/helpers");

/**
 * Resolve the top-level directory of the current Git work tree.
 * Returns null if cwd is not inside a Git work tree.
 */
function getRepoRoot(cwd = process.cwd()) {
	try {
		const inside = execFileSync("git", ["rev-parse", "--is-inside-work-tree"], {
			cwd,
			encoding: "utf8",
			stdio: ["ignore", "pipe", "pipe"],
		}).trim();

		if (inside !== "true") {
			return null;
		}

		return execFileSync("git", ["rev-parse", "--show-toplevel"], {
			cwd,
			encoding: "utf8",
			stdio: ["ignore", "pipe", "pipe"],
		}).trim();
	} catch {
		return null;
	}
}

function registerGitPurge(program) {
	program
		.command("purge")
		.alias("gp")
		.description(
			"⚠️  Purge ALL untracked/ignored files and reset tracked files (git clean -ffdx + git reset --hard)",
		)
		.action(() => {
			const repoRoot = getRepoRoot(process.cwd());
			if (!repoRoot) {
				log.error("Not inside a Git repository.");
				process.exit(1);
			}

			log.info("⚠️  Purging repository...");
			log.dim("  This is destructive and cannot be undone!");
			log.dim(`  cwd: ${repoRoot}`);
			console.log();

			try {
				run("git clean -ffdx", repoRoot);
				run("git reset --hard", repoRoot);
				console.log();
				log.success("Repository purged and reset to tracked files.");
			} catch (err) {
				console.log();
				log.error("purge failed.");
				process.exit(err.status || 1);
			}
		});
}

module.exports = { registerGitPurge, getRepoRoot };
