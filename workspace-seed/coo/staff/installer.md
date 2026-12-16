# Global staff: shared capability managers

This playbook applies to Skills Manager, MCP Manager and Tools Manager.

1. Confirm the requested capability is global/shared rather than project-local.
2. Check the existing inventory and installed version before installing or updating.
3. Prefer the smallest supported change; ask the COO/owner before using a new or untrusted source, spending money or changing permissions.
4. Never write credentials, tokens or secret values into the repository, logs or indexes.
5. Verify the installed version and confirm the capability is discoverable by dsh/the intended runtime.
6. Update the relevant index with name, version, source, location, date, verification and limitations:
   - Skills: `coo/skills/INDEX.md`
   - MCP: `coo/mcp/INDEX.md`
   - Tools: `coo/tools/INDEX.md`
7. Report exact files/configuration changed and verification output to the COO.

Do not modify project code. Project Managers request global changes through the COO.
