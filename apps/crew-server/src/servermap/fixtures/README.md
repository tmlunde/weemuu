Outputs of the server checks, captured once on the experiments server (with the owner's
yes, 21 Nov 2026) and cleaned: app units renamed, disk UUIDs replaced (ABCD-1234), no hostnames,
addresses, users' names or secrets. docker-ps.jsonl and docker-inspect.txt are made up (that
server runs no Docker), in the format `docker ps --format '{{json .}}'` prints.
