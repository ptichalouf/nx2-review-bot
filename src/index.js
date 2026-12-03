// Entry point. `--once` makes a single pass and exits, which is what the timer does.

import { config } from './config.js';
import { Runner } from './runner.js';

const once = process.argv.includes('--once');

if (!config.repos.length) {
  console.error('GH_REPOS is empty: nothing to watch. Set GH_REPOS="owner/name,owner/name".');
  process.exit(2);
}
if (!config.token) {
  console.error('GH_TOKEN is empty: GitHub would refuse everything.');
  process.exit(2);
}

const runner = await new Runner().init();

if (once) {
  const results = await runner.pass();
  console.log(JSON.stringify(results, null, 2));
  process.exit(0);
} else {
  await runner.loop();
}
