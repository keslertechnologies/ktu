#!/usr/bin/env node
// bin/ktu.js

const { Command } = require("commander");
const packageJson = require("../package.json");

const { registerPrettier } = require("../commands/prettier");
const { registerBiome } = require("../commands/biome");
const { registerGitCheckout } = require("../commands/git-checkout");
const { registerGitOverlay } = require("../commands/git-overlay");
const { registerGitRebase } = require("../commands/git-rebase");
const { registerGitUndo } = require("../commands/git-undo");
const { registerGitNuke } = require("../commands/git-nuke");
const { registerGitPurge } = require("../commands/git-purge");
const { registerGitFixup } = require("../commands/git-fixup");
const { registerGitAnalysis } = require("../commands/git-analysis");
const { registerSortPackageJson } = require("../commands/sort-package-json");
const {
	registerFilenamePathComment,
} = require("../commands/filename-path-comment");
const { registerNpm } = require("../commands/npm");
const { registerMake } = require("../commands/make");
const { registerUpdate } = require("../commands/update");
const { registerWranglerPages } = require("../commands/wrangler");
const { registerGitlab } = require("../commands/gitlab");

const program = new Command();

program
	.name("ktu")
	.description(packageJson.description)
	.version(packageJson.version);

registerPrettier(program);
registerBiome(program);
registerGitCheckout(program);
registerGitOverlay(program);
registerGitRebase(program);
registerGitUndo(program);
registerGitNuke(program);
registerGitPurge(program);
registerGitFixup(program);
registerGitAnalysis(program);
registerSortPackageJson(program);
registerFilenamePathComment(program);
registerNpm(program);
registerMake(program);
registerUpdate(program);
registerWranglerPages(program);
registerGitlab(program);

program.parse(process.argv);

if (!process.argv.slice(2).length) {
	program.outputHelp({ error: true });
	process.exit(1);
}
