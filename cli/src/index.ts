#!/usr/bin/env node
import { Command } from "commander";
import pc from "picocolors";
import { registerIndexCommand } from "./commands/index-cmd.js";
import { registerServeCommand } from "./commands/serve.js";
import { registerWalkthroughCommand } from "./commands/walkthrough.js";
import { registerExplainCommand } from "./commands/explain.js";
import { registerDoctorCommand } from "./commands/doctor.js";

export function buildProgram(): Command {
  const program = new Command();
  program
    .name("dora")
    .description("Interactive codebase exploration")
    .version("0.0.0");

  registerIndexCommand(program);
  registerServeCommand(program);
  registerWalkthroughCommand(program);
  registerExplainCommand(program);
  registerDoctorCommand(program);

  program.configureOutput({
    outputError: (str, write) => write(pc.red(str)),
  });
  return program;
}

async function main(): Promise<void> {
  const program = buildProgram();
  try {
    await program.parseAsync(process.argv);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    process.stderr.write(pc.red(`error: ${msg}\n`));
    process.exitCode = 1;
  }
}

const isDirect = import.meta.url === `file://${process.argv[1]}`;
if (isDirect) {
  void main();
}
