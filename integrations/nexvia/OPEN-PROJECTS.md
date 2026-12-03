# Open Nexvia project choices

Nexvia identifies **Closed** as status `7` in its native `form[status][]`
project filter. The project list is a search form that posts to
`https://lennox.nexvia.com.au/staff/projects`. The exporter uses that native
filter to exclude Closed projects, rather than deciding a project's status
from its name or from an incomplete earlier directory.

Version 2 also recognizes two observed options in that same status control:
`My Projects only` with value `my projects`, and `Exported only` with value
`exported`. These are listing modifiers, not workflow statuses. Neither is
selected for the directory refresh. The exporter selects every individual
numeric workflow status except Closed `7`. Unknown nonnumeric options still
stop the check instead of being silently treated as a workflow status.

The update contains exactly two NAS modules:

- `nexvia_projects.py`
- `nexvia_requests.py`

The quote uploader, PO creator, original-document handler, confirmation
records and session keeper stay on their installed versions. The update does
not change the private connection configuration or retry failed requests.

## Cache and history

The existing `projects` array remains the historical ID/name directory needed
by earlier POs and requests. A separate `openProjects` array supplies project
choices for new work. Its `openProjectScope` records the source, excluded
status, included native statuses, completeness and verification time.

A successful, complete filtered capture replaces the selectable list. Older
status-unknown entries are never merged into it. A failed or partial refresh
retains the last proven selectable snapshot without renewing its original
verification time. Daily refresh remains 24 hours, with a 15-minute retry
after an unsuccessful refresh.

The server already checks that a new request or lookup uses a current project
from the published directory. Existing request history and saved PO references
remain available when their project is no longer offered for new selection.

## Existing NAS installation

Use the checksummed, self-contained
`releases/install_nexvia_open_projects_update_v2.py` release. The unbundled
source template is not an installer payload.

The installer accepts only the exact supported two-module baseline or an exact
rerun of its own release. It holds the existing bridge work lock and the project
refresh lock, then loads the candidate modules in an isolated Python process.
Before replacing any module, it reads a fresh Closed-excluded project listing,
validates its scope and stages the new cache in memory. The project's native
search POST filters a list; it does not create or modify a project or PO.

Only a verified capture permits installation. The installer then stops the idle
business watcher, saves private backups, and atomically publishes the two modules
and the verified selectable snapshot. It marks that project refresh successful
for the daily interval. The session keeper watcher is not stopped or configured.

Module, configuration and request evidence checks surround publication. An
installation or contract failure restores the known prior modules and targeted
project cache/state before restarting the original watcher. An unsupported
native filter or incomplete capture installs nothing and leaves the original
watcher running.

No PO is created, retried or changed by this installer. No quote or PO PDF is
uploaded and no confirmation email is sent by the update.

## Version 2 release verification

Release: `releases/install_nexvia_open_projects_update_v2.py` (274,587 bytes).

SHA-256: `001e23471ec946fbc452644338e9e2b469471b2046382c828eb1b83318afa33a`

The release contains these reviewed runtime payloads:

| Module | SHA-256 |
| --- | --- |
| `nexvia_projects.py` | `38d65d7c297c61f850bd0ab2181f46e2fea836e1101bc75f22bdca702d7e676b` |
| `nexvia_requests.py` | `f0448a8b12d5490e6612cafa3992989e196c786aa7e24ee6c5c59d3061e0d1ab` |

The V1 artifact below remains immutable and is not the V2 rollout payload.

Replay the frozen V2 release into a temporary destination with:

```sh
python -B integrations/nexvia/build_open_projects_v2_installer.py --output /tmp/install_nexvia_open_projects_update_v2.py
python -B -m unittest discover -s integrations/nexvia -p test_install_nexvia_open_projects_update.py
```

The V2 builder delegates explicit source builds to the reviewed two-module
packager. Default builds replay the exact V2 archive and verify its frozen digest
before publication. It inherits all earlier archive,
hardlink and symlink protections. The V1 builder and release are unchanged.

## Retained version 1 artifact

Version 1 did not recognize the two native listing modifiers above. A failed
native preflight does not activate replacement modules or publish a new project
cache; use Version 2 for that observed form. The V1 release is retained only for
reproduction of its published checksum.

Release: `releases/install_nexvia_open_projects_update_v1.py` (273,859 bytes).

SHA-256: `d35b78fa69d2293b8364c0477c7c9605ee9042ff85e3a0da6caf5e4479147885`

The release contains these reviewed runtime payloads:

| Module | SHA-256 |
| --- | --- |
| `nexvia_projects.py` | `4550d2ba7701e92628bb155f205d5cc268f777261ad8dd7ec2ec1378c63d4936` |
| `nexvia_requests.py` | `f0448a8b12d5490e6612cafa3992989e196c786aa7e24ee6c5c59d3061e0d1ab` |

Replay the frozen V1 release into a temporary destination with:

```sh
python -B integrations/nexvia/build_open_projects_installer.py --output /tmp/install_nexvia_open_projects_update_v1.py
python -B -m unittest discover -s integrations/nexvia -p test_install_nexvia_open_projects_update.py
```

The builder refuses to overwrite any existing versioned installer archive,
including a hardlink alias. Earlier released artifacts remain unchanged.
