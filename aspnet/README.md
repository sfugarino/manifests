# aspnet (secrets helpers for an ASP.NET app; not deployed)

Scripts that create the TLS and basic-auth Secrets for an ASP.NET application in the namespace `asp-net`. **There is
no application manifest here, and nothing is running**: the `asp-net` namespace doesn't exist in the cluster. The
related MongoDB claim is in `../mongo/`.

## Files

| File | Purpose |
|---|---|
| `create-tls-secret.sh <pfx-password>` | **Deletes everything in `./certs/`**, makes a self-signed certificate for `asp-net` (365 days) and a `.pfx` bundle protected by the password you pass, then creates the Secrets `asp-net-tls`, `aspnet-tls` and `aspnet-tls-pwd` in `asp-net` (recreating them if they exist) |
| `create-auth-secret.sh <user> <password>` | **Deletes everything in `./auth/`**, writes a bcrypt `htpasswd` file for that login, prints it, and (re)creates the Secret `asp-net-auth` |
| `certs/tls.crt` | The public certificate from an earlier run (self-signed, CN `asp-net`) |
| `secret.yaml` | A copy of the registry's TLS Secret template (name `docker-registry-tls`, namespace `docker-registry`, with a placeholder certificate). Not related to this app and not used. |

## Keys are not in git

`tls.key`, the `.pfx` files and `auth/htpasswd` are git-ignored (the root `.gitignore` covers `*.key`, `*.pfx` and
`htpasswd`). Earlier versions of them were committed to this public repo and were removed from history, so treat the
old keys and hashes as exposed. The files that remain on this machine are from February 2026.

## Things to know

- Both scripts **wipe their output directory first**. Running `create-tls-secret.sh` again deletes `certs/tls.crt`, which
  is tracked in git.
- The passwords are command-line arguments, so they end up in your shell history and in the process list. Use a
  throwaway password, or change the scripts to read from a prompt.
- `create-auth-secret.sh` prints the whole `htpasswd` file, which contains a password hash.
- The certificate is self-signed. For a trusted certificate use cert-manager (`../cert-manager/README.md`).

## Checked (2026-12-23)

- There is no `asp-net` namespace, Deployment or Secret in the cluster.
- Not checked: that the scripts still run, or whether the application image exists.
