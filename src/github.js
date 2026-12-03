// A thin GitHub client: just the calls this bot needs, on top of fetch.

const headers = (token) => ({
  accept: 'application/vnd.github+json',
  'x-github-api-version': '2022-11-28',
  'user-agent': 'nx2-review-bot',
  ...(token ? { authorization: `Bearer ${token}` } : {}),
});

export class Github {
  constructor({ apiBase, token }) {
    this.apiBase = apiBase.replace(/\/$/, '');
    this.token = token;
  }

  async #call(path, { method = 'GET', body, accept } = {}) {
    const res = await fetch(`${this.apiBase}${path}`, {
      method,
      headers: {
        ...headers(this.token),
        ...(body ? { 'content-type': 'application/json' } : {}),
        ...(accept ? { accept } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    if (!res.ok) {
      const detail = text.slice(0, 400);
      throw new Error(`github ${method} ${path} -> ${res.status} ${detail}`);
    }
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }

  /** The open pull requests of a repo. */
  async openPulls(repo, { limit = 20 } = {}) {
    const pulls = await this.#call(`/repos/${repo}/pulls?state=open&per_page=${Math.min(limit, 100)}`);
    return Array.isArray(pulls) ? pulls : [];
  }

  /** The diff of a pull request, as text. */
  async pullDiff(repo, number) {
    const res = await fetch(`${this.apiBase}/repos/${repo}/pulls/${number}`, {
      headers: { ...headers(this.token), accept: 'application/vnd.github.v3.diff' },
    });
    if (!res.ok) throw new Error(`github diff ${repo}#${number} -> ${res.status}`);
    return res.text();
  }

  /** What the pull request says, and who opened it. */
  async pullInfo(repo, number) {
    return this.#call(`/repos/${repo}/pulls/${number}`);
  }

  /** The files of a pull request, with their patches. */
  async pullFiles(repo, number, { limit = 100 } = {}) {
    const files = await this.#call(`/repos/${repo}/pulls/${number}/files?per_page=${Math.min(limit, 100)}`);
    return Array.isArray(files) ? files : [];
  }

  /** Post a review. Comments are inline when they carry a path and a line. */
  async createReview(repo, number, review) {
    return this.#call(`/repos/${repo}/pulls/${number}/reviews`, {
      method: 'POST',
      body: review,
    });
  }

  /** Leave one comment on the pull request as a whole. */
  async createComment(repo, number, body) {
    return this.#call(`/repos/${repo}/issues/${number}/comments`, {
      method: 'POST',
      body: { body },
    });
  }

  /** Who the caller is, and with what rights. */
  async viewer() {
    return this.#call('/user');
  }
}
