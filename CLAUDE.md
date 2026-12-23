# The Harbor

Docker panel (`panel/`, Node, no dependencies) and encrypted backups (`bin/`, bash).

- In a personal copy, use the `/harbor-update` skill to bring in upstream changes.
- When working on The Harbor itself, follow @CONTRIBUTING.md
- `.env`, `config/backups.conf` and `config/backup-recipient.txt` belong to one
  server and are ignored by git. Never commit them or print the values in `.env`.
