import fs from "fs";
import path from "path";
import { csvToFlatFile, flatFileToCsv, type ConvertOptions } from "./convert";
import type { FlatFileRecordSchema } from "./schema";

export type ConvertDirection = "csv-to-flat" | "flat-to-csv";

export function outputRelativePath(relativeInput: string, direction: ConvertDirection): string {
  const directory = path.dirname(relativeInput);
  const base = path.basename(relativeInput);
  const name =
    direction === "csv-to-flat" ? base.replace(/\.csv$/i, "") : /\.csv$/i.test(base) ? base : `${base}.csv`;
  return directory === "." ? name : path.join(directory, name);
}

/** 隠しファイルと隠しディレクトリを除き、ディレクトリ配下のファイルを相対パスで返す。 */
export function listInputFiles(directory: string): string[] {
  const files: string[] = [];

  const walk = (current: string, prefix: string): void => {
    const entries = fs.readdirSync(current, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const relative = prefix === "" ? entry.name : path.join(prefix, entry.name);
      const absolute = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(absolute, relative);
        continue;
      }
      if (entry.isFile()) files.push(relative);
    }
  };

  walk(directory, "");
  files.sort((a, b) => a.localeCompare(b));
  return files;
}

export interface ConvertedFile {
  inputPath: string;
  outputPath: string;
  records: number;
  bytes: number;
}

export function convertDirectory(
  direction: ConvertDirection,
  inputDir: string,
  outputDir: string,
  schema: FlatFileRecordSchema,
  options?: ConvertOptions,
): ConvertedFile[] {
  if (!fs.existsSync(inputDir) || !fs.statSync(inputDir).isDirectory()) {
    throw new Error(`INPUT_DIR が見つかりません: ${inputDir}`);
  }

  const relativeInputs = listInputFiles(inputDir);
  if (relativeInputs.length === 0) {
    throw new Error(`INPUT_DIR に変換するファイルがありません: ${inputDir}`);
  }

  const planned = relativeInputs.map((relativeInput) => {
    const relativeOutput = outputRelativePath(relativeInput, direction);
    return { relativeInput, relativeOutput };
  });
  const seen = new Map<string, string>();
  for (const item of planned) {
    const previous = seen.get(item.relativeOutput);
    if (previous !== undefined) {
      throw new Error(`出力ファイル名が衝突します: ${previous} と ${item.relativeInput} -> ${item.relativeOutput}`);
    }
    seen.set(item.relativeOutput, item.relativeInput);
  }

  fs.mkdirSync(outputDir, { recursive: true });
  const converted: ConvertedFile[] = [];
  for (const item of planned) {
    const inputPath = path.join(inputDir, item.relativeInput);
    const outputPath = path.join(outputDir, item.relativeOutput);
    try {
      const input = fs.readFileSync(inputPath);
      const output =
        direction === "csv-to-flat" ? csvToFlatFile(input, schema, options) : flatFileToCsv(input, schema, options);
      fs.mkdirSync(path.dirname(outputPath), { recursive: true });
      fs.writeFileSync(outputPath, output);
      const bytes = direction === "csv-to-flat" ? output.length : input.length;
      converted.push({
        inputPath,
        outputPath,
        records: bytes / schema.recordLength,
        bytes: output.length,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`${inputPath}: ${message}`);
    }
  }
  return converted;
}
