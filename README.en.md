# flatfile-csv-formatter

日本語: [README.md](README.md)

Convert between fixed-length flat files and CSV using field lengths declared in a JSON Schema. The conversion rules live in the schema. This repository does not contain a definition for any specific interface.

## What it does

- Turn a CSV into fixed-length records, laid out in schema order
- Turn a fixed-length flat file into a CSV
- Count each length in bytes of the schema encoding (usually CP932), not in characters
- Pad a short value with half-width spaces at the end
- When writing CSV, drop the half-width spaces at both ends of each value

Records are not separated by newlines. A flat file is one continuous byte sequence: record length times record count.

## Requirements

- Node.js 20 or newer

## Setup

```bash
npm install
```

Check that it works:

```bash
npm test
```

Compile TypeScript:

```bash
npm run build
```

`npm test` runs the conversion tests in this repository. The sample input and output under `test/fixtures/` are original data for those tests.

## Where to put a schema

A JSON Schema for a specific interface is not tracked by Git. `.gitignore` excludes:

- the `schema/` directory
- any `*.schema.json` file, wherever it sits

Keep the definition locally and pass its path when you run a command. `schema/your-if.schema.json` is one possible path. The file name is not fixed. You choose it with the argument.

## Writing a schema

Start from a standard JSON Schema and add an `x-flatfile` extension for the fixed-length layout. Each property name is the interface item name, and it is also the default CSV header.

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "example.schema.json",
  "title": "EXAMPLE",
  "type": "object",
  "additionalProperties": false,
  "x-flatfile": {
    "encoding": "cp932",
    "recordLength": 12,
    "pad": "end",
    "padChar": " "
  },
  "properties": {
    "CODE": {
      "title": "コード",
      "type": "string",
      "x-flatfile": {
        "order": 1,
        "attribute": "char",
        "length": 4,
        "csvAliases": ["code"]
      }
    },
    "QTY": {
      "title": "件数",
      "type": "string",
      "pattern": "^[0-9]*$",
      "x-flatfile": { "order": 2, "attribute": "int", "length": 2 }
    },
    "NAME": {
      "title": "氏名",
      "type": "string",
      "x-flatfile": { "order": 3, "attribute": "char", "length": 6 }
    }
  },
  "required": ["CODE", "QTY", "NAME"]
}
```

One record in this example is 12 bytes. With `CODE` `"AB"`, `QTY` `"7"`, and `NAME` `"あ"`, the flat file is:

```text
41 42 20 20  37 20  82 A0 20 20 20 20
| AB + 2 spaces | 7 + space | あ (CP932) + 4 spaces |
```

The same values as CSV:

```csv
CODE,QTY,NAME
AB,7,あ
```

### Record (`x-flatfile` on the schema)

| Key | Meaning |
| --- | --- |
| `encoding` | Encoding of the flat file. Also the default for CSV. Any name `iconv-lite` knows, such as `cp932` |
| `recordLength` | Byte length of one record. It must equal the sum of every field `length` |
| `pad` | Only `"end"`. The shortfall is padded at the end |
| `padChar` | Pad character. Defaults to a half-width space. It must encode to one byte |

### Fields (`x-flatfile` on each property)

| Key | Meaning |
| --- | --- |
| `order` | Position in the flat file. A unique integer starting at 1. Also the CSV column order on output |
| `attribute` | `"char"` or `"int"` |
| `length` | Byte length of the field |
| `csvAliases` | Extra names accepted when reading a CSV, such as an existing header. Optional |

`title` is the label used in error messages. Keep every value `type` as `string`, including `int` fields. They are not JSON numbers, so a leading zero in `"03"` is preserved.

The schema is rejected when it is loaded if the field lengths do not add up to `recordLength`, if `order` is duplicated, or if an item name collides with an alias.

## Commands

```bash
npm run convert -- csv-to-flat <schema.json> <input.csv> <output.flat>
npm run convert -- flat-to-csv <schema.json> <input.flat> <output.csv>
```

The `--` after `npm run convert` passes the following arguments to the converter instead of to npm.

CSV to flat file:

```bash
npm run convert -- csv-to-flat schema/example.schema.json input.csv output.flat
```

Flat file to CSV:

```bash
npm run convert -- flat-to-csv schema/example.schema.json input.flat output.csv
```

On success the command prints the record count. A conversion to a flat file also prints the byte length.

```text
3 件、36 バイトを書き出しました
```

That line means 3 records and 36 bytes were written.

### Multiple files

When `.env` sets both `INPUT_DIR` and `OUTPUT_DIR`, those directories replace the input and output file arguments. Every file under `INPUT_DIR` is converted, and the relative path is preserved under `OUTPUT_DIR`. Hidden files and hidden directories (names starting with `.`) are skipped. See `.env.example`.

```bash
# .env
# INPUT_DIR=./input
# OUTPUT_DIR=./output

npm run convert -- csv-to-flat schema/example.schema.json
npm run convert -- flat-to-csv schema/example.schema.json
```

Relative paths are resolved from the directory where you run the command. The output directory is created if it does not exist.

File names follow the direction.

- CSV to flat file removes a trailing `.csv`. `nested/one.csv` becomes `nested/one`
- Flat file to CSV appends `.csv`. A name that already ends in `.csv` is left unchanged

Setting only one of the two variables is an error. When both are empty or unset, pass one input file and one output file as arguments, as above. Passing those file paths together with the directory variables is also an error, because the two modes would disagree.

If `INPUT_DIR` is already set in the environment, the same name in `.env` does not override it.

### Options

Options may appear before or after the subcommand.

| Option | Meaning |
| --- | --- |
| `--header field` | Write CSV headers as the interface item names. This is the default |
| `--header alias` | Write each CSV header as the first `csvAliases` entry. A field with no alias keeps its item name |
| `--encoding <name>` | Read and write the CSV in another encoding. Defaults to the schema `encoding`. The flat-file encoding does not change |
| `--help`, `-h` | Print usage |

If an existing CSV uses an alias such as `code`, and the flat file stays CP932:

```bash
npm run convert -- csv-to-flat schema/example.schema.json input.csv output.flat --encoding utf8
npm run convert -- flat-to-csv schema/example.schema.json input.flat output.csv --header alias --encoding utf8
```

### Input CSV

- The first row is the header. A file without a header is an error
- A column name may be the item name or any name listed in `csvAliases`
- Columns are matched by header name, so their order does not have to follow `order`
- A missing field, an unknown column, a duplicated field, or a row whose column count differs from the header is an error
- The quote character is `"`. Quote a value that contains a comma, a quote, or a newline, and write a quote inside a value as `""`
- Both LF and CRLF line endings are accepted
- A UTF-8 BOM is ignored

### Output

- A flat file is a byte sequence in the schema encoding, with no record separator and no trailing newline
- A CSV includes a header. Its line ending is LF. Its encoding is `--encoding` or the schema `encoding`
- CSV columns follow the schema `order`, not the column order of the input file
- A value that contains a comma, a quote, or a newline is quoted

## Conversion rules

1. Before writing a flat file, strip the pad character (a half-width space by default) from both ends of each CSV value.
2. Encode that string with the schema encoding.
3. Append half-width spaces until the field reaches `length`. `int` fields are not zero-padded. `"7"` in a length of 2 becomes `"7 "`. A value that is already `"07"` stays `"07"`.
4. A value whose encoded size is greater than `length` is an error. One full-width character is 2 bytes in CP932.
5. When writing CSV, slice each field's byte range, decode it with the same encoding, and strip half-width spaces from both ends.

A full-width space inside a name is not padding, so it is kept. Only the half-width pad character (`padChar`) is removed.

An `int` field, after padding is removed, must be empty or digits only. `"A"` and `"1a"` are errors. An empty value becomes a run of half-width spaces of that field's length.

## Use from code

After `npm run build`, the entry point is `dist/index.js`.

```typescript
import fs from "fs";
import { csvToFlatFile, flatFileToCsv, loadSchemaFromFile } from "./dist/index.js";

const schema = loadSchemaFromFile("schema/example.schema.json");

const flat = csvToFlatFile(fs.readFileSync("input.csv"), schema);
fs.writeFileSync("output.flat", flat);

const csv = flatFileToCsv(fs.readFileSync("output.flat"), schema, {
  csvHeader: "alias",
  csvEncoding: "utf8",
  newline: "\r\n",
});
fs.writeFileSync("output.csv", csv);
```

| Function | Role |
| --- | --- |
| `loadSchemaFromFile(path)` | Load a JSON Schema file and validate the length definition |
| `loadRecordSchema(json)` | Validate an already parsed schema object |
| `csvToFlatFile(csv, schema, options?)` | Convert a CSV `Buffer` or string into a flat-file `Buffer` |
| `flatFileToCsv(flat, schema, options?)` | Convert a flat file into a CSV `Buffer` |
| `csvToRecords` / `flatFileToRecords` | Return an array of objects keyed by item name, before padding |
| `recordsToFlatFile` / `recordsToCsv` | Build file contents from that array |

`options` accepts `csvEncoding`, `newline` (`"\n"` or `"\r\n"`), and `csvHeader` (`"field"` or `"alias"`). The command-line CSV line ending is always LF. Pass `newline` from code when you need CRLF.

## Errors

Messages include the field `title` and the item name.

- The flat file length is not a multiple of the record length
- A field encodes to more bytes than `length`
- An `int` field contains a non-digit
- The CSV has an unknown column, or a required column is missing
- The sum of the field lengths does not equal `recordLength`

Correct the schema or the input, then run the same command again.
