#!/bin/sh
# A disposable release test with a fresh in-memory database and no external network.
set -eu
image=${1:?specify the local image tag}
name=lastenclave-release-check
if docker container inspect "$name" >/dev/null 2>&1; then
    echo "Release check container already exists" >&2
    exit 1
fi
container=
cleanup() {
    if [ -n "$container" ]; then
        docker rm -fv "$container" >/dev/null
    fi
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
container=$(docker create --pull never --name "$name" --network none --read-only \
    --tmpfs /data:uid=65532,gid=65532,mode=0700,size=32m --cap-drop ALL \
    --security-opt no-new-privileges:true --cpus 1 --memory 512m \
    -e GOMEMLIMIT=320MiB -e LAST_ENCLAVE_HOST_KEY=0000000000000000000000000000000000000000000000000000000000000001 \
    "$image")
docker start "$container" >/dev/null
for attempt in 1 2 3 4 5; do
    if docker exec "$container" /arena -healthcheck; then
        docker exec "$container" /arena -create smoke >/dev/null
        docker stop -t 25 "$container" >/dev/null
        test "$(docker inspect --format '{{.State.ExitCode}}' "$container")" = 0
        echo "Image check passed"
        exit 0
    fi
    sleep 1
done
exit 1
