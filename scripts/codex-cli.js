#!/usr/bin/env node
/*
 * codex-cli.js
 *
 * A lightweight CLI for generating code/text using an OpenAI-compatible API (Codex-style).
 *
 * Usage:
 *   node scripts/codex-cli.js --prompt "Write a JS function that..." --output generated/codex-output.txt
 *
 * Required environment variables:
 *   OPENAI_API_KEY  - OpenAI API key for https://api.openai.com
 *
 * The script is intentionally dependency-free and works with Node.js 18+ (fetch built-in).
 */

const fs = require('fs');
const path = require('path');

function usage() {
  console.log(`Usage: node ${path.basename(process.argv[1])} [options]

Options:
  --prompt <text>           Prompt to send to the Codex/Chat API (can also be read from stdin)
  --output <path>           File path to write generated output (defaults to stdout)
  --model <model>           OpenAI model (default: gpt-3.5-turbo)
  --temperature <number>    Sampling temperature (default: 0.2)
  --max-tokens <number>     Max tokens to generate (default: 1024)
  --system <text>           System message (default: "You are a helpful coding assistant.")
  --api-url <url>           OpenAI API base URL (default: https://api.openai.com)
  --help                    Show this help message

Environment:
  OPENAI_API_KEY            Must be set (or set OPENAI_API_KEY in GitHub Actions)
`);
}

function parseArgs(argv) {
  const args = { model: 'gpt-3.5-turbo', temperature: 0.2, maxTokens: 1024, apiUrl: 'https://api.openai.com' };
  let i = 0;

  while (i < argv.length) {
    const a = argv[i];
    switch (a) {
      case '--prompt':
        args.prompt = argv[++i];
        break;
      case '--output':
        args.output = argv[++i];
        break;
      case '--model':
        args.model = argv[++i];
        break;
      case '--temperature':
        args.temperature = parseFloat(argv[++i]);
        break;
      case '--max-tokens':
        args.maxTokens = parseInt(argv[++i], 10);
        break;
      case '--system':
        args.system = argv[++i];
        break;
      case '--api-url':
        args.apiUrl = argv[++i];
        break;
      case '--help':
      case '-h':
        args.help = true;
        break;
      default:
        console.error(`Unknown arg: ${a}`);
        args.help = true;
        break;
    }
    i += 1;
  }

  return args;
}

async function readStdin() {
  return new Promise((resolve) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => (data += chunk));
    process.stdin.on('end', () => resolve(data.trim()));
    process.stdin.resume();
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.help) {
    usage();
    process.exit(0);
  }

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    console.error('ERROR: OPENAI_API_KEY environment variable is required.');
    usage();
    process.exit(1);
  }

  let prompt = args.prompt;
  if (!prompt) {
    // Try to read prompt from stdin when piped
    if (!process.stdin.isTTY) {
      prompt = await readStdin();
    }
  }

  if (!prompt) {
    console.error('ERROR: A prompt is required via --prompt or stdin.');
    usage();
    process.exit(1);
  }

  const systemMessage = args.system || 'You are a helpful coding assistant. Provide code snippets when appropriate. Keep output focused and concise unless asked otherwise.';

  const payload = {
    model: args.model,
    temperature: args.temperature,
    max_tokens: args.maxTokens,
    messages: [
      { role: 'system', content: systemMessage },
      { role: 'user', content: prompt },
    ],
  };

  const url = `${args.apiUrl.replace(/\/+$/, '')}/v1/chat/completions`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const text = await res.text();
    console.error(`OpenAI API request failed: ${res.status} ${res.statusText}`);
    console.error(text);
    process.exit(1);
  }

  const result = await res.json();
  const output = result?.choices?.[0]?.message?.content?.trim();

  if (!output) {
    console.error('OpenAI API returned an empty response.');
    process.exit(1);
  }

  if (args.output) {
    const outPath = path.resolve(process.cwd(), args.output);
    const dir = path.dirname(outPath);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(outPath, output, 'utf8');
    console.log(`Wrote output to ${outPath}`);
  } else {
    process.stdout.write(output + '\n');
  }
}

main().catch((err) => {
  console.error('Unexpected error:', err);
  process.exit(1);
});
