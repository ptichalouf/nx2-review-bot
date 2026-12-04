// The run: look at the open pull requests, review the ones that moved, and post what
// comes back. It never merges and never pushes: it only reads and comments.

import { config } from './config.js';
import { Github } from './github.js';
import { State } from './state.js';
import { reviewDiff, parseReview } from './llm.js';
import { trimDiff, placeFindings } from './diff.js';

const log = (...args) => console.log(`[${new Date().toISOString()}]`, ...args);

export class Runner {
  constructor(opts = {}) {
    this.config = { ...config, ...opts };
    this.github = new Github({ apiBase: this.config.apiBase, token: this.config.token });
    this.state = new State(this.config.stateFile);
  }

  async init() {
    await this.state.load();
    return this;
  }

  /** The pull requests waiting in every watched repo. */
  async pending() {
    const out = [];
    for (const repo of this.config.repos) {
      try {
        const pulls = await this.github.openPulls(repo);
        for (const pull of pulls) {
          if (pull.draft) continue;
          if (!this.state.needsReview(repo, pull.number, pull.head?.sha)) continue;
          out.push({ repo, number: pull.number, title: pull.title, author: pull.user?.login, headSha: pull.head?.sha });
        }
      } catch (e) {
        log(`could not list ${repo}: ${e.message}`);
      }
    }
    return out;
  }

  /** Review one pull request and post the result. */
  async reviewOne({ repo, number, headSha }) {
    log(`reviewing ${repo}#${number}`);

    const diff = await this.github.pullDiff(repo, number);
    if (!diff || !diff.trim()) {
      log(`${repo}#${number} has no diff, nothing to review`);
      await this.state.mark(repo, number, headSha, { result: 'empty diff' });
      return { posted: false, reason: 'empty diff' };
    }

    const { text, files } = trimDiff(diff, {
      maxBytes: this.config.maxDiffBytes,
      maxFiles: this.config.maxFiles,
    });

    const context = { fileList: files.map((f) => ({ file: f.path, additions: 0, deletions: 0 })) };
    const answer = await reviewDiff(text, {
      llmBases: this.config.llmBases,
      apiKey: this.config.llmApiKey,
      apiKeyBase: this.config.llmApiKeyBase,
      context,
      model: this.config.llmModel,
      systemPrompt: this.config.systemPrompt,
      userPrompt: this.config.userPromptTemplate,
      maxTokens: this.config.llmMaxTokens,
      temperature: this.config.llmTemperature,
      timeoutMs: this.config.llmTimeoutMs,
      onProgress: (p) => log(`${repo}#${number}: the model is thinking (${p.reasoningChars} characters)`),
    });

    const parsed = parseReview(answer.text);
    const { placed, loose } = placeFindings(parsed.findings, files);

    log(`${repo}#${number}: ${placed.length} inline, ${loose.length} loose, ${answer.reasoningChars} characters of thinking`);

    if (this.config.dryRun) {
      log('DRY RUN: not posting');
      log(JSON.stringify({ summary: parsed.summary, placed, loose }, null, 2));
      await this.state.mark(repo, number, headSha, { result: 'dry run', findings: placed.length + loose.length });
      return { posted: false, reason: 'dry run', parsed, placed, loose };
    }

    await this.post(repo, number, parsed, placed, loose);
    await this.state.mark(repo, number, headSha, { result: 'posted', findings: placed.length + loose.length });
    return { posted: true, parsed, placed, loose };
  }

  /** Post the review: the inline comments in one review, and what could not be anchored in a comment of its own. */
  async post(repo, number, parsed, placed, loose) {
    const comments = placed.map((f) => ({
      path: f.file,
      line: f.line,
      side: f.side,
      body: `**${f.title || 'A note'}** (${f.severity})\n\n${f.body}`.trim(),
    }));

    if (comments.length) {
      await this.github.createReview(repo, number, {
        body: parsed.summary || 'A review of this pull request.',
        event: 'COMMENT',
        comments,
      });
    } else {
      await this.github.createComment(repo, number, parsed.summary || 'A review of this pull request: nothing to flag.');
    }

    for (const finding of loose) {
      await this.github.createComment(
        repo,
        number,
        `**${finding.title || 'A note'}** (${finding.severity}) — ${finding.file}${finding.line ? `:${finding.line}` : ''}\n\n${finding.body}\n\n_(not anchored inline: ${finding.reason})_`,
      );
    }
  }

  /** One pass over every watched repo. */
  async pass() {
    const pending = await this.pending();
    if (!pending.length) {
      log('nothing to review');
      return [];
    }
    const results = [];
    for (const job of pending) {
      try {
        results.push(await this.reviewOne(job));
      } catch (e) {
        log(`review of ${job.repo}#${job.number} failed: ${e.message}`);
        results.push({ posted: false, reason: e.message });
      }
    }
    return results;
  }

  /** Keep going, one pass at a time. */
  async loop() {
    log(`watching ${this.config.repos.join(', ') || '(no repo)'}`);
    while (true) {
      await this.pass().catch((e) => log(`pass failed: ${e.message}`));
      await new Promise((r) => setTimeout(r, this.config.pollSeconds * 1000));
    }
  }
}
