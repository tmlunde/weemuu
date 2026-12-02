Outputs of the server checks, captured once from a test server and
cleaned: app units renamed, disk UUIDs replaced (ABCD-1234), no hostnames,
addresses, users' names or secrets. docker-ps.jsonl and docker-inspect.txt are made up (that
server ran no Docker), in the format `docker ps --format '{{json .}}'` prints.
