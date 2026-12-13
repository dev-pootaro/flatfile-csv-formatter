import fs from "fs";
import path from "path";
import { convertDirectory, type ConvertDirection } from "./batch";
import { batchDirectories, loadDotEnv } from "./env";
import { csvToFlatFile, flatFileToCsv, loadSchemaFromFile, type ConvertOptions } from "./index";

function usage(): never {
  console.error(`使い方:
  npm run convert -- csv-to-flat <schema.json> <input.csv> <output.flat>
  npm run convert -- flat-to-csv <schema.json> <input.flat> <output.csv>

  .env に INPUT_DIR と OUTPUT_DIR があるとき（配下のファイルをすべて変換）:
  npm run convert -- csv-to-flat <schema.json>
  npm run convert -- flat-to-csv <schema.json>

オプション:
  --header field|alias   出力 CSV のヘッダー。field は IF 項目名（既定）、alias は既存 CSV の列名
  --encoding <name>      CSV の文字コード。省略時はスキーマの encoding
`);
  process.exit(1);
}

function parseArgs(argv: readonly string[]): { positional: string[]; options: ConvertOptions } {
  const positional: string[] = [];
  const options: ConvertOptions = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") usage();
    if (arg === "--header") {
      const value = argv[++i];
      if (value !== "field" && value !== "alias") usage();
      options.csvHeader = value;
      continue;
    }
    if (arg === "--encoding") {
      const value = argv[++i];
      if (!value) usage();
      options.csvEncoding = value;
      continue;
    }
    positional.push(arg);
  }
  return { positional, options };
}

function requireDirection(command: string | undefined): ConvertDirection {
  if (command === "csv-to-flat" || command === "flat-to-csv") return command;
  usage();
}

function main(): void {
  loadDotEnv(path.join(process.cwd(), ".env"));
  const { positional, options } = parseArgs(process.argv.slice(2));
  const directories = batchDirectories();
  const [command, schemaPath, inputPath, outputPath] = positional;

  if (!schemaPath) usage();
  const direction = requireDirection(command);
  const schema = loadSchemaFromFile(schemaPath);

  if (directories) {
    if (inputPath !== undefined || outputPath !== undefined) {
      throw new Error("INPUT_DIR と OUTPUT_DIR が設定されているため、入出力ファイルは引数で指定できません");
    }
    const converted = convertDirectory(direction, directories.inputDir, directories.outputDir, schema, options);
    for (const file of converted) {
      if (direction === "csv-to-flat") {
        console.log(`${file.inputPath} -> ${file.outputPath} (${file.records} 件、${file.bytes} バイト)`);
      } else {
        console.log(`${file.inputPath} -> ${file.outputPath} (${file.records} 件)`);
      }
    }
    console.log(`${converted.length} ファイルを変換しました`);
    return;
  }

  if (!inputPath || !outputPath) usage();
  const input = fs.readFileSync(inputPath);
  if (direction === "csv-to-flat") {
    const output = csvToFlatFile(input, schema, options);
    fs.writeFileSync(outputPath, output);
    console.log(`${output.length / schema.recordLength} 件、${output.length} バイトを書き出しました`);
    return;
  }

  const output = flatFileToCsv(input, schema, options);
  fs.writeFileSync(outputPath, output);
  console.log(`${input.length / schema.recordLength} 件を書き出しました`);
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
