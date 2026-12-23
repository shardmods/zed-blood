# Blood for Zed

Syntax highlighting, bracket matching, automatic indentation and a symbol outline for `.blood` files. The extension runs `blood lsp` from your local [Blood installation](https://github.com/anomalyco/blood) for hover, go to definition, document and workspace symbols, and folding. Blood 0.0.19 does not provide completion or find references.

## Install

1. Install Blood and [Rust via rustup](https://rustup.rs/). Check that `blood --version` works.
2. [Download the extension](https://github.com/shardmods/zed-blood/archive/refs/heads/main.zip) and unzip it, or clone this repository.
3. In Zed, run **zed: install dev extension** from the command palette. Select the folder containing `extension.toml` and keep it in place.
4. Open your Blood workspace and hover over a function call in a `.blood` file.

Zed builds the extension and the [Tree-sitter grammar](https://github.com/anomalyco/tree-sitter-blood) during installation. Syntax highlighting works independently of the server.

## Custom Blood installation

If Zed cannot locate Blood on PATH, set the executable in Zed settings and restart the language server.

```json
{
  "lsp": {
    "blood": {
      "binary": { "path": "/absolute/path/to/blood" }
    }
  }
}
```

Optional `binary.arguments` replace the default `["lsp"]`. Use `binary.env` to override individual environment variables.

## Source

The language files and grammar revision come from [Anomaly’s Zed extension](https://github.com/anomalyco/blood/tree/b9a28ff65e2aa96d4aeee3d4c0ed570508b41994/editors/zed). This community distribution adds the native language server integration. Distributed under the [MIT license](LICENSE).
