# Blood for Zed

Open a Blood project, type `std.text.jo` for a completion with its signature, or click the triangle beside a test to run just that case. The extension combines [Blood's official grammar](https://github.com/anomalyco/tree-sitter-blood) and `blood lsp` with a small editor helper for features missing from Blood 0.0.19.

## Install

1. Install [Rust with rustup](https://rustup.rs/) to build the dev extension.
2. [Download the source](https://github.com/shardmods/zed-blood/archive/refs/heads/main.zip) and unzip it, or clone this repository.
3. In Zed, run **zed: install dev extension** and select the directory containing `extension.toml`. Keep that directory in place.
4. Open the directory containing `workspace.blood` or `package.blood`. Trust the project if you want to run its language servers and tasks.

Zed builds the extension and grammar. Editor Tools uses Node.js from PATH or Zed's managed Node runtime. No npm installation is required.

## Optional compiler-backed editing in 0.6

The default is the official Blood compiler. To try [sharifhsn’s fork](https://github.com/sharifhsn/blood/tree/eb51787992f2a3802b2a2dc2713df56bf545bb61), set **BLOOD_SHARIFHSN_LSP** to the absolute path of a trusted local fork executable in the environment that starts the editor. Fully quit and reopen the editor. Leave `BLOOD_EXECUTABLE` pointing to the regular compiler. Unset `BLOOD_SHARIFHSN_LSP` and restart to switch back.

Only the language server uses the fork. Builds, tests, debugging and toolchain commands keep their normal compiler. Nothing downloads the fork or changes project pins. An absent, relative or missing path leaves the default selection in place.

On startup, Editor Tools briefly launches the selected server without opening a project to check its capabilities. The tested fork takes over completion, signature help, type hints, rename, references, highlighting, semantic tokens and live lint. Its completion list replaces the companion’s suggestions and snippets. Formatting, call hierarchy, type and implementation navigation, custom rewrites and tasks stay available. Compiler-backed rename can refuse edits while the workspace has errors. If the executable fails to start, unset the variable and restart.

[Build the tested fork](https://github.com/shardmods/blood-editor-tools/tree/69fbd3e336f47a19da558e8bc5d648a8a2e9ca86#build-the-tested-fork)

## Workspace editing in 0.5

[Blood Editor Tools](https://github.com/shardmods/blood-editor-tools/tree/69fbd3e336f47a19da558e8bc5d648a8a2e9ca86) ships with the extension. It runs alongside the native server.

- Rename a function, constant or named type across files. The server checks closed files and unsaved buffers and refuses ambiguous edits. Review changes before saving. Dynamic dispatch, aliases and complex scopes can escape the source index.
- Complete attributes, derive lists, types, service requirements, providers, failures, struct fields and typed enum variants.
- Fix an entire `::` path at once, remove redundant derivations or add missing `len()` parentheses on known collection types. Select an expression to wrap it with `std.sys.Host`. Generate a test from a function and replace its intentionally failing assertion.
- Run and Build select the nearest package for the active file.

### Other editing tools

- Find references, highlight occurrences, explore direct calls in both directions, and jump to named types and explicit implementations. Each call site has its own range.
- See semantic highlighting, declaration comments in completions, and inferred hints for simple constructors and calls. Format selected lines or rename a simple local. Rename declines ambiguous scopes.
- Save to see compiler lint findings on matching declarations. Set `BLOOD_LINT_ON_SAVE=0` to opt out. Quick fixes can remove obsolete `let mut` syntax.
- On Linux with GDB, choose **Blood: Debug to cursor (GDB)** from code actions. Confirm to build the nearest package, stop at the line and step through the stack using prompts. Requires a saved file, a simple relative path without spaces and a program that needs no stdin.

Available commands depend on the editor's LSP client. The source index watches existing workspace folders and prioritizes open buffers. References, type hints and call hierarchy can miss complex expressions, aliases and dynamic dispatch. Use the compiler for validation.

## Editing

| Feature | How to use it |
| --- | --- |
| Syntax and navigation | Highlighting, outline, bracket pairs, triple quotes, raw identifiers, Blood shebangs and Vim text objects for functions, tests, types and comments |
| Native compiler | Diagnostics, hover, Go to Definition, folding, document symbols and workspace symbols |
| Completion | Type a prefix or trigger completion for bindings, functions, types, fields, enum variants, namespaces and standard library names |
| Snippets | Choose the entries marked with an ellipsis for functions, main, tests, structs, match, loops and Option guards |
| Call tips | Trigger signature help inside a call. Enable parameter inlay hints in Zed to see argument names |
| Formatting | Run **editor: format** to indent blocks and normalize spacing around punctuation, assignments and arrows |
| Run buttons | Click next to `main` to run the project or a literal test name to run the current file with `-k` and `--exact` |

The Run button uses the project's configured entry point. Test names with interpolation or escapes are skipped to avoid running a partial match. Save changes before running CLI tasks.

### How suggestions work

The companion server (`blood-tools`) uses a source index and open buffers. It reads `share/skill/std.sig` when available in the discovered toolchain. The index scans up to 2,000 Blood files, skipping generated directories, hidden paths and files over 512 KiB on disk. Restart the server after adding new directories. Completion and call hints are heuristic and may miss generic, shadowed or dynamically resolved symbols. The compiler remains authoritative.

The formatter preserves line breaks, strings and comments, and declines unbalanced delimiters. It does not reflow long lines or validate types. Native formatting is tracked in [Blood #1166](https://github.com/anomalyco/blood/issues/1166). To use only native language features, set `languages.Blood.language_servers` to `["blood"]` in Zed settings.

## Tasks and compiler versions

Run **task: spawn** in a Blood file and search for `blood`. Tasks use a POSIX shell and run at the worktree root.

- Check, lint, build, build in release mode, run, benchmark, test the workspace or test the current file.
- Select a qualified symbol such as `example.answer` to see callers, docs or expanded code. File tasks also show dependencies, outline and a read-only lint fix preview. Use **blood retry failed tests** after a failing run.
- **blood version** and **blood toolchain list** show the active compiler and installed versions.
- **blood toolchain install…** prompts for a release such as `0.0.19`. Installation support depends on the platform and Blood release.
- **blood toolchain use…** writes a project pin. **blood toolchain default…** changes the user-wide default. Install the version first, then restart the language servers after switching.

### Discovery and downloads

Set `BLOOD_EXECUTABLE` to an absolute executable path for both tasks and the server. Otherwise the extension checks PATH, `BLOOD_HOME/bin`, `~/.blood/bin`, `~/.blood/default`, `~/.local/blood` and `~/.local/bin`. A Zed `lsp.blood.binary.path` override takes precedence for the language server.

If no compiler is found, the extension downloads the latest stable official Blood release for Linux x86-64, Linux arm64 or Apple Silicon into Zed's extension work directory. It keeps a cached copy for offline use. The private download is separate from the compiler's managed toolchains. Tasks can discover the cache in Zed's standard Linux and macOS data directories. For custom data directories, set `BLOOD_EXECUTABLE`.

To disable automatic downloads by the extension and use a particular compiler, set the following in Zed settings. Omit the binary entry to use normal discovery.

```json
{
  "lsp": {
    "blood": {
      "binary": { "path": "~/tools/blood" },
      "settings": { "autoDownload": false }
    }
  }
}
```

Optional `binary.arguments` replace `["lsp"]` and `binary.env` overrides individual variables. Blood handles its own manifest version selection. Set `BLOOD_OFFLINE=1` for offline operation.

## Development

Run `node --test tests/*.cjs`, `python3 tests/tasks.py` and `cargo build --locked --release --target wasm32-wasip2`. Regenerate the task definitions with `python3 scripts/tasks.py` after changing their generator.

Based on [Anomaly's Blood language files](https://github.com/anomalyco/blood/tree/b9a28ff65e2aa96d4aeee3d4c0ed570508b41994/editors/zed). The [WillCraig extension](https://github.com/WillCraig/blood-zed) inspired the editing and toolchain features. Community distribution under the [MIT license](LICENSE).
