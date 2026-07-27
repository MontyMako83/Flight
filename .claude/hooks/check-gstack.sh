#!/bin/bash
# Block a Skill call only when it targets a gstack-provided skill and gstack
# is not installed. Project skills and everything else always run.

GSTACK_BIN="$HOME/.claude/skills/gstack/bin"
if [ -d "$GSTACK_BIN" ]; then
  echo '{}'
  exit 0
fi

INPUT="$(cat)"

SKILL_NAME="$(printf '%s' "$INPUT" | bun -e '
let data = "";
process.stdin.on("data", c => data += c);
process.stdin.on("end", () => {
  try {
    const j = JSON.parse(data);
    console.log((j.tool_input && j.tool_input.skill) || "");
  } catch (e) {
    console.log("");
  }
});
' 2>/dev/null)"

if [ -z "$SKILL_NAME" ]; then
  echo '{}'
  exit 0
fi

SKILL_MD="$HOME/.claude/skills/$SKILL_NAME/SKILL.md"
REAL_PATH=""
if [ -L "$SKILL_MD" ]; then
  # Plain readlink (not -f): the gstack repo itself may be missing, so the
  # symlink target won't resolve to an existing path. We only need the
  # target string, not a canonicalized/existing path.
  REAL_PATH="$(readlink "$SKILL_MD" 2>/dev/null)"
fi

case "$REAL_PATH" in
  */skills/gstack/*)
    cat >&2 <<MSG
BLOCKED: /$SKILL_NAME is a gstack skill and gstack is not installed.

Install it:
  git clone --depth 1 https://github.com/garrytan/gstack.git ~/.claude/skills/gstack
  cd ~/.claude/skills/gstack && ./setup --team

Then restart your AI coding tool.
MSG
    echo '{"permissionDecision":"deny","message":"gstack is required for this skill but not installed. See stderr for install instructions."}'
    ;;
  *)
    echo '{}'
    ;;
esac
