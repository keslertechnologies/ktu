// commands/gitlab.js

const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { log } = require("../lib/helpers");

const GLAB_MAX_BUFFER = 50 * 1024 * 1024;

/** Parse and validate a positive GitLab IID (accepts "123", "!123", or "#123"). */
function parseItemId(raw, prefix = "") {
	let cleaned = String(raw ?? "").trim();
	if (prefix && cleaned.startsWith(prefix)) {
		cleaned = cleaned.slice(prefix.length);
	}
	return /^[1-9]\d*$/.test(cleaned) ? cleaned : null;
}

/**
 * Resolve an optional --repo target into a GitLab API project path segment and
 * optional hostname. When omitted, `:id` lets glab infer the current repo.
 */
function parseRepoTarget(repo) {
	if (!repo) {
		return { projectSegment: ":id", hostname: null };
	}

	const trimmed = repo.trim();

	if (/^https?:\/\//i.test(trimmed)) {
		const url = new URL(trimmed);
		const cleanPath = url.pathname
			.replace(/^\/+|\/+$/g, "")
			.replace(/\.git$/i, "");
		return {
			projectSegment: encodeURIComponent(cleanPath),
			hostname: url.host,
		};
	}

	const sshMatch = trimmed.match(/^[^@]+@([^:]+):(.+)$/);
	if (sshMatch) {
		const cleanPath = sshMatch[2]
			.replace(/^\/+|\/+$/g, "")
			.replace(/\.git$/i, "");
		return {
			projectSegment: encodeURIComponent(cleanPath),
			hostname: sshMatch[1],
		};
	}

	const cleanPath = trimmed.replace(/^\/+|\/+$/g, "").replace(/\.git$/i, "");
	const segments = cleanPath.split("/");

	// Treat leading host-like segment (e.g. gitlab.example.com/group/repo) as hostname.
	if (segments.length >= 3 && segments[0].includes(".")) {
		return {
			projectSegment: encodeURIComponent(segments.slice(1).join("/")),
			hostname: segments[0],
		};
	}

	return {
		projectSegment: encodeURIComponent(cleanPath),
		hostname: null,
	};
}

/**
 * Parse one or more top-level JSON arrays/objects concatenated together
 * (e.g. single JSON array, concatenated arrays `[...][...]` from older `glab api --paginate`,
 * pretty-printed arrays, or NDJSON).
 */
function parseApiList(raw) {
	const trimmed = String(raw ?? "").trim();
	if (!trimmed) {
		return [];
	}

	try {
		const parsed = JSON.parse(trimmed);
		return Array.isArray(parsed) ? parsed : [parsed];
	} catch {
		// Fall through to streaming parse for concatenated JSON values.
	}

	const items = [];
	const len = trimmed.length;
	let i = 0;

	while (i < len) {
		while (i < len && /\s/.test(trimmed[i])) {
			i += 1;
		}
		if (i >= len) {
			break;
		}

		const startChar = trimmed[i];
		if (startChar !== "[" && startChar !== "{") {
			throw new SyntaxError(`Unexpected token '${startChar}' at position ${i}`);
		}

		const start = i;
		let depth = 0;
		let inString = false;
		let escaped = false;

		for (; i < len; i += 1) {
			const ch = trimmed[i];
			if (inString) {
				if (escaped) {
					escaped = false;
				} else if (ch === "\\") {
					escaped = true;
				} else if (ch === '"') {
					inString = false;
				}
				continue;
			}

			if (ch === '"') {
				inString = true;
			} else if (ch === "[" || ch === "{") {
				depth += 1;
			} else if (ch === "]" || ch === "}") {
				depth -= 1;
				if (depth === 0) {
					i += 1;
					break;
				}
			}
		}

		if (depth !== 0 || inString) {
			throw new SyntaxError("Unexpected end of JSON input");
		}

		const parsed = JSON.parse(trimmed.slice(start, i));
		if (Array.isArray(parsed)) {
			items.push(...parsed);
		} else {
			items.push(parsed);
		}
	}

	return items;
}

function runGlabApi(endpoint, { hostname = null, paginate = false } = {}) {
	const args = ["api", endpoint];
	if (hostname) {
		args.push("--hostname", hostname);
	}
	if (paginate) {
		args.push("--paginate");
	}

	try {
		return execFileSync("glab", args, {
			encoding: "utf8",
			cwd: process.cwd(),
			maxBuffer: GLAB_MAX_BUFFER,
			stdio: ["ignore", "pipe", "pipe"],
			env: { GLAB_CHECK_UPDATE: "false", ...process.env },
		});
	} catch (err) {
		if (err.code === "ENOENT") {
			throw new Error(
				"glab CLI not found. Install it and authenticate with 'glab auth login'.",
			);
		}
		const detail = (err.stderr || err.message || "").toString().trim();
		throw new Error(detail || `glab api ${endpoint} failed.`);
	}
}

function formatAuthor(author) {
	if (!author) {
		return { name: "Unknown", username: "unknown" };
	}
	return {
		name: author.name || author.username || "Unknown",
		username: author.username || "unknown",
	};
}

function extractLocation(notes) {
	const pos = notes.find((note) => note.position)?.position;
	if (!pos) {
		return null;
	}

	const file = pos.new_path || pos.old_path || null;
	if (!file) {
		return null;
	}

	const startLine =
		pos.line_range?.start?.new_line ?? pos.line_range?.start?.old_line ?? null;
	const endLine =
		pos.line_range?.end?.new_line ?? pos.line_range?.end?.old_line ?? null;
	const line = pos.new_line ?? pos.old_line ?? null;

	return {
		file,
		oldPath: pos.old_path ?? null,
		newPath: pos.new_path ?? null,
		line,
		oldLine: pos.old_line ?? null,
		newLine: pos.new_line ?? null,
		lineRange:
			startLine != null && endLine != null && startLine !== endLine
				? { start: startLine, end: endLine }
				: null,
	};
}

function normalizeDiscussions(
	rawDiscussions,
	{ includeResolved = false, includeSystem = false } = {},
) {
	const discussions = [];

	for (const raw of rawDiscussions) {
		const rawNotes = (raw.notes || []).filter(
			(note) => includeSystem || !note.system,
		);
		if (rawNotes.length === 0) {
			continue;
		}

		const resolvableNotes = rawNotes.filter((note) => note.resolvable);
		const resolvable = resolvableNotes.length > 0;
		const resolved =
			resolvable && resolvableNotes.every((note) => Boolean(note.resolved));

		if (!includeResolved && resolved) {
			continue;
		}

		const resolvedMeta = resolved
			? resolvableNotes.find((note) => note.resolved_by || note.resolved_at)
			: null;

		discussions.push({
			id: raw.id,
			individualNote: Boolean(raw.individual_note),
			resolvable,
			resolved,
			resolvedBy: resolvedMeta?.resolved_by
				? formatAuthor(resolvedMeta.resolved_by)
				: null,
			resolvedAt: resolvedMeta?.resolved_at ?? null,
			location: extractLocation(rawNotes),
			notes: rawNotes.map((note) => ({
				id: note.id,
				author: formatAuthor(note.author),
				createdAt: note.created_at ?? null,
				updatedAt: note.updated_at ?? null,
				system: Boolean(note.system),
				resolvable: Boolean(note.resolvable),
				resolved: Boolean(note.resolved),
				body: (note.body ?? "").trimEnd(),
			})),
		});
	}

	const summary = {
		discussions: discussions.length,
		comments: discussions.reduce((sum, d) => sum + d.notes.length, 0),
		unresolved: discussions.filter((d) => d.resolvable && !d.resolved).length,
		resolved: discussions.filter((d) => d.resolvable && d.resolved).length,
		general: discussions.filter((d) => !d.resolvable).length,
	};

	return { discussions, summary };
}

function buildPayload(kind, item, rawDiscussions, options) {
	const { discussions, summary } = normalizeDiscussions(
		rawDiscussions,
		options,
	);

	const base = {
		exportedAt: new Date().toISOString(),
		filters: {
			includeResolved: Boolean(options.includeResolved),
			includeSystem: Boolean(options.includeSystem),
		},
	};

	const assignees = Array.isArray(item.assignees)
		? item.assignees.map(formatAuthor)
		: [];
	const labels = Array.isArray(item.labels) ? item.labels : [];

	if (kind === "issue") {
		return {
			...base,
			issue: {
				iid: item.iid,
				title: item.title || "",
				state: item.state || "",
				confidential: Boolean(item.confidential),
				webUrl: item.web_url || "",
				author: formatAuthor(item.author),
				assignees,
				labels,
				milestone: item.milestone?.title ?? null,
				dueDate: item.due_date ?? null,
				createdAt: item.created_at ?? null,
				updatedAt: item.updated_at ?? null,
				description: (item.description ?? "").trimEnd(),
			},
			summary,
			discussions,
		};
	}

	return {
		...base,
		mergeRequest: {
			iid: item.iid,
			title: item.title || "",
			state: item.state || "",
			draft: Boolean(item.draft ?? item.work_in_progress),
			webUrl: item.web_url || "",
			author: formatAuthor(item.author),
			assignees,
			labels,
			sourceBranch: item.source_branch || "",
			targetBranch: item.target_branch || "",
			createdAt: item.created_at ?? null,
			updatedAt: item.updated_at ?? null,
			description: (item.description ?? "").trimEnd(),
		},
		summary,
		discussions,
	};
}

function formatLocationLabel(location) {
	if (!location) {
		return "General";
	}
	if (location.lineRange) {
		return `\`${location.file}:${location.lineRange.start}-${location.lineRange.end}\``;
	}
	if (location.newLine != null) {
		return `\`${location.file}:${location.newLine}\``;
	}
	if (location.oldLine != null) {
		return `\`${location.file}:${location.oldLine} (old)\``;
	}
	return `\`${location.file}\``;
}

function formatStatusTag(discussion) {
	if (discussion.resolvable) {
		if (!discussion.resolved) {
			return "[Unresolved]";
		}
		if (discussion.resolvedBy?.username) {
			return `[Resolved by @${discussion.resolvedBy.username}]`;
		}
		return "[Resolved]";
	}
	if (discussion.notes.every((note) => note.system)) {
		return "[System]";
	}
	return "[Comment]";
}

function formatTimestamp(iso) {
	if (!iso) {
		return "unknown time";
	}
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) {
		return iso;
	}
	return `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

function formatMarkdown(payload) {
	const isIssue = Boolean(payload.issue);
	const item = isIssue ? payload.issue : payload.mergeRequest;
	const { summary, discussions, filters, exportedAt } = payload;
	const lines = [];

	lines.push(
		isIssue
			? `# Issue #${item.iid}: ${item.title}`
			: `# MR !${item.iid}: ${item.title}`,
	);
	lines.push("");

	if (item.webUrl) {
		lines.push(`- **URL:** ${item.webUrl}`);
	}

	const stateSuffix = isIssue
		? item.confidential
			? " (confidential)"
			: ""
		: item.draft
			? " (draft)"
			: "";
	if (item.state) {
		lines.push(`- **State:** ${item.state}${stateSuffix}`);
	}

	lines.push(`- **Author:** ${item.author.name} (@${item.author.username})`);

	if (item.assignees?.length > 0) {
		lines.push(
			`- **Assignees:** ${item.assignees.map((a) => `@${a.username}`).join(", ")}`,
		);
	}

	if (!isIssue && (item.sourceBranch || item.targetBranch)) {
		lines.push(
			`- **Branches:** \`${item.sourceBranch}\` → \`${item.targetBranch}\``,
		);
	}

	if (isIssue && item.milestone) {
		lines.push(`- **Milestone:** ${item.milestone}`);
	}

	if (isIssue && item.dueDate) {
		lines.push(`- **Due:** ${item.dueDate}`);
	}

	if (item.labels?.length > 0) {
		lines.push(
			`- **Labels:** ${item.labels.map((label) => `\`${label}\``).join(", ")}`,
		);
	}

	lines.push(`- **Exported:** ${formatTimestamp(exportedAt)}`);

	const scopeParts = [
		filters.includeResolved
			? "including resolved threads"
			: "excluding resolved threads",
	];
	if (filters.includeSystem) scopeParts.push("including system logs");
	lines.push(`- **Scope:** ${scopeParts.join(", ")}`);

	const summaryParts = [];
	if (summary.unresolved > 0)
		summaryParts.push(`${summary.unresolved} unresolved`);
	if (summary.resolved > 0) summaryParts.push(`${summary.resolved} resolved`);
	if (summary.general > 0) summaryParts.push(`${summary.general} general`);
	const breakdown =
		summaryParts.length > 0 ? ` — ${summaryParts.join(", ")}` : "";
	lines.push(
		`- **Summary:** ${summary.discussions} ${summary.discussions === 1 ? "discussion" : "discussions"} (${summary.comments} ${summary.comments === 1 ? "comment" : "comments"})${breakdown}`,
	);

	lines.push("");
	lines.push("## Description");
	lines.push("");
	lines.push(item.description || "_(no description)_");

	if (discussions.length === 0) {
		lines.push("");
		lines.push("---");
		lines.push("");
		lines.push("_No matching comments found._");
		return `${lines.join("\n")}\n`;
	}

	discussions.forEach((discussion, index) => {
		lines.push("");
		lines.push("---");
		lines.push("");
		lines.push(
			`## Discussion ${index + 1} — ${formatLocationLabel(discussion.location)} ${formatStatusTag(discussion)}`,
		);

		for (const note of discussion.notes) {
			const systemTag = note.system ? " [System]" : "";
			const authorLabel =
				note.author.name && note.author.name !== note.author.username
					? `@${note.author.username} (${note.author.name})`
					: `@${note.author.username}`;

			lines.push("");
			lines.push(
				`### ${authorLabel} — ${formatTimestamp(note.createdAt)}${systemTag}`,
			);
			lines.push("");
			lines.push(note.body || "_(empty comment)_");
		}
	});

	return `${lines.join("\n")}\n`;
}

function formatJson(payload) {
	return `${JSON.stringify(payload, null, 2)}\n`;
}

const ITEM_CONFIGS = {
	mr: {
		command: "glm <mr-id>",
		label: "MR",
		noun: "merge request",
		prefix: "!",
		apiResource: "merge_requests",
		filePrefix: "mr",
	},
	issue: {
		command: "gli <issue-id>",
		label: "Issue",
		noun: "issue",
		prefix: "#",
		apiResource: "issues",
		filePrefix: "issue",
	},
};

function registerGitlabItemCommand(program, kind) {
	const config = ITEM_CONFIGS[kind];

	program
		.command(config.command)
		.description(
			`Pull and save title, description, and comments for a GitLab ${config.noun} using glab (excludes resolved threads by default)`,
		)
		.option("-a, --all", "include resolved threads as well")
		.option("--json", "save output as JSON instead of Markdown")
		.option("-s, --system", "include GitLab system activity notes")
		.option(
			"-R, --repo <repo>",
			"target another repository (OWNER/REPO, GROUP/NAMESPACE/REPO, or URL)",
		)
		.option("-o, --output <file>", "custom output file path")
		.action((rawId, options) => {
			const itemId = parseItemId(rawId, config.prefix);
			if (!itemId) {
				log.error(
					`Invalid ${config.noun} ID "${rawId}". Expected a positive integer (e.g. 123).`,
				);
				process.exit(1);
			}

			let target;
			try {
				target = parseRepoTarget(options.repo);
			} catch (err) {
				log.error(`Invalid --repo value "${options.repo}": ${err.message}`);
				process.exit(1);
			}

			log.info(
				`Fetching ${config.label} ${config.prefix}${itemId} via glab...`,
			);
			if (options.repo) {
				log.dim(`  repo: ${options.repo}`);
			}
			log.dim(`  cwd: ${process.cwd()}`);

			let item;
			let rawDiscussions;
			try {
				const itemRaw = runGlabApi(
					`projects/${target.projectSegment}/${config.apiResource}/${itemId}`,
					{ hostname: target.hostname },
				);
				item = JSON.parse(itemRaw);

				const discussionsRaw = runGlabApi(
					`projects/${target.projectSegment}/${config.apiResource}/${itemId}/discussions?per_page=100`,
					{ hostname: target.hostname, paginate: true },
				);
				rawDiscussions = parseApiList(discussionsRaw);
			} catch (err) {
				log.error(err.message);
				process.exit(1);
			}

			const payload = buildPayload(kind, item, rawDiscussions, {
				includeResolved: Boolean(options.all),
				includeSystem: Boolean(options.system),
			});

			const defaultFilename = `${config.filePrefix}-${itemId}-comments.${options.json ? "json" : "md"}`;
			const outputPath = path.resolve(
				process.cwd(),
				options.output || defaultFilename,
			);
			const content = options.json
				? formatJson(payload)
				: formatMarkdown(payload);

			try {
				fs.writeFileSync(outputPath, content, "utf8");
			} catch (err) {
				log.error(`Failed to write ${outputPath}: ${err.message}`);
				process.exit(1);
			}

			const displayPath =
				path.relative(process.cwd(), outputPath) || outputPath;
			const { discussions: dCount, comments: cCount } = payload.summary;
			log.success(
				`Saved ${dCount} ${dCount === 1 ? "discussion" : "discussions"} (${cCount} ${cCount === 1 ? "comment" : "comments"}) to ${displayPath}`,
			);
		});
}

function registerGitlab(program) {
	registerGitlabItemCommand(program, "mr");
	registerGitlabItemCommand(program, "issue");
}

module.exports = {
	registerGitlab,
	parseItemId,
	parseRepoTarget,
	parseApiList,
	normalizeDiscussions,
	buildPayload,
	formatMarkdown,
	formatJson,
};
