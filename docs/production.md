# Production releases

Merge a reviewed PR into main. Follow **Actions → Production** for the release result. Pull requests never publish. A direct push, an older commit, an incomplete suite, or a failing check cannot publish. The production environment permits only the main branch.

The job checks out no application code. It presents the commit, run ID and short-lived read-only job token over pinned SSH. The restricted Shop key can only invoke the Shop receiver. The server independently checks GitHub, fetches the exact commit, verifies the Git tree, installs locked dependencies without scripts and runs the build offline. OS and Shop switches share one host lock.

The receiver checks the current release, saves a rollback snapshot, installs hashed assets before switching the index and verifies public release hashes, both claim routes, headers, the catalogue and API readiness. Failure triggers rollback. Previous hashed assets remain available to open tabs.

If checks fail, resolve the cause and rerun them first. Then rerun Production on the latest merged main revision. A retry of a live revision just verifies it. For a code rollback, revert through a reviewed PR. Server configuration and runtime version changes require coordinated operator work. The release service and recovery instructions are maintained by the OS operator. Do not run the legacy deploy.sh on production.
