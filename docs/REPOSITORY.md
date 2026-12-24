# Repository handoff

Repository: https://github.com/dabaclovis/my-workflow-content.git
Dedicated deployment branch: ai-tools
Editorial staging branch: ai-tools-review

Actual GitHub access is required. Do not disable TLS verification or share tokens in chat. Connect GitHub using a secure authorization flow and grant this repository access. Inspect default branch and any existing ai-tools branches before making changes; if either branch exists, do not replace it without reviewing its contents. Preserve all other branches.

After access is available, create ai-tools from the agreed base and commit the project root files, excluding dist/, secrets and temporary outputs. Create ai-tools-review from the same site commit. Verify the remote branch and commit. Configure a separate Netlify site with ai-tools as production branch. Do not change other subdomains, DNS or production settings without explicit approval.

If the repository already uses directories or custom conventions for individual sites instead of branch-root files, inspect those conventions and adjust Netlify base directory and n8n catalog paths consistently. The supplied workflow assumes branch root.
