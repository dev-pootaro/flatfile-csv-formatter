import fs from "fs";

/** 未設定の環境変数だけを .env から補う。すでにプロセスにある値は上書きしない。 */
export function loadDotEnv(filePath: string, env: NodeJS.ProcessEnv = process.env): void {
  if (!fs.existsSync(filePath)) return;

  const text = fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "");
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith("#")) continue;

    const body = line.startsWith("export ") ? line.slice("export ".length).trim() : line;
    const separator = body.indexOf("=");
    if (separator <= 0) continue;

    const key = body.slice(0, separator).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    if (env[key] !== undefined) continue;

    let value = body.slice(separator + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }
    env[key] = value;
  }
}

export interface BatchDirectories {
  inputDir: string;
  outputDir: string;
}

/** INPUT_DIR と OUTPUT_DIR が両方空なら単一ファイル変換。片方だけならエラー。 */
export function batchDirectories(env: NodeJS.ProcessEnv = process.env): BatchDirectories | undefined {
  const inputDir = env.INPUT_DIR?.trim() ?? "";
  const outputDir = env.OUTPUT_DIR?.trim() ?? "";
  if (!inputDir && !outputDir) return undefined;
  if (!inputDir || !outputDir) {
    throw new Error("INPUT_DIR と OUTPUT_DIR は両方指定してください");
  }
  return { inputDir, outputDir };
}
