# Tools the backup script runs in throwaway containers, so the server itself needs
# nothing but Docker and bash: age (encryption), rclone (R2 upload), sqlite
# (consistent copies of live SQLite databases), tar and su-exec.
FROM alpine:3.21
RUN apk add --no-cache age rclone sqlite tar su-exec
