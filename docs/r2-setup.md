# Cloudflare R2 setup for The Harbor backups

One-time setup. The Harbor uploads encrypted backups of the projects you list
(databases, file volumes, MinIO uploads) to this bucket nightly and before each
deploy, so a dead drive never takes the data with it.

## 1. Create the bucket

Cloudflare dashboard → **Storage & databases → R2 Object Storage → Create bucket**

| Field | Choose | Why |
|---|---|---|
| Bucket name | e.g. `the-harbor-backups` | Any name; it goes in `.env` as `R2_BUCKET`. It is permanent. |
| Location | **Automatic** | Picks a region near you. A jurisdiction is only for legal data-residency rules. |
| Default storage class | **Standard** | The free 10 GB only covers Standard. Infrequent Access has no free tier, bills a minimum of 30 days per object and charges for every download, including test restores. |

Click **Create bucket**. Leave it private; never enable public access.

R2 may ask for a payment method even though the backups fit in the free tier.

## 2. Expire old backups automatically

Bucket → **Settings → Object lifecycle rules → Add rule**

- Name: `expire-old-backups`
- Applies to: the whole bucket (no prefix)
- Action: **Delete objects** after **60 days**

## 3. Create an API token for the server

R2 Object Storage overview → **Manage API tokens** (or "API" → "Manage API
tokens") → **Create API token** (the R2 / account token, not a user token)

- Token name: e.g. `the-harbor-<server>`
- Permissions: **Object Read & Write**
- Specify bucket(s): **Apply to specific buckets only** → your bucket
- TTL: Forever

After creating it, Cloudflare shows three values **once**:

- Access Key ID
- Secret Access Key
- The S3 endpoint: `https://<account-id>.r2.cloudflarestorage.com`

Keep that page open for the next step.

## 4. Put the keys on the server (never in git)

In the project folder on the server, copy the example if you have no `.env`
yet, then fill in the four `R2_` values:

```sh
cp -n .env.example .env
chmod 600 .env
nano .env
```

If several servers share the bucket, give each its own `BACKUP_PREFIX`.

## 5. Create the encryption key

On your own computer, **not the server**, with [age](https://age-encryption.org)
installed:

```sh
mkdir -p ~/.config/the-harbor
age-keygen -o ~/.config/the-harbor/backup-key.txt
```

It prints a public key (`age1...`). Save a copy of `backup-key.txt` in your
password manager: **without it the backups cannot be read.** On the server, put
only the public key in `config/backup-recipient.txt`:

```sh
echo 'age1...' > config/backup-recipient.txt
```

## 6. Choose what to back up

```sh
cp -n config/backups.conf.example config/backups.conf
nano config/backups.conf
```

## 7. Run it, then schedule it

```sh
bin/backup           # first run, by hand
bin/install-timer    # then nightly at BACKUP_TIME
```

Test-restore one backup (`docs/restore.md`) before relying on them.
