#!/usr/bin/env node
/**
 * Executable CLI entrypoint for stax / sovereign-tax-prep.
 */
import { runCli } from './main.ts';
import { isInteractiveTty } from './update-notice.ts';

const code = await runCli(process.argv.slice(2), {
  stdout: (t) => { process.stdout.write(`${t}\n`); },
  stderr: (t) => { process.stderr.write(`${t}\n`); },
  interactive: isInteractiveTty(process.env, process.stderr.isTTY),
  argv1: process.argv[1] ?? '',
  env: process.env,
  cwd: process.cwd(),
});
if (code !== 0) {
  process.exitCode = code;
}
