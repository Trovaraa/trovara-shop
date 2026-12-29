# Automated npm updates

The [PR verifier](../.github/workflows/dependency-receipt.yml) handles requests from the installed App. Only that handler needs pull request write access to publish a result. The [alert workflow](../.github/workflows/dependency-events.yml) uses issue write access and cannot edit PRs. When updating the verifier, check the script reference in both workflows.

[Dependency automation](https://github.com/Trovaraa/trovara/actions/workflows/dependency-automation.yml) coordinates Trovara’s three repositories. Its GitHub App sends a verification request to this repo before merging. Only this repo reads its check runs and commit statuses. The verifier uses the pinned script from Marketing and never runs PR code. A report applies only to one request, PR number, main revision and PR revision. The normal production workflow still checks the merge independently.

To pause a PR, add the `hold` label or make it a draft. Major versions, Actions changes, unexpected files and human edits require review. The [checks and alerts workflow](../.github/workflows/dependency-events.yml) can also be started manually on main to verify the production checks and notification recipient without opening an issue. Failed dependency or production workflows create a GitHub issue assigned to the owner. Review the linked run and close the issue after recovery.

Update the verifier by reviewing its changes in Marketing and pinning the new commit here. Keep this repo's required job names aligned with the verifier and the production release checks.
