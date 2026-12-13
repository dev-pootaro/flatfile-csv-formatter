# flatfile-csv-formatter

English: [README.en.md](README.en.md)

JSON Schema に書いた桁数定義を使って、固定長フラットファイルと CSV を相互に変換します。変換ルールはスキーマ側にあり、このリポジトリ自体は特定の IF 定義を持ちません。

## できること

- CSV を、スキーマの順に並べた固定長レコードへ変換する
- 固定長フラットファイルを CSV へ変換する
- 桁数は文字数ではなく、スキーマで指定した文字コード（通常は CP932）のバイト長として数える
- 足りない桁は末尾を半角スペースで埋める
- CSV にするときは、各項目の前後の半角スペースを除く

レコードのあいだに改行は入れません。フラットファイルは「レコード長 × 件数」バイトのひと続きです。

## 前提

- Node.js 20 以上

## セットアップ

```bash
npm install
```

動作確認:

```bash
npm test
```

TypeScript をコンパイルする場合:

```bash
npm run build
```

`npm test` は、リポジトリに含まれる変換テストを実行します。入出力のサンプルは `test/fixtures/` にある独自データです。

## スキーマの置き場所

特定の IF 向けの JSON Schema は Git の管理対象外です。`.gitignore` で次を除外しています。

- `schema/` ディレクトリ
- どこに置いた `*.schema.json` も

定義ファイルは手元に置き、コマンド実行時にパスを渡します。置き場所の例は `schema/your-if.schema.json` です。ファイル名に規則はなく、パスを引数で指定します。

## スキーマの書き方

標準の JSON Schema に、固定長用の `x-flatfile` を足します。プロパティ名が IF の項目名であり、CSV の既定ヘッダーにもなります。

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

この例の 1 レコードは 12 バイトです。`CODE` が `"AB"`、`QTY` が `"7"`、`NAME` が `"あ"` のとき、フラットファイルは次のバイト列になります。

```text
41 42 20 20  37 20  82 A0 20 20 20 20
| AB + 空白2 | 7 + 空白 | あ(CP932) + 空白4 |
```

同じ内容の CSV は次のとおりです。

```csv
CODE,QTY,NAME
AB,7,あ
```

### レコード全体 (`x-flatfile`)

| キー | 意味 |
| --- | --- |
| `encoding` | フラットファイルの文字コード。CSV の既定にも使う。`iconv-lite` が知っている名前（`cp932` など） |
| `recordLength` | 1 レコードのバイト長。全項目の `length` の合計と一致している必要がある |
| `pad` | `"end"` のみ。不足分は末尾に埋める |
| `padChar` | 埋め文字。省略時は半角スペース。指定した文字コードで 1 バイトになること |

### 各項目 (`properties` の `x-flatfile`)

| キー | 意味 |
| --- | --- |
| `order` | フラットファイル上の並び。1 始まりの一意な整数。CSV の出力列順にも使う |
| `attribute` | `"char"` または `"int"` |
| `length` | その項目のバイト長 |
| `csvAliases` | 読み取り時に受け付ける別名。既存 CSV の列名を書く。省略可 |

`title` はエラーメッセージ用の日本語項目名です。値の型はすべて `string` にしてください。`int` も数値型にはしません。`"03"` の先頭ゼロを残すためです。

項目長の合計が `recordLength` と違う、`order` が重複する、項目名と別名が衝突する、といった定義は読み込み時にエラーになります。

## コマンド

変換コマンドは次の形です。

```bash
npm run convert -- csv-to-flat <schema.json> <input.csv> <output.flat>
npm run convert -- flat-to-csv <schema.json> <input.flat> <output.csv>
```

`npm run convert --` の `--` は、その後ろの引数を npm ではなく変換コマンドへ渡すためのものです。

CSV からフラットファイルへ:

```bash
npm run convert -- csv-to-flat schema/example.schema.json input.csv output.flat
```

フラットファイルから CSV へ:

```bash
npm run convert -- flat-to-csv schema/example.schema.json input.flat output.csv
```

成功すると件数を表示します。フラットファイルへ変換したときはバイト数も表示します。

```text
3 件、36 バイトを書き出しました
```

### 複数ファイル

`.env` に `INPUT_DIR` と `OUTPUT_DIR` の両方があるときは、引数の入出力ファイルの代わりに、そのディレクトリを使います。`INPUT_DIR` 配下のファイルをすべて変換し、相対パスを保ったまま `OUTPUT_DIR` へ書き出します。隠しファイルと隠しディレクトリ（名前が `.` で始まるもの）は対象外です。サンプルは `.env.example` にあります。

```bash
# .env
# INPUT_DIR=./input
# OUTPUT_DIR=./output

npm run convert -- csv-to-flat schema/example.schema.json
npm run convert -- flat-to-csv schema/example.schema.json
```

相対パスは、コマンドを実行したディレクトリから辿ります。出力先のディレクトリが無いときは作成します。

ファイル名は方向に合わせて変えます。

- CSV からフラットファイルへは、末尾の `.csv` を外します。`nested/one.csv` は `nested/one` になります
- フラットファイルから CSV へは、末尾に `.csv` を付けます。すでに `.csv` で終わる名前はそのままです

どちらか片方だけを設定している場合はエラーになります。両方とも空、または未設定のときは、これまでどおり引数で1ファイルずつ変換します。このディレクトリ変換を使うときに入出力ファイルのパスも引数で渡すと、どちらを使うか曖昧になるためエラーになります。

すでに環境変数として `INPUT_DIR` が設定されている場合は、`.env` の同じ名前では上書きしません。

### オプション

どちらも、サブコマンドより前でも後ろでも指定できます。

| オプション | 意味 |
| --- | --- |
| `--header field` | 出力 CSV のヘッダーを IF の項目名にする。省略時はこれ |
| `--header alias` | 出力 CSV のヘッダーを、各項目の `csvAliases` の先頭にする。別名が無い項目は項目名のまま |
| `--encoding <name>` | CSV だけ別の文字コードで読み書きする。省略時はスキーマの `encoding`。フラットファイル側の文字コードは変わらない |
| `--help`, `-h` | 使い方を表示する |

既存の CSV が `code` のような別名で、フラットファイル側の文字コードは CP932 のまま、という場合:

```bash
npm run convert -- csv-to-flat schema/example.schema.json input.csv output.flat --encoding utf8
npm run convert -- flat-to-csv schema/example.schema.json input.flat output.csv --header alias --encoding utf8
```

### 入力 CSV

- 1 行目はヘッダーです。ヘッダーが無いファイルはエラーになります
- 列名は項目名でも、`csvAliases` に書いた名前でも受け付けます
- 列の並びはヘッダー名で対応するので、スキーマの `order` と違っていても構いません
- スキーマにある項目が足りない、未知の列がある、同じ項目が二度出る、行によって列数が違う、という場合はエラーになります
- 引用符は `"` です。カンマ、引用符、改行を含む値は引用符で囲み、値の中の `"` は `""` と書きます
- 改行は LF と CRLF のどちらでも読めます
- UTF-8 の BOM が付いていても読み飛ばします

### 出力

- フラットファイルは指定した文字コードのバイト列で、レコード区切りも末尾の改行も付けません
- CSV はヘッダー付きで、改行は LF、文字コードは `--encoding` またはスキーマの `encoding` です
- CSV の列順は、入力ファイルの列順ではなくスキーマの `order` です
- カンマ、引用符、改行を含む値は出力時に引用符で囲みます

## 変換ルール

1. CSV からフラットファイルにする前に、各値の前後にある埋め文字（既定では半角スペース）を除きます。
2. その文字列をスキーマの文字コードでバイト列にします。
3. `length` に満たない分は、末尾へ半角スペースを足します。`int` もゼロ埋めしません。`"7"` で長さ 2 なら `"7 "` です。すでに `"07"` と入っている値は `"07"` のままです。
4. バイト長が `length` を超える値はエラーにします。全角 1 文字は CP932 で 2 バイトです。
5. フラットファイルから CSV にするときは、項目のバイト範囲を切り、同じ文字コードで文字列に戻し、前後の半角スペースを除きます。

氏名の途中にある全角スペースは埋め文字ではないので残します。除くのは半角スペース（`padChar`）だけです。

`attribute` が `int` の項目は、スペースを除いたあとが空文字か数字だけであることを確認します。`"A"` や `"1a"` はエラーです。空文字は、その桁数ぶんの半角スペースになります。

## プログラムから使う

ビルド後のエントリは `dist/index.js` です。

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

主な関数は次のとおりです。

| 関数 | 役割 |
| --- | --- |
| `loadSchemaFromFile(path)` | JSON Schema ファイルを読み、桁定義を検証する |
| `loadRecordSchema(json)` | すでにパースしたオブジェクトから同じ検証をする |
| `csvToFlatFile(csv, schema, options?)` | CSV（`Buffer` または文字列）をフラットファイルの `Buffer` にする |
| `flatFileToCsv(flat, schema, options?)` | フラットファイルを CSV の `Buffer` にする |
| `csvToRecords` / `flatFileToRecords` | 項目名をキーにしたオブジェクトの配列にする。値は桁埋め前 |
| `recordsToFlatFile` / `recordsToCsv` | その配列からファイルの内容を作る |

`options` には `csvEncoding`、`newline`（`"\n"` または `"\r\n"`）、`csvHeader`（`"field"` または `"alias"`）を渡せます。コマンドラインの CSV 改行は LF 固定です。CRLF で書きたいときは `newline` をプログラム側で指定します。

## エラーになる例

メッセージは項目の `title` と項目名を含みます。

- フラットファイルの長さがレコード長の倍数でない
- 項目のバイト長が `length` を超えている
- `int` の項目に数字以外が入っている
- CSV に未知の列がある、または必須の列が無い
- スキーマの項目長合計と `recordLength` が一致しない

定義や入出力を直してから、同じコマンドを再実行してください。
