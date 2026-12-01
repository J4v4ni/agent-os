#!/usr/bin/env bash
# Mirror user-scope Agent Skills into dsh's own home root.
#
# Why both roots: dsh scans <dshHome>/skills (rank 400) unconditionally, and
# <agentsHome>/skills (rank 500) only when agentsHome resolves. Upstream
# installers (graphify, uipro) write to ~/.agents/skills, the shared standard.
# Linking keeps one copy of each skill while guaranteeing dsh sees it.
#
# dsh reads only name + description into the session catalog, so extra skills
# cost a line each, not their file size.
#
# Usage: scripts/link-skills.sh            # link everything in ~/.agents/skills
#        scripts/link-skills.sh --list     # show what dsh will see, change nothing
#
# Exit 0 on success.

set -euo pipefail

src="${HOME}/.agents/skills"
dst="${HOME}/.dsh/skills"

if [ ! -d "$src" ]; then
  echo "link-skills: no skills directory at $src" >&2
  exit 1
fi

if [ "${1:-}" = "--list" ]; then
  ls -1 "$dst" 2>/dev/null || echo "(nothing at $dst yet)"
  exit 0
fi

mkdir -p "$dst"

# Remove a stray link left by an earlier failed run (a bare link named
# "skills" pointing at the whole source tree).
if [ -L "$dst/skills" ]; then
  rm -f "$dst/skills"
  echo "link-skills: removed stray link $dst/skills"
fi

shopt -s nullglob
count=0
for dir in "$src"/*/; do
  name="$(basename "$dir")"
  [ -f "${dir}SKILL.md" ] || continue
  ln -sfn "${dir%/}" "$dst/$name"
  count=$((count + 1))
done

echo "link-skills: linked $count skill(s) into $dst"
for dir in "$dst"/*/; do
  name="$(basename "$dir")"
  if [ -f "${dir}SKILL.md" ]; then
    echo "  ok   $name"
  else
    echo "  BROKEN $name (no SKILL.md resolves)" >&2
  fi
done
