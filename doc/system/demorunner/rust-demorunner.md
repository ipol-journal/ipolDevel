# Rust DemoRunner maintainer guide

The Rust DemoRunner is the IPOL service that builds Docker images from demo Git repositories and runs demos in short-lived containers. It is maintained in [ipol-journal/ipol-demorunner](https://github.com/ipol-journal/ipol-demorunner). ipolDevel owns the caller, routing, and deployment configuration. The [system chapter](demorunner.tex) covers the Python runner, which still serves demos with capabilities such as `DEBIAN_STABLE`.

The behavior described here is based on upstream revision [`f4c094312b3a89a66665c80e9c44b4868a371e6a`](https://github.com/ipol-journal/ipol-demorunner/tree/f4c094312b3a89a66665c80e9c44b4868a371e6a), pinned by the checked-in systemd units and the local Compose Dockerfile. The host [`start.sh`](../../../ipol_demo/modules/demorunner-docker/start.sh) pins [`ee2039a8980d199e15cb4f59970c63c335d8c743`](https://github.com/ipol-journal/ipol-demorunner/tree/ee2039a8980d199e15cb4f59970c63c335d8c743), which predates the build and execution network settings. For an incident, identify the running binary, its launcher, and the selected Rocket profile before comparing behavior with source.

## How a demo reaches the runner

```mermaid
sequenceDiagram
    participant Client as Demo client
    participant Core
    participant Proxy as Nginx
    participant Runner as Rust DemoRunner
    participant Git as Demo Git repository
    participant Docker as Docker daemon
    Client->>Core: POST /api/core/run
    Core->>Proxy: GET workload and ping for runner selection
    Proxy->>Runner: Forward runner probes
    Core->>Proxy: POST compilations with DDL build settings
    Proxy->>Runner: Forward compilation request
    Runner->>Git: Resolve and check out revision
    Runner->>Docker: Reuse, pull, or build image
    Runner-->>Core: 201 through Nginx
    Core->>Core: Prepare and convert inputs
    Core->>Proxy: POST exec_and_wait with parameters and files
    Proxy->>Runner: Forward execution request
    Runner->>Docker: Start container and collect output
    Runner-->>Core: ZIP through Nginx
    Core->>Core: Extract files, save execution, archive when applicable
    Core-->>Client: Result metadata and work URL
```

- The [Core run route](../../../ipol_demo/modules/core/core/router.py) reads and validates the demo's DDL (Demo Description Language), selects a runner, updates demo extras, calls compilation, prepares inputs, and sends execution to the same runner. [`Core.ensure_compilation` and `Core.execute_experiment`](../../../ipol_demo/modules/core/core/core.py) implement the two HTTP calls. Core owns input conversion, the persistent run directory, and the archive policy.
- Core reads the active `ipol_demo/modules/config_common/demorunners.xml`. Check which environment file that path resolves to on the Core host or container. The [dispatcher](../../../ipol_demo/modules/core/dispatcher/dispatcher.py) excludes runners whose workload probe fails, filters candidates through the [capability policy](../../../ipol_demo/modules/core/dispatcher/policy.py), selects one, and pings it. Under the lowest-workload policy, a tie goes to the first eligible runner in configuration order. The Rust endpoint returns a constant `1.0`.
- DDL `general.requirements` is a comma-separated string. A capability ending in `!` requires an explicit matching requirement, so `docker!` selects demos that request `docker`. The [production runner inventory](../../../ipol_demo/modules/config_common/envs/prod/demorunners.xml) gives the Limule GPU runner both `docker!` and `GPU!`. The [integration inventory](../../../ipol_demo/modules/config_common/envs/integration/demorunners.xml) names its Docker runner `dr-integration-docker`.
- Core addresses runners through `IPOL_URL/api/demorunner/<runner-name>/…`. The [Compose Nginx configuration](../../../sysadmin/configs/nginx/default-docker) strips `/api/demorunner/dr/` and forwards the remainder to `rust-demorunner:9003`. It routes `dr-python` to the Python service on port 9004. The XML name, proxy route, and service listener must agree.

## Source map and HTTP contract

| Upstream file | What to change there |
| --- | --- |
| [`main.rs`](https://github.com/ipol-journal/ipol-demorunner/blob/f4c094312b3a89a66665c80e9c44b4868a371e6a/src/main.rs) | Rocket routes, configuration fairing, and tracing setup |
| [`config.rs`](https://github.com/ipol-journal/ipol-demorunner/blob/f4c094312b3a89a66665c80e9c44b4868a371e6a/src/config.rs) | Typed Rocket configuration and timeout default |
| [`compilation.rs`](https://github.com/ipol-journal/ipol-demorunner/blob/f4c094312b3a89a66665c80e9c44b4868a371e6a/src/compilation.rs) | `prepare_git`, `ensure_compilation_inner`, the build endpoint, and build tests |
| [`execution.rs`](https://github.com/ipol-journal/ipol-demorunner/blob/f4c094312b3a89a66665c80e9c44b4868a371e6a/src/execution.rs) | `exec_and_wait`, `exec_and_wait_inner`, file handling, container lifecycle, and ZIP response |
| [`model.rs` and `model/`](https://github.com/ipol-journal/ipol-demorunner/tree/f4c094312b3a89a66665c80e9c44b4868a371e6a/src) | DDL build schema, run parameters and their environment conversion, demo ID and key validation |
| [`ping.rs`, `workload.rs`, and `shutdown.rs`](https://github.com/ipol-journal/ipol-demorunner/tree/f4c094312b3a89a66665c80e9c44b4868a371e6a/src) | Service probes and Rocket shutdown |

Rocket serves the HTTP API and runs asynchronous work on Tokio. The runner uses `git2` (libgit2) for source checkout and Bollard for the Docker Engine API. Git checkout and creation of the build-context tar run in blocking tasks. The runner holds build state on disk and in Docker, with per-run state in temporary directories.

| Route on the runner | Request and response |
| --- | --- |
| `GET /` | Plain-text service identification |
| `GET /ping` | HTTP 200 with `{"status":"OK","ping":"pong"}`. This checks the web service is listening. |
| `GET /workload` | HTTP 200 with JSON number `1.0` |
| `POST /compilations/<demo_id>` | JSON document with `ddl_build` and optional `ssh_keys`. HTTP 201 with empty body on success. Handler errors return HTTP 500 with JSON `detail` and optional `buildlog`. Invalid requests can fail before reaching the handler. |
| `POST /exec_and_wait/<demo_id>` | Query arguments `key`, `ddl_run`, and `parameters` (URL-encoded JSON), plus optional `timeout` in seconds. Uploaded files use repeated multipart field `files`. A completed handler returns HTTP 200 `application/zip`, including when the run failed. Errors creating the temporary directory, writing metadata, or packaging results can return HTTP 500. |
| `GET /shutdown` | Signals Rocket shutdown and returns `{"status":"OK"}`. Supervisor restart policy determines what happens next. |

Both `demo_id` and `key` must match the Rust regex `^\w+$`. The runner routes have no application authentication. Compilation can carry private Git keys and execution accepts a shell command, so the listener and proxy routing belong inside the trusted deployment boundary.

## Compilation and image reuse

For a Rust-backed demo, DDL `build` is an object with `url` (Git repository), `rev` (commit or Git revision), `dockerfile` (path relative to the checkout), and optional `ssh_fingerprints` (array of host fingerprints). Core wraps that object as `ddl_build`. When DemoInfo supplies an SSH key pair, Core includes an `ssh_keys` object with `public_key` and `private_key`. Keep the key out of diagnostic captures.

1. `ensure_compilation_inner` creates `<compilation_root>/<demo_id>/` and truncates `build.log` for this request. `prepare_git` uses `src/` under that directory. It replaces the cached checkout if its origin differs or cannot be read. An exact requested SHA already at HEAD short-circuits Git preparation. Otherwise it clones or fetches origin and tags, resolves `rev`, force-checks out a detached HEAD, and updates submodules recursively. Prefer a full commit SHA for reproducibility or use a remote-tracking ref such as `origin/main` for a moving branch.
2. When a key pair is supplied, libgit2 uses it from memory. The host-key callback can accept a matching SHA-256 fingerprint. A mismatch falls through to libgit2's ordinary certificate decision. Without an expected list, the callback accepts an available SSH host fingerprint. Submodule update uses libgit2's default options, so check submodule authentication separately if the main checkout works.
3. After checking the Dockerfile path, the runner derives `[<registry>/]<docker_image_prefix><demo_id>:<resolved_commit_sha>`. It tries a pull, then checks for the exact local tag if the pull fails. On a cache miss it sends a source tar to Docker and streams the build log. The tar preserves symlinks and currently includes `.git`.
4. A successful new build attempts to remove old images for that image name and pushes the new tag when a registry is configured. An image removal failure is logged. Check the journal for registry errors even when a local image exists. The Bollard push call supplies the registry address with no explicit credentials.

The cache key is the demo ID and resolved commit within a configured image namespace. Changing only the DDL Dockerfile path, a base tag, or build configuration can reuse an existing image. The runner keeps one mutable source checkout per demo per compilation root. Execution reads its current HEAD, since the run request carries no revision. Concurrent compilations of different refs for the same demo can therefore affect which image is used. Coordinate mixed-revision testing and investigate this coupling before adding build parallelism or retries.

## Execution and result files

1. `exec_and_wait` creates a temporary workspace and passes uploaded files to `save_input`, which saves each named part under that workspace. Core sends original and converted input filenames as `orig_input_<n>` and `input_<n>` in the parameter map. Parameter values are scalars (string, Boolean, integer, or float).
2. The runner obtains the image tag from the demo checkout's HEAD and attempts a pull for registry-backed runs. The container is named `<docker_exec_prefix><demo_id>-<key>`. It runs with the configured UID/GID, network mode and optional GPU device IDs. The runner bind-mounts the canonical temporary path as `exec_workdir_in_docker` and sets it as the working directory. It passes `/bin/bash -c <ddl_run>` as the container command, so the image needs Bash and any image entrypoint must handle the command as intended.
3. Parameters become environment strings. Configured `env_vars` take precedence on key collisions, reserved names such as `PATH` and `HOME` are filtered, and the runner supplies `IPOL_DEMOID` and `IPOL_KEY`. Demos read the environment and write outputs relative to the working directory. Runtime packages belong in the demo image.
4. After Docker starts the container, the runner follows logs into `stdout.txt` and `stderr.txt`. The log deadline uses the smaller of request `timeout` and `max_timeout`, or just `max_timeout` if omitted. Git preparation, image pulls, container creation, and ZIP generation sit outside this deadline. The runner inspects the container's exit code and timestamps after collecting logs. A scope guard asynchronously requests forced removal of the container, including after a timeout.
5. The runner writes `exec_info.json` and returns an in-memory ZIP containing workspace files that it can read, including inputs, output files, and available logs. The temp directory is removed when the handler finishes. Core extracts the archive into `shared_folder/run/<demo_id>/<key>/`. It reads `exec_info.json`, honors `demo_failure.txt` as a demo-provided error, merges `algo_info.txt` entries into `algo_info`, and returns the work URL. Core also writes `execution.json` for successful runs and archives eligible runs.

`exec_info.json` always carries `key`, the received `params`, `status`, and `algo_info`. Success is `status: "OK"` with `algo_info.run_time` in seconds. Run failure is `status: "KO"` with `error` and `algo_info.error_message`. Timeout has the exact top-level error `IPOLTimeoutError`, which Core maps to a user-facing timeout message. A nonzero exit includes the exit code and collected output.

## Deployment and configuration

The [ipolDevel Rocket file](../../../ipol_demo/modules/demorunner-docker/Rocket.toml) is resolved from the service working directory unless explicitly overridden. The upstream checkout has its own [Rocket file](https://github.com/ipol-journal/ipol-demorunner/blob/f4c094312b3a89a66665c80e9c44b4868a371e6a/Rocket.toml), so verify the working directory for local tests. `ROCKET_PROFILE` selects a profile, and `ROCKET_ADDRESS` and `ROCKET_PORT` set the listener. Use `RUST_LOG` to control tracing.

| Settings | Operational effect |
| --- | --- |
| `compilation_root`, `docker_image_prefix`, `docker_exec_prefix` | Source and build log storage, Docker image namespace, and per-run container names. Persist the compilation directory across service replacements if you want to retain the checkout and build log. |
| `exec_workdir_in_docker`, `user_uid_gid` | Mount target inside each demo container and the Unix identity that needs read and write access to the mounted workspace. The ipolDevel default workdir is `/workdir/exec`. |
| `max_timeout`, Rocket `limits` | Execution log deadline cap and request size limits. ipolDevel sets 600 seconds and 500 MB for `file` and `data-form`. The Rust timeout fallback is 300 seconds. Check proxy body limits and timeouts along the full request path. |
| `env_vars` | Values injected into demo containers. Update Rocket's `env_vars.IPOL_URL` for demos that call the platform. The runner's process-level `IPOL_URL` alone does not populate the container. |
| `registry_url`, `build_network_mode`, `exec_network_mode` | Optional image registry and separate Docker networking for build and execution. The ipolDevel Core and integration profiles specify `prod` and `integration` networks respectively. Check they exist on the selected daemon. |
| `gpus` | Docker GPU device IDs. Match the runner capability, Docker GPU runtime, and device IDs on that host. |

**Systemd.** The user units select `ipol-ipolcore` (port 3000), `ipol-integration` (10010), `ipol-limule` (3000), or `ipol-limule-gpu` (3001). Integration selects `unix:///var/run/docker-integration.sock` via `DOCKER_HOST`. These units install the pinned binary in `ExecStartPre`. The leading `-` allows service startup after an install failure, so check the journal for failures and confirm which binary was actually installed. [Core unit](../../../sysadmin/systemd/core/ipol-demorunner-docker.service), [integration unit](../../../sysadmin/systemd/integration/ipol-demorunner-docker.service), [Limule CPU unit](../../../sysadmin/systemd/limule/ipol-demorunner-docker.service), [Limule GPU unit](../../../sysadmin/systemd/limule/ipol-demorunner-docker-gpu.service).

**Local Compose.** In checkout variants with `docker-compose.yml` and `docker/Dockerfile.rust-demorunner`, the `rust-demorunner` service builds the binary with `cargo install --locked`, uses the default profile on port 9003, and mounts the host Docker socket. The local `envs/docker/demorunners.xml` registers it as `dr`. Check that Core's active runner inventory resolves inside its container. Treat the service, its Docker daemon, and the containers it creates as distinct when debugging files and networking:

- The runner creates the execution workspace in its system temp directory. The Docker daemon must see that same absolute path with the same files. A socket mount alone shares the API, and the `shared_folder` volume covers a different path. For a containerized runner, mount a daemon-visible directory at the identical absolute path in both environments and point the runner's `TMPDIR` there. Ensure the runner and the demo's configured UID/GID can use it. Compare an uploaded file and a returned output during verification.
- Check the socket's numeric group and the runner user's effective groups inside the service. On Unix, Bollard uses `/var/run/docker.sock` by default and accepts a `unix://` socket in `DOCKER_HOST`. Point Docker CLI diagnostics at the same socket. Confirm the daemon architecture matches the demo image, its network can reach build and registry endpoints, and any `IPOL_URL` sent to the demo resolves from its own execution network.

## Develop and verify changes

Start in a separate upstream checkout. Use the deployment revision as the comparison point and make Rust changes in the upstream repository. The system build uses OpenSSL and `pkg-config`, or use the upstream Nix dev shell. Docker-backed tests need a reachable daemon and network access for the fixture repository and base image.

```sh
git clone https://github.com/ipol-journal/ipol-demorunner.git
cd ipol-demorunner
git switch --detach f4c094312b3a89a66665c80e9c44b4868a371e6a
cargo build --locked
cargo test --locked workload::test
cargo test --locked compilation::test::test_compilation -- --exact
cargo test --locked -- --test-threads=1
```

Run the full suite on a disposable developer daemon. The upstream execution tests rely on the `t001` checkout and image prepared by the compilation test. If running an execution test on its own, run `cargo test --locked compilation::test::test_compilation -- --exact` first from the same checkout and against the same daemon. The private SSH tests exercise private URLs only when `PRIVATE_URLS` is provided. Key-specific cases also need `id_ed25519` and `id_ed25519.pub` in the test working directory. Do not commit fixture keys. Upstream Woodpecker CI checks and builds the Nix flake. [CI definition](https://github.com/ipol-journal/ipol-demorunner/blob/f4c094312b3a89a66665c80e9c44b4868a371e6a/.woodpecker.yml).

### Smoke test the runner API

Run this against a disposable local runner whose Docker daemon can see its temporary workspace. If the service account's UID/GID differs from the upstream default of `1000:1000`, set `ROCKET_USER_UID_GID="$(id -u):$(id -g)"` in the launch environment. From the upstream checkout, start the service in a separate terminal with `ROCKET_ADDRESS=127.0.0.1 ROCKET_PORT=9003 cargo run --locked`. The fixture below is the same public demo and revision used by the upstream compilation test. To test the development proxy, use `runner_url=http://localhost/api/demorunner/dr` in the second terminal.

```sh
runner_url=http://localhost:9003
smoke_dir=$(mktemp -d)
curl -fsS "$runner_url/ping"
curl -fsS "$runner_url/workload"
curl -fsS -i -H 'Content-Type: application/json' \
  --data '{"ddl_build":{"url":"https://github.com/kidanger/ipol-demo-zero","rev":"69b4dbc2ff9c3102c3b86639ed1ab608a6b5ba79","dockerfile":".ipol/Dockerfile"}}' \
  "$runner_url/compilations/doc_smoke"

printf 'round trip\n' > "$smoke_dir/input.txt"
query=$(python3 - <<'PY'
from urllib.parse import urlencode

print(urlencode({
    "key": "doc_smoke",
    "ddl_run": 'cp "$input_0" output.txt',
    "parameters": '{"input_0":"input.txt"}',
    "timeout": 10,
}))
PY
)
curl -fsS -F "files=@$smoke_dir/input.txt;filename=input.txt" \
  "$runner_url/exec_and_wait/doc_smoke?$query" -o "$smoke_dir/run.zip"
unzip -p "$smoke_dir/run.zip" exec_info.json
unzip -p "$smoke_dir/run.zip" output.txt
```

Expect ping `status: "OK"`, workload `1.0`, compilation HTTP 201, and a ZIP with `status: "OK"` and `output.txt` containing `round trip`. A ZIP can be inspected even for a failed run. Finally, run a Docker-backed demo through the ipolDevel interface to exercise DDL selection, conversions, result display, and Core's persistence path.

### Where feature changes need coverage

| Change | Check across the integration |
| --- | --- |
| DDL build fields or revision semantics | Update upstream `DDLBuild` and compilation tests. Check the DDL editor, applicable schema and examples in ipolDevel, and `Core.ensure_compilation`'s request and error handling. Test both a cold build and cache hit. |
| Run payload, timeout, or ZIP metadata | Test the Rust handler and `Core.execute_experiment` together, including an upload, missing or malformed data, success, nonzero exit, and timeout. Check result consumers if file names or JSON fields change. |
| Workload, health, or capabilities | Test selection through `dispatcher.py`, `policy.py`, the active XML, and the public-to-internal route mapping. |
| Docker lifecycle or deployment defaults | Exercise the target profile, UID/GID, input/output mount, image reuse, and cleanup. Check registry and GPU behavior when the affected profile uses them. |

When deploying a new upstream revision, update the pin in each launcher you intend to roll forward, including the systemd `ExecStartPre`, `start.sh`, or the Compose Dockerfile as applicable. Keep configuration compatible with the selected revision. Verify on a test deployment before production and retain the previous binary revision and configuration for rollback.

## Support runbook

Record the demo ID, run key, runner name, time of failure, active profile, upstream revision, and the resolved demo commit if available. On systemd hosts use `systemctl --user status ipol-demorunner-docker.service` and `journalctl --user -u ipol-demorunner-docker.service` under the service account. Substitute the GPU unit if applicable. In Compose use `docker compose logs rust-demorunner nginx core`.

| Symptom | First checks |
| --- | --- |
| Core reports no suitable runner | Compare `general.requirements` with the active XML capabilities. Test the same workload and ping URLs Core uses. A valid direct ping with a failing proxy ping points to proxy routing, name resolution, or listener configuration. |
| Ping works but compilation fails | Read the response `detail`, any returned `buildlog`, and the journal. Inspect `<compilation_root>/<demo_id>/build.log` before the next attempt truncates it. Check the Git origin, revision, deploy key, submodules, Dockerfile path, Docker socket, image architecture, and build network. |
| Build succeeds but the wrong code runs | Compare `git -C <compilation_root>/<demo_id>/src rev-parse HEAD` with the Docker tag and intended revision. Check cache reuse and whether another request changed the checkout. Inspect images on the same daemon used by the service. |
| HTTP 200 but the demo fails | Open `exec_info.json`, `stdout.txt`, and `stderr.txt` in Core's run directory, if present. Check for `demo_failure.txt`. For missing inputs or outputs, examine the daemon-visible temp path, permissions, the demo working directory, and the image entrypoint. |
| HTTP 413, 502, or 504 | Check the proxy and Rocket request limits, upstream listener and service logs, and proxy timeouts. The log deadline does not cover the whole HTTP request. Large builds or ZIPs can also put pressure on runner memory or disk. |
| Conflicting container name or accumulating images | Check for `<docker_exec_prefix><demo_id>-<key>` and the expected image tags on the correct daemon. Correlate with cleanup errors or service restarts. After confirming the object is unused, target that specific container or image during cleanup. |
