/** Numbered questions for the deploy script, answered in the terminal. */
import { createInterface } from "node:readline/promises";

export const projectName = "Pallet OS";

export type Choice = { key: string; label: string; /** Ask for typed text after picking this one. */ text?: string };
export type Answer = { key: string; text?: string };

export async function ask(question: string, choices: Choice[]): Promise<Answer> {
  // Without a terminal readline never answers and Node would exit 0 as if the deploy had worked.
  if (!process.stdin.isTTY) throw new Error(`"${question}" needs an answer. Run the deploy from a terminal.`);
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  // readline swallows Ctrl+C while a question is open: hand it to the deploy's own handler.
  rl.on("SIGINT", () => process.kill(process.pid, "SIGINT"));
  try {
    console.log(`\n${question}`);
    choices.forEach((choice, i) => console.log(`   ${i + 1}) ${choice.label}`));
    while (true) {
      const choice = choices[Number((await rl.question(`   Pick 1-${choices.length}: `)).trim()) - 1];
      if (!choice) continue;
      if (!choice.text) return { key: choice.key };
      const text = (await rl.question(`   ${choice.text} `)).trim();
      if (text) return { key: choice.key, text };
    }
  } finally {
    rl.close();
  }
}
