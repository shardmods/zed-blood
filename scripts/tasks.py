"""Generate self-contained Zed tasks. Zed packages only the language files."""
import json
from pathlib import Path

# Keep filenames and test names in environment values, outside shell source.
resolve = '''b="$BLOOD_EXECUTABLE"
[ -n "$b" ] || b=$(command -v blood || true)
if [ -z "$b" ]; then
    for p in "${BLOOD_HOME:-$HOME/.blood}/bin/blood" "$HOME/.blood/bin/blood" "$HOME/.blood/default/blood" "$HOME/.local/blood/blood" "$HOME/.local/bin/blood"; do
        if [ -x "$p" ]; then b=$p; break; fi
    done
fi
if [ -z "$b" ]; then
    for d in "${XDG_DATA_HOME:-$HOME/.local/share}/zed/extensions/work/blood" "$HOME/Library/Application Support/Zed/extensions/work/blood"; do
        if [ -f "$d/active.txt" ]; then
            p="$d/$(cat "$d/active.txt")/blood"
            if [ -x "$p" ]; then b=$p; break; fi
        fi
    done
fi
[ -n "$b" ] || { echo 'Set BLOOD_EXECUTABLE or install Blood on PATH' >&2; exit 1; }
'''
prompt = '''printf 'Blood version (X.Y.Z): '
IFS= read -r version || exit 1
printf '%s\\n' "$version" | awk -F. 'NF==3 && $1~/^[0-9]+$/ && $2~/^[0-9]+$/ && $3~/^[0-9]+$/ {ok=1} END{exit !ok}' || { echo 'Expected X.Y.Z'; exit 1; }
'''
tasks = []


def add(label, args, tag=None, env=None, ask=False):
    task = dict(show_command=False, label="blood " + label, cwd="$ZED_WORKTREE_ROOT",
                command=resolve + (prompt if ask else '') + 'exec "$b" ' + args)
    if args.split()[0] in ("build", "run"):
        task["env"] = {"file": "$ZED_RELATIVE_FILE"}
        package = '''dir=$(dirname "./$file")
while [ "$dir" != "." ] && [ "$dir" != "/" ]; do
    if [ -f "$dir/package.blood" ]; then cd "$dir" || exit 1; break; fi
    dir=$(dirname "$dir")
done
'''
        task["command"] = resolve + package + 'exec "$b" ' + args
    if tag:
        task["tags"] = [tag]
    if env:
        task["env"] = env
    tasks.append(task)


for verb in ("check", "lint", "build", "build --release", "test", "bench", "run"):
    add(verb, verb, "blood-main" if verb == "run" else None)
add("test current file", 'test "./$file"', env={"file": "$ZED_RELATIVE_FILE"})
add("test $ZED_CUSTOM_test_name", 'test "./$file" -k "$case_name" --exact',
    "blood-test", {"file": "$ZED_RELATIVE_FILE", "case_name": "$ZED_CUSTOM_test_name"})
add("retry failed tests", "test --failed")
for label, verb in (("preview lint fixes", "lint --fix --dry-run"),
                    ("file outline", "map --outline"),
                    ("file dependencies", "map --deps")):
    add(label, verb + ' "./$file"', env={"file": "$ZED_RELATIVE_FILE"})
for label, flag in (("callers", "--callers"), ("documentation", "--sig --docs"),
                    ("expanded code", "--expanded")):
    add(label + " for selection", 'show ' + flag + ' "$symbol"',
        env={"symbol": "$ZED_SELECTED_TEXT"})
add("version", "--version")
add("toolchain list", "toolchain list")
for verb in ("install", "use", "default"):
    add("toolchain " + verb + "…", 'toolchain ' + verb + ' "$version"', ask=True)
target = Path(__file__).resolve().parents[1] / 'languages/blood/tasks.json'
target.write_text(json.dumps(tasks, indent=2, ensure_ascii=False) + '\n')
