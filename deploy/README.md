# Server setup for the programme API

The app loads its programme only from the API: without it, it shows an error
message. These files install it.

| File                    | Installed as                                         |
| ----------------------- | ---------------------------------------------------- |
| `tv-build`              | `/usr/local/bin/tv-build` (replaces the current one) |
| `tv-build-start`        | `/usr/local/bin/tv-build-start` (the deploy key's command) |
| `tv-build.sudoers`      | `/etc/sudoers.d/tv-build`                            |
| `tv-build-api.conf`     | `/etc/systemd/system/tv-build.service.d/api.conf`    |
| `tv-api.socket`         | `/etc/systemd/system/tv-api.socket`                  |
| `tv-api.service`        | `/etc/systemd/system/tv-api.service`                 |
| `tv-api-deploy.path`    | `/etc/systemd/system/tv-api-deploy.path`             |
| `tv-api-deploy.service` | `/etc/systemd/system/tv-api-deploy.service`          |
| `tv.caddy`              | `/etc/caddy/sites/tv.caddy` (replaces the current one) |
| `go-update`             | `/usr/local/bin/go-update`                           |
| `go-update.service`     | `/etc/systemd/system/go-update.service`              |
| `go-update.timer`       | `/etc/systemd/system/go-update.timer`                |

How it fits together: `tv-build` runs only as `tv-build.service` (user `tv`,
sandboxed), started by the timer and by the deploy key. The key's command is
`tv-build-start`: it starts the unit through `sudo` (`tv-build.sudoers` allows
exactly that) and waits for the result, so no code from the repository or its
packages runs in the SSH session. `tv-build` writes the
programme file `/srv/apps/tv/tv.tsv` in one step and compiles `server/` to
`/srv/apps/tv/tv-api` when its source changed (needs Go from go.dev in `/usr/local/go`; Debian's is too old).
`tv-api.service` runs that binary on the unix socket `/run/tv-api.sock`
(`tv-api.socket`, only Caddy may connect), read-only and without network, and loads a
new programme file by itself; the path unit restarts it only when its code changed. Caddy sends `/api/*` and the page (`/`,
`/index.html`, with the default channels' lists put in) to it and serves
everything else from `/srv/www/tv`; when the service does not answer, Caddy
serves the plain page from there.

## Install

In a root shell on the server, after the version containing these files was
deployed (the build's checkout has them):

```sh
cd /srv/build/tv/repo/deploy
# Go from go.dev in /usr/local/go, kept current by go-update.timer
install -m 755 go-update /usr/local/bin/go-update
install -m 644 go-update.service go-update.timer /etc/systemd/system/
systemctl daemon-reload
go-update                            # installs the newest Go now
systemctl enable --now go-update.timer
install -d -o tv -g tv -m 755 /srv/apps/tv
install -m 755 tv-build /usr/local/bin/tv-build
install -d /etc/systemd/system/tv-build.service.d
install -m 644 tv-build-api.conf /etc/systemd/system/tv-build.service.d/api.conf
install -m 644 tv-api.socket tv-api.service tv-api-deploy.path tv-api-deploy.service /etc/systemd/system/
systemctl daemon-reload
systemctl start tv-build.service     # writes /srv/apps/tv/tv.tsv and tv-api
systemctl enable --now tv-api.socket tv-api-deploy.path
curl -s --unix-socket /run/tv-api.sock 'http://tv/api/start?ch=orf1' | head -c 200; echo
install -m 644 tv.caddy /etc/caddy/sites/tv.caddy
caddy validate --config /etc/caddy/Caddyfile && systemctl reload caddy
curl -sI --compressed 'https://<domain>/api/start?ch=orf1'
```

The last command must answer `200` with `content-encoding`, `etag` and
`cache-control: public, max-age=60`.

## Deploy key

`tv-build`, `tv-build-start`, `tv-build.sudoers` and `tv-build-api.conf` are
installed by hand: after a change to one of them, in a root shell on the
server (the build's checkout has the deployed version):

```sh
cd /srv/build/tv/repo/deploy
install -m 755 tv-build tv-build-start /usr/local/bin/
install -m 644 tv-build-api.conf /etc/systemd/system/tv-build.service.d/api.conf
visudo -cf tv-build.sudoers && install -m 440 tv-build.sudoers /etc/sudoers.d/tv-build
systemctl daemon-reload
# The key may only run tv-build-start, and the build cannot change the file.
sed -i 's|command="/usr/local/bin/tv-build"|command="/usr/local/bin/tv-build-start"|' /srv/build/tv/.ssh/authorized_keys
chown -R root:tv /srv/build/tv/.ssh && chmod 750 /srv/build/tv/.ssh && chmod 640 /srv/build/tv/.ssh/authorized_keys
chmod 755 /srv/apps/tv/tv-api
sudo -u tv /usr/local/bin/tv-build-start && echo ok   # runs one build through the unit
```

## Undo

The build no longer writes static programme files, so the API cannot be
switched off without going back to a version before #38 (tag it, then run
`tv-build`). After that: put the previous `tv.caddy` back (without the
`handle /api/*` block, with `header` and `file_server` directly in the site),
reload Caddy and `systemctl disable --now tv-api.service tv-api-deploy.path`.
