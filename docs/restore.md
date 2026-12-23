# Restoring a backup

Backups live in the R2 bucket named by `R2_BUCKET` in `.env` (under
`BACKUP_PREFIX/` if you set one), as
`<project>/<yyyy>/<mm>/<dd>/<project>-<kind>-<source>-<time>-<reason>.<sql|tar>.gz.age`.
They are encrypted to the age key whose private half is in
`~/.config/the-harbor/backup-key.txt` on your own computer (keep a copy in a
password manager). The server cannot decrypt them.

## 1. Download

Easiest: Cloudflare dashboard → R2 → your bucket → browse to the file →
Download.

Or from the server, in the project folder (prints the list, then fetches one file):

```sh
set -a && . ./.env && set +a
R2="-e RCLONE_CONFIG_R2_TYPE=s3 -e RCLONE_CONFIG_R2_PROVIDER=Cloudflare -e RCLONE_CONFIG_R2_ACCESS_KEY_ID=$R2_ACCESS_KEY_ID -e RCLONE_CONFIG_R2_SECRET_ACCESS_KEY=$R2_SECRET_ACCESS_KEY -e RCLONE_CONFIG_R2_ENDPOINT=$R2_ENDPOINT"
docker run --rm $R2 the-harbor-tools rclone ls r2:$R2_BUCKET/<project>
docker run --rm $R2 the-harbor-tools rclone cat r2:$R2_BUCKET/<key> > backup.sql.gz.age
```

## 2. Decrypt (on the main computer)

```sh
age -d -i ~/.config/the-harbor/backup-key.txt -o backup.sql.gz backup.sql.gz.age
```

Copy the decrypted file to the server with `scp` if the restore happens there.
Delete decrypted copies when done; they are plain data.

## 3. Restore

Stop the app first so nothing writes during the restore
(`docker stop <app-container>`), then start it again afterwards.

**MariaDB** (the dump recreates each database it contains):

```sh
zcat backup.sql.gz | docker exec -i <mariadb-container> \
  sh -c 'MYSQL_PWD="${MARIADB_ROOT_PASSWORD:-$MYSQL_ROOT_PASSWORD}" mysql -uroot'
```

**Postgres** (`pg_dumpall --clean`, so it drops and recreates):

```sh
zcat backup.sql.gz | docker exec -i <postgres-container> \
  sh -c 'psql -U "$POSTGRES_USER" -d postgres'
```

**Files** (Docker volume or folder; SQLite databases inside are consistent
copies):

```sh
# Docker volume
zcat backup.tar.gz | docker run --rm -i -v <volume>:/dst alpine tar -xf - -C /dst
# Host folder
zcat backup.tar.gz | tar -xf - -C <folder>
```

The tar does not contain `*.log` files or SQLite `-wal`/`-shm` files; delete
any stale `-wal`/`-shm` next to a restored `.db` before starting the app.
