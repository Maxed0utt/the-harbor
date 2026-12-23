# The Harbor

<img src="assets/icon.png" alt="The Harbor icon: a lighthouse beam over stacked shipping containers" width="96">

Private control panel and encrypted backups for a server that runs Docker
projects: a Raspberry Pi, a home server or a VPS.

- **Panel** (`panel/`): one page listing every Docker Compose project on the
  server, its containers, health and published ports, with click-through links
  to phpMyAdmin, the MinIO console, Nginx Proxy Manager's admin and each app.
  Projects appear automatically: grouping comes from the labels Compose already
  puts on every container. Only Docker containers are listed.
- **Backups** (`bin/backup`, optional): the databases, volumes and folders you
  list in `config/backups.conf` are dumped, checked, encrypted with
  [age](https://age-encryption.org) and uploaded to Cloudflare R2 every night.
  Each project card shows when it was last backed up.
- **Updates you choose** (`bin/update`): see what is new and take only the
  changes you want, keeping your own edits.

## Run it

Needs Linux with Docker and Compose; the backup timer also needs systemd.

```sh
git clone https://github.com/Maxed0utt/the-harbor.git
cd the-harbor
cp .env.example .env && chmod 600 .env    # then edit it
docker compose up -d --build
```

Out of the box the panel answers only on the server itself, at
`http://localhost:8800`. To open it from elsewhere, either:

- set `PANEL_BIND=0.0.0.0` (trusted home network) or a VPN address in `.env`,
  run `docker compose up -d` again and open `http://<server>:8800`; or
- keep the default and tunnel: `ssh -L 8800:127.0.0.1:8800 <server>`.

Links use whatever address you opened the panel with, so app links do not work
through a tunnel.

**Keep it off the internet.** There is deliberately no login: do not give it a
public proxy host, and do not use `0.0.0.0` on a VPS. Docker's published ports
can bypass firewalls such as ufw.

## Configuration

Everything about one server lives in three files that git ignores, so pulling
updates never touches them:

| File | Copy from | Holds |
|---|---|---|
| `.env` | `.env.example` | Panel address, time zone, R2 keys, backup time, alerts |
| `config/backups.conf` | `config/backups.conf.example` | What to back up |
| `config/backup-recipient.txt` | `config/backup-recipient.txt.example` | Your age public key |

## Backups

First-time setup: `docs/r2-setup.md`. Restoring: `docs/restore.md`.

```sh
bin/backup                                # everything in config/backups.conf
bin/backup shop                           # one project
bin/install-timer                         # schedule nightly runs (uses sudo)
journalctl -u the-harbor-backup -n 50     # last nightly run
systemctl list-timers the-harbor-backup   # next run
```

New projects appear on the panel by themselves but are **not backed up** until
you add a line to `config/backups.conf`. Re-run `bin/install-timer` after
changing `BACKUP_TIME` or `TZ`, or moving this folder.

- **Only the public key is on the server.** Keep the private key on another
  computer and in a password manager; without it the backups are unreadable.
- **A backup only counts** once the encrypted file is in R2 with the same size
  as the local file. Dumps are checked first (MariaDB/Postgres end-of-dump
  markers, tar listing, SQLite integrity check).
- **Old backups expire** through the bucket's lifecycle rule (60 days in the
  setup guide).
- **Failures post to Discord** (`bin/notify`) when `DISCORD_WEBHOOK_URL` is
  set in `.env`: a source failing, or the script dying early. `bin/notify
  --test` sends a test message. A server that is off or a timer that never fires
  sends nothing, so the panel's yellow "stale" badge is the backstop.
- Redis is not backed up: it holds sessions, cache and locks, which rebuild.

## Updating

Your copy is yours to change. Start from a `git clone` (or a fork), commit your
edits, and pick updates one change at a time.

With [Claude Code](https://claude.com/claude-code), open the folder and run:

```
/harbor-update
```

It explains what is new since you last updated, asks what you want, resolves
overlaps with your own edits and leaves the result on a branch to review. The
same thing by hand:

```sh
bin/update                                          # what is new
bin/update show 1a2b3c4                             # one change in full
bin/update apply --take 1a2b3c4 --decline 5d6e7f8   # onto a new branch
```

Answers are remembered in `.harbor-updates` (commit it), so declined changes are
not offered again, though you can still take one later. Your `.env` and `config/`
files are never touched. Releases are listed in `CHANGELOG.md`.

## How it reads Docker safely

The panel never sees the Docker socket. It talks to
[`docker-socket-proxy`](https://github.com/Tecnativa/docker-socket-proxy) on an
internal network with only `CONTAINERS=1`, so it can list containers but cannot
start, stop, exec or pull anything. The page only renders names, images, state
and ports, never container commands or environment, which can contain
passwords (`redis-server --requirepass ...`).

Ports bound to `127.0.0.1` on the server are shown as "(server only)" without a
link, since they cannot be opened from another machine.

## Develop

No dependencies. Node 22+. See `CONTRIBUTING.md` before changing `main`.

```sh
node --test
cd panel && DOCKER_URL=http://127.0.0.1:2375 PORT=8801 node server.js
```

## License

[MIT](LICENSE)
