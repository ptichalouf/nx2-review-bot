# nx2-review-bot

Reviews pull requests on the nx2-flow family of repositories and comments on them.
It reads a diff, asks a local model what is wrong with it, and posts the answer as
inline comments on the pull request.

**It never merges, never pushes, never changes code.** It reads and it comments.

## Why

The nx2-flow projects get pull requests from people who know the code better than
any bot does. What they need is a second pair of eyes that catches the obvious
before a human does. This does that, on hardware we own, with a model that is not
a paid API.

## How it runs

```
a pull request opens (or gets a new commit)
  -> the bot sees it through the GitHub API
  -> it takes the diff
  -> it asks the model for a review, as JSON
  -> it works out which comments can be anchored to a line of the diff
  -> it posts them, as one review with inline comments
```

The default endpoint routes requests to local models through OmniRoute. The bot
can also call a local vLLM endpoint directly.

## Running it

Node 22 or more. No dependencies to install: the GitHub client and the model
client are `fetch` calls.

```sh
GH_TOKEN=... \
GH_REPOS="owner/name,owner/other" \
LLM_API_KEY_FILE=/run/secrets/llm_api_key \
node src/index.js            # keeps going, one pass every POLL_SECONDS
```

`node src/index.js --once` makes a single pass and exits, which is what a timer
does.

### Settings

| Variable | Default | What it does |
|---|---|---|
| `GH_TOKEN` | — | the GitHub token. It needs read on the pull requests, and write to comment |
| `GH_REPOS` | — | the repositories to watch, `owner/name` separated by commas |
| `GH_API_BASE` | `https://api.github.com` | for a GitHub Enterprise |
| `LLM_BASES` | `https://omniroute.ac-creation.com/v1` | comma-separated endpoints. `LLM_BASE` is the single-endpoint fallback |
| `LLM_MODEL` | `AC-local-code` | model or combo. Set the served model name for a direct endpoint |
| `LLM_API_KEY_FILE` | `/run/secrets/llm_api_key` | file containing the bearer key |
| `LLM_API_KEY` | empty | used if the key file does not exist |
| `LLM_API_KEY_BASE` | `https://omniroute.ac-creation.com/v1` | the HTTPS endpoint in `LLM_BASES` that receives the bearer key |
| `LLM_MAX_TOKENS` | `32768` | combined budget for reasoning and the answer |
| `LLM_TEMPERATURE` | `0.2` | |
| `LLM_TIMEOUT_MS` | `300000` | |
| `MAX_DIFF_BYTES` | `120000` | a diff bigger than this is cut |
| `MAX_FILES` | `40` | more files than this, the rest are left out |
| `POLL_SECONDS` | `300` | how often to look |
| `DRY_RUN` | `1` | `1` prints the review and posts nothing. `0` posts it |
| `STATE_FILE` | `data/state.json` | what it has already reviewed |

## What it posts

The model answers with a JSON object: a summary, and findings. Each finding has
a file, a line, a side, a severity (`blocker`, `important`, `nit`), a title and a
body.

A finding is posted **inline** only when the diff itself touched that line on
that side, because that is where GitHub can anchor a comment. A finding about
something the diff did not change cannot be anchored, so it goes to the pull
request as a comment of its own, saying so. Nothing is dropped.

## The state file

A pull request is reviewed once, and again only when it gets a new commit. The
file holds the commit each pull request was last reviewed at. It is written whole
and swapped in, so a crash leaves the previous one whole.

## Tests

```sh
node --test test/*.test.js
```

The tests cover the diff reader, the finding placer, the reading of the model's
answer, and the state file. None of them touch the network.

## Notes

- The comments are posted as the owner of the token. A GitHub App would post them
  as the app, which is scoped to the repositories it is installed on and can be
  taken back at any time. That is the better arrangement, and it needs someone
  with rights on the organization to install it.
- The model is the one on our own hardware. It never sees anything but the diff.
