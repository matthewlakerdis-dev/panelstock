#!/usr/bin/env python3
"""Install verified non-Closed project choices without changing purchase orders.

Only the project collector and bridge projection are replaced. A fresh native
filtered capture must pass in an isolated process before any installed file is
replaced or the existing watcher is stopped.
"""
import argparse
import ast
import base64
import contextlib
from datetime import datetime, timezone
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import signal
import stat
import subprocess
import tempfile
import time

BUNDLE_BASE64 = ""
FILES = {"nexvia_projects.py", "nexvia_requests.py"}
PRIOR_SHA256 = {
    "nexvia_projects.py": "10c95c70087170736f6b62e1ace64833837fe337a8252687430e8dc5c85944ee",
    "nexvia_requests.py": "4af6b0426bec06640e0530354ab8bd384c9ce944e91fba349e2b430c01a83be7",
}
MAX_SCRIPT_BYTES = 1024 * 1024
MAX_BUNDLE_BYTES = 4 * 1024 * 1024
MAX_CONFIG_BYTES = 64 * 1024
MAX_CACHE_BYTES = 8 * 1024 * 1024
MAX_MODULE_BYTES = 32 * 1024 * 1024
BACKUP_NAME = "nexvia-backup-before-open-projects-update-v1"
CACHE_NAME = "nexvia-projects.json"
STATE_NAME = "nexvia-project-refresh.json"

class OpenProjectsUpdateError(Exception):
    """Fixed diagnostics never include credentials or project names."""

class RollbackError(OpenProjectsUpdateError):
    pass

def check(condition, message):
    if not condition:
        raise OpenProjectsUpdateError(message)

def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=True, allow_nan=False).encode()

def private_read(path, maximum, message):
    item = file_snapshot(path, maximum=maximum, private=True)
    check(item is not None, message)
    return item[0]

@contextlib.contextmanager
def lock_file(path, message, wait_seconds=0):
    check(not path.is_symlink(), "Unexpected lock file type. Nothing installed.")
    descriptor = os.open(path, os.O_CREAT | os.O_RDWR | getattr(os, "O_NOFOLLOW", 0), 0o600)
    try:
        metadata = os.fstat(descriptor)
        check(stat.S_ISREG(metadata.st_mode) and metadata.st_nlink == 1,
              "Unexpected lock file type.")
        os.fchmod(descriptor, 0o600)
        deadline = time.monotonic() + wait_seconds
        while True:
            try:
                fcntl.flock(descriptor, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except BlockingIOError:
                if time.monotonic() >= deadline:
                    raise OpenProjectsUpdateError(message) from None
                time.sleep(0.1)
        yield descriptor
    finally:
        os.close(descriptor)


def atomic_write(path, data, mode):
    descriptor, temporary = tempfile.mkstemp(prefix=".nexvia-open-projects-", dir=path.parent)
    try:
        os.fchmod(descriptor, mode)
        with os.fdopen(descriptor, "wb") as stream:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, path)
        descriptor = os.open(path.parent, os.O_RDONLY | getattr(os, "O_DIRECTORY", 0))
        try:
            os.fsync(descriptor)
        finally:
            os.close(descriptor)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def backup_once(path, data):
    if path.exists() or path.is_symlink():
        check(private_read(path, MAX_CACHE_BYTES, "Unexpected existing update backup.") == data,
              "A different open-projects-update backup exists. Nothing installed.")
        return
    descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL
                         | getattr(os, "O_NOFOLLOW", 0), 0o600)
    try:
        with os.fdopen(descriptor, "wb") as stream:
            # Synology may not retain the mode requested at creation time.
            os.fchmod(stream.fileno(), 0o600)
            check(stat.S_IMODE(os.fstat(stream.fileno()).st_mode) == 0o600,
                  "The new update backup could not be made private.")
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
    except Exception:
        path.unlink(missing_ok=True)
        raise


def process_identity(proc, pid):
    directory = proc / str(pid)
    try:
        args = tuple(part.decode('utf-8', errors='replace')
                     for part in (directory / 'cmdline').read_bytes().split(b'\0') if part)
        # The command name can itself contain spaces or parentheses.
        start = (directory / 'stat').read_text().rsplit(')', 1)[1].split()[19]
    except (FileNotFoundError, ProcessLookupError):
        return None
    except (OSError, IndexError):
        raise OpenProjectsUpdateError('Process state could not be checked. Nothing installed.') from None
    return (int(pid), start, args)


def bridge_processes(root, proc):
    python = root / 'nexvia-tools/bin/python'
    allowed_python = {str(python), str(python.resolve())}
    target = str(root / 'nexvia_requests.py')
    watchers = []
    for directory in proc.iterdir():
        if not directory.name.isdigit():
            continue
        identity = process_identity(proc, directory.name)
        if not identity:
            continue
        args = identity[2]
        if not args or not (args[0] in allowed_python or re.fullmatch(r'python(?:[0-9]+(?:\.[0-9]+)*)?', Path(args[0]).name)):
            continue
        check(not any(Path(arg).name == 'nexvia_create.py' for arg in args[1:]),
              'A PO creation process is active. Let it finish, then run this installer again.')
        if target not in args[1:]:
            continue
        supported = args[1:] in ((target, '--watch'), ('-u', target, '--watch'))
        check(supported, 'A bridge uses nonstandard options. Stop it safely before installing.')
        watchers.append(identity)
    check(len(watchers) <= 1, 'More than one bridge watcher is running. Nothing installed.')
    return watchers


def stop_idle_watcher(root, proc, identity):
    current = process_identity(proc, identity[0])
    if current is None:
        return
    check(current == identity, 'The bridge process changed. Nothing installed; run this installer again.')
    # The caller holds the bridge's own work lock, so no creation/report pass can be active.
    try:
        os.kill(identity[0], signal.SIGTERM)
    except ProcessLookupError:
        return
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        current = process_identity(proc, identity[0])
        if current is None or current != identity:
            return
        time.sleep(0.1)
    raise OpenProjectsUpdateError('The idle watcher did not stop. Nothing installed.')


def launch_watcher(root, proc, python, flock):
    if bridge_processes(root, proc):
        return
    log_path = root / 'panelstock-requests.log'
    check(not log_path.is_symlink(), 'Unexpected bridge log type. The updated script is installed; restart its scheduled task.')
    descriptor = os.open(log_path, os.O_WRONLY | os.O_APPEND | os.O_CREAT
                         | getattr(os, 'O_NOFOLLOW', 0), 0o600)
    try:
        os.fchmod(descriptor, 0o600)
        with os.fdopen(descriptor, 'ab') as stream:
            subprocess.Popen([str(flock), '-n', str(root / 'panelstock-requests-watch.lock'),
                              str(python), '-u', str(root / 'nexvia_requests.py'), '--watch'],
                             stdin=subprocess.DEVNULL, stdout=stream, stderr=subprocess.STDOUT,
                             close_fds=True, start_new_session=True, umask=0o077)
    except OSError:
        raise OpenProjectsUpdateError('The script is installed but the watcher could not start. Run its scheduled task.') from None
    deadline = time.monotonic() + 4
    while time.monotonic() < deadline:
        if bridge_processes(root, proc):
            return
        time.sleep(0.1)
    raise OpenProjectsUpdateError('The script is installed; check or run the existing bridge scheduled task.')


def source_read(path, message):
    try:
        descriptor = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
        with os.fdopen(descriptor, "rb") as stream:
            info = os.fstat(stream.fileno())
            check(stat.S_ISREG(info.st_mode) and info.st_nlink == 1, message)
            data = stream.read(MAX_SCRIPT_BYTES + 1)
        check(len(data) <= MAX_SCRIPT_BYTES, message)
        return data, stat.S_IMODE(info.st_mode)
    except OSError:
        raise OpenProjectsUpdateError(message) from None


def read_config(path):
    raw = private_read(path, MAX_CONFIG_BYTES, "The private bridge configuration is unavailable or invalid.")
    try:
        config = json.loads(raw)
        check(isinstance(config, dict)
              and all(type(config.get(key)) is bool for key in ("enabled", "creationEnabled"))
              and all(key not in config or type(config[key]) is bool
                      for key in ("documentEnabled", "quoteEnabled")),
              "The private bridge configuration is invalid.")
        return raw, config
    except (ValueError, TypeError):
        raise OpenProjectsUpdateError("The private bridge configuration is invalid.") from None


def decoded_payload():
    try:
        check(isinstance(BUNDLE_BASE64, str) and bool(BUNDLE_BASE64)
              and len(BUNDLE_BASE64) <= MAX_BUNDLE_BYTES * 2,
              "This source template has no release bundle. Nothing installed.")
        raw = base64.b64decode(BUNDLE_BASE64, validate=True)
        check(len(raw) <= MAX_BUNDLE_BYTES, "Installer bundle exceeds its size limit.")
        bundle = json.loads(raw)
        check(isinstance(bundle, dict) and set(bundle) == FILES,
              "Installer bundle has unexpected files. Nothing installed.")
        files = {}
        for name, entry in bundle.items():
            check(isinstance(entry, dict) and set(entry) == {"sha256", "contentBase64"}
                  and isinstance(entry["sha256"], str)
                  and re.fullmatch(r"[a-f0-9]{64}", entry["sha256"]),
                  "Installer manifest is invalid. Nothing installed.")
            data = base64.b64decode(entry["contentBase64"], validate=True)
            check(0 < len(data) <= MAX_SCRIPT_BYTES
                  and hashlib.sha256(data).hexdigest() == entry["sha256"],
                  "Installer checksum mismatch. Nothing installed.")
            compile(data, name, "exec")
            files[name] = data
        return files
    except OpenProjectsUpdateError:
        raise
    except (ValueError, TypeError, KeyError, SyntaxError):
        raise OpenProjectsUpdateError("Installer content is invalid. Nothing installed.") from None


def expected_release(files, originals):
    expected = dict(originals)
    for name, data in files.items():
        expected[name] = (data, originals[name][1] if originals[name] is not None else 0o644)
    return expected


def protected_state(root):
    """Fingerprint every local request/journal entry without reading PDF bytes.

    The work lock prevents bridge mutations. Device/inode, mode, size and both
    nanosecond timestamps detect concurrent rewrites, additions and removals.
    Cache import preflight is read-only and may not change these trees at all.
    """
    result = {}
    for name in ("nexvia-requests", "panelstock-request-journal"):
        base = root / name
        if not base.exists() and not base.is_symlink():
            result[name] = None
            continue
        pending = [base]
        while pending:
            path = pending.pop()
            info = path.lstat()
            check(stat.S_ISDIR(info.st_mode) or stat.S_ISREG(info.st_mode),
                  "A request or journal entry is unavailable or unsafe.")
            result[str(path.relative_to(root))] = (info.st_dev, info.st_ino, info.st_mode,
                                                   info.st_size, info.st_mtime_ns,
                                                   info.st_ctime_ns)
            check(len(result) <= 100000, "The local request history exceeds the update inspection limit.")
            if stat.S_ISDIR(info.st_mode):
                pending.extend(path.iterdir())
    return result


def file_snapshot(path, *, maximum=MAX_CACHE_BYTES, private=False):
    try:
        descriptor = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
    except FileNotFoundError:
        check(not path.is_symlink(), "An update path is unsafe. Nothing installed.")
        return None
    except OSError:
        raise OpenProjectsUpdateError("An update path is unavailable or unsafe. Nothing installed.") from None
    try:
        with os.fdopen(descriptor, "rb") as stream:
            info = os.fstat(stream.fileno())
            check(stat.S_ISREG(info.st_mode) and info.st_nlink == 1
                  and (not private or not info.st_mode & 0o077),
                  "An update path is unavailable or unsafe. Nothing installed.")
            raw = stream.read(maximum + 1)
        check(len(raw) <= maximum, "An update file exceeds its size bound. Nothing installed.")
        return raw, stat.S_IMODE(info.st_mode)
    except OSError:
        raise OpenProjectsUpdateError("An update path could not be read. Nothing installed.") from None


def module_snapshot(root):
    names = {path.name for path in root.glob("nexvia_*.py")} | FILES
    check(len(names) <= 256, "The module directory exceeds its inspection bound.")
    result, total = {}, 0
    for name in sorted(names):
        item = file_snapshot(root / name, maximum=MAX_SCRIPT_BYTES)
        result[name] = item
        total += len(item[0]) if item else 0
        check(total <= MAX_MODULE_BYTES, "The module directory exceeds its inspection bound.")
    return result


def cache_snapshot(root):
    return {name:file_snapshot(root / name) for name in (CACHE_NAME, STATE_NAME)}


def json_object(raw, message):
    try:
        value = json.loads(raw)
        check(isinstance(value, dict), message)
        return value
    except (ValueError, TypeError):
        raise OpenProjectsUpdateError(message) from None


def validate_rows(value):
    check(isinstance(value, list) and len(value) <= 5000, "Filtered project rows are invalid.")
    rows = {}
    for row in value:
        check(isinstance(row, dict) and set(row) == {"projectPageId", "name"}
              and type(row["projectPageId"]) is int and 0 < row["projectPageId"] <= 9007199254740991
              and isinstance(row["name"], str) and 0 < len(row["name"].encode("utf-16-le")) // 2 <= 160
              and row["name"] == " ".join(row["name"].split())
              and not re.search(r"[\x00-\x1f\x7f]", row["name"])
              and row["projectPageId"] not in rows, "Filtered project rows are invalid.")
        rows[row["projectPageId"]] = row
    return rows


def validate_snapshot(value, existing, now):
    check(isinstance(value, dict), "The filtered project snapshot is invalid.")
    historical = validate_rows(value.get("projects"))
    selected = validate_rows(value.get("openProjects"))
    previous = validate_rows(existing.get("projects"))
    check(set(previous) <= set(historical)
          and all(identifier in selected or historical[identifier] == row for identifier,row in previous.items())
          and all(historical.get(identifier) == row for identifier,row in selected.items()),
          "The filtered snapshot changed historical project identities.")
    scope = value.get("openProjectScope")
    check(isinstance(scope, dict) and set(scope) == {"version", "source", "statusField", "excludedStatus", "includedStatuses", "complete", "verifiedAt"}
          and type(scope.get("version")) is int and scope["version"] == 1
          and scope.get("source") == "/staff/projects" and scope.get("statusField") == "form[status][]"
          and scope.get("excludedStatus") == "7" and scope.get("complete") is True,
          "The filtered project scope is unsupported.")
    states = scope.get("includedStatuses")
    check(isinstance(states, list) and 0 < len(states) <= 25
          and all(isinstance(item, str) and re.fullmatch(r"(?:0|[1-9][0-9]{0,15})", item) for item in states)
          and len(states) == len(set(states)) and "7" not in states,
          "The filtered project status set is unsupported.")
    try:
        stamp = datetime.fromisoformat(scope["verifiedAt"].replace("Z", "+00:00"))
        check(stamp.tzinfo is not None and abs(stamp.timestamp() - now) <= 1,
              "The filtered project snapshot is not fresh.")
    except (TypeError, ValueError, AttributeError, OverflowError):
        raise OpenProjectsUpdateError("The filtered project snapshot is not fresh.") from None
    allowed = {"projects", "openProjects", "openProjectScope", "refreshedAt", "refreshSource", "snapshotCompleteness"}
    check(all(value.get(key) == item for key,item in existing.items() if key not in allowed)
          and set(value) <= set(existing) | allowed,
          "The filtered project snapshot changed unrelated cache fields.")
    raw = canonical(value)
    check(len(raw) <= MAX_CACHE_BYTES, "The filtered project snapshot exceeds its size bound.")
    return value


def private_directory(path):
    created = False
    try:
        os.mkdir(path, 0o700)
        created = True
    except FileExistsError:
        pass
    except OSError:
        raise OpenProjectsUpdateError("The private update backup could not be created.") from None
    try:
        descriptor = os.open(path, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        try:
            info = os.fstat(descriptor)
            check(stat.S_ISDIR(info.st_mode) and info.st_uid == os.geteuid(),
                  "The update backup ownership or type is unsafe.")
            if created:
                os.fchmod(descriptor, 0o700)
            check(stat.S_IMODE(os.fstat(descriptor).st_mode) == 0o700,
                  "The existing update backup must be private.")
            os.fsync(descriptor)
        finally:
            os.close(descriptor)
    except OSError:
        raise OpenProjectsUpdateError("The update backup is unavailable or unsafe.") from None


def failure_messages(source):
    """Only fixed messages from reviewed code may leave the native child."""
    messages = set()
    for node in ast.walk(ast.parse(source)):
        if not isinstance(node, ast.Call) or not isinstance(node.func, ast.Name):
            continue
        position = 1 if node.func.id == "require" else 0 if node.func.id == "ProjectRefreshError" else None
        if position is not None and len(node.args) > position:
            value = node.args[position]
            if isinstance(value, ast.Constant) and isinstance(value.value, str) and 0 < len(value.value) <= 240:
                messages.add(value.value)
    return sorted(messages)


GUARD_CODE = r'''
import re
from urllib.parse import parse_qsl, urlsplit
def search_post_allowed(url, data):
    try:
        if url not in {'https://lennox.nexvia.com.au/staff/projects','https://lennox.nexvia.com.au/staff/projects/'}:
            return False
        if isinstance(data,bytes):data=data.decode('utf-8')
        if not isinstance(data,str) or len(data)>65536:return False
        pairs=parse_qsl(data,keep_blank_values=True,strict_parsing=True,max_num_fields=64,errors='strict')
        states=[value for key,value in pairs if key=='form[status][]']
        if not states or len(states)>25 or len(states)!=len(set(states)) or '7' in states or not all(re.fullmatch(r'(?:0|[1-9][0-9]{0,15})',value) for value in states):return False
        if [value for key,value in pairs if key=='form[name]'] != ['']:return False
        modes=[value for key,value in pairs if key=='form[mode]']
        if len(modes)!=1 or len(modes[0])>80:return False
        for key,value in pairs:
            if key in {'form[name]','form[mode]','form[status][]'}:continue
            if not re.fullmatch(r'[A-Za-z_][A-Za-z0-9_\[\].-]{0,79}',key) or not re.search(r'csrf|token|nonce',key,re.I) or len(value)>4096:return False
        return True
    except (ValueError,TypeError,UnicodeError):return False
def native_read_allowed(url,method):
    try:
        parsed=urlsplit(url)
        if method not in {'GET','HEAD','OPTIONS'} or parsed.scheme!='https' or parsed.fragment:return False
        if parsed.hostname!='lennox.nexvia.com.au':return bool(re.search(r'\.(?:js|css|png|jpe?g|svg|gif|webp|ico|woff2?|ttf|otf)$',parsed.path,re.I))
        if parsed.netloc!='lennox.nexvia.com.au':return False
        if re.search(r'(?:^|[/_.-])(?:upload|security|delete|remove|save|create|add|modify|close|reopen|approve|send|email|print|logout|reset|archive|activate|deactivate|lock|unlock|move|copy|duplicate|restore|confirm|resend|update|submit)(?:[/_.-]|$)',parsed.path,re.I):return False
        return True
    except (ValueError,TypeError):return False
'''
_guard = {}
exec(compile(GUARD_CODE, "open_project_read_guards.py", "exec"), _guard)
search_post_allowed = _guard["search_post_allowed"]
native_read_allowed = _guard["native_read_allowed"]


CANDIDATE_CHECK = GUARD_CODE + r'''
import base64
from contextlib import ExitStack
import hashlib
import importlib
import json
import os
from pathlib import Path
import stat
import sys
import types
from unittest.mock import patch
def blocked(*args,**kwargs):raise RuntimeError('Read-only project capture')
def guarded_route(original):
    def register(page,pattern,handler,**kwargs):
        def guarded(route):
            request=route.request
            allowed=search_post_allowed(request.url,request.post_data) if request.method=='POST' else native_read_allowed(request.url,request.method)
            return handler(route) if allowed else route.abort()
        return original(page,pattern,guarded,**kwargs)
    return register
def guarded_post(original):
    def post(owner,url,**kwargs):
        data=kwargs.get('data')
        if data is None and isinstance(kwargs.get('form'),dict):
            from urllib.parse import urlencode
            data=urlencode(kwargs['form'],doseq=True)
        if not search_post_allowed(url,data):return blocked()
        return original(owner,url,**kwargs)
    return post
stage='imports'
try:
    payload=json.loads(sys.stdin.buffer.read(16777217))
    root=Path(sys.argv[1]);fd=int(sys.argv[2]);info=os.fstat(fd)
    lock=(root/'panelstock-request-journal/.bridge.lock').stat()
    assert stat.S_ISREG(info.st_mode) and stat.S_IMODE(info.st_mode)==0o600 and info.st_nlink==1
    assert (info.st_dev,info.st_ino)==(lock.st_dev,lock.st_ino)
    sys.dont_write_bytecode=True;sys.path.insert(0,str(root))
    modules={}
    for name in ('nexvia_projects','nexvia_requests'):
        raw=base64.b64decode(payload['sources'][name],validate=True)
        assert hashlib.sha256(raw).hexdigest()==payload['sourceSha256'][name]
        module=types.ModuleType(name);module.__file__=str(root/(name+'.py'));sys.modules[name]=module
        exec(compile(raw,module.__file__,'exec'),module.__dict__);modules[name]=module
    projects=modules['nexvia_projects'];bridge=modules['nexvia_requests']
    stage='contracts'
    assert projects.REFRESH_SECONDS==86400 and projects.RETRY_SECONDS==900
    assert bridge.SNAPSHOT_REFRESH_SECONDS==86400 and bridge.REFERENCE_CACHE_VERSION==1
    assert bridge.WATCH_IDLE_SECONDS==2
    creator=importlib.import_module('nexvia_create')
    from playwright.sync_api import Page,Locator,FileChooser,APIRequestContext
    with ExitStack() as guards:
        for module,names in ((creator,('prepare','submit','main','save')),
                             (bridge,('run_once','handle_work','invoke_creator','invoke_preparer','post_api','process_document','service_quote_receipts')),
                             (projects,('atomic_json',))):
            for name in names:
                if hasattr(module,name):guards.enter_context(patch.object(module,name,blocked))
        guards.enter_context(patch.object(Page,'route',guarded_route(Page.route)))
        guards.enter_context(patch.object(APIRequestContext,'post',guarded_post(APIRequestContext.post)))
        for owner,name in ((Page,'set_input_files'),(Locator,'set_input_files'),(FileChooser,'set_files'),
                           (APIRequestContext,'put'),(APIRequestContext,'patch'),(APIRequestContext,'delete'),(APIRequestContext,'fetch')):
            if hasattr(owner,name):guards.enter_context(patch.object(owner,name,blocked))
        stage='capture';capture=projects.fetch_projects()
        stage='snapshot';snapshot=projects.build_open_snapshot(payload['existing'],capture,payload['now'])
        stage='projection'
        def staged_read(path,*args,**kwargs):
            assert Path(path)==root/'nexvia-projects.json'
            return snapshot
        with patch.object(bridge,'read_json',staged_read):selected=bridge.load_projects(root/'nexvia-projects.json')
        assert selected==snapshot['openProjects']
    print(json.dumps({'format':'nexvia-open-project-capture','version':1,'ok':True,
                      'snapshot':snapshot,'projectCount':len(selected),'sourceSha256':payload['sourceSha256']},ensure_ascii=True,separators=(',',':')))
except Exception as error:
    reason=str(error) if type(error).__name__=='ProjectRefreshError' and str(error) in locals().get('payload',{}).get('failureMessages',[]) else None
    print(json.dumps({'format':'nexvia-open-project-capture','version':1,'ok':False,'stage':stage,'reason':reason},separators=(',',':')))
'''


def candidate_capture(root, python, files, existing, now, *, bridge_lock_fd):
    sources = {name[:-3]:base64.b64encode(raw).decode() for name,raw in files.items()}
    hashes = {name[:-3]:hashlib.sha256(raw).hexdigest() for name,raw in files.items()}
    payload = {"sources":sources, "sourceSha256":hashes, "existing":existing, "now":now,
               "failureMessages":failure_messages(files["nexvia_projects.py"])}
    environment = dict(os.environ)
    for name in ("DEBUG", "PWDEBUG", "DEBUG_FILE"):
        environment.pop(name, None)
    try:
        result = subprocess.run([str(python), "-I", "-B", "-c", CANDIDATE_CHECK, str(root), str(bridge_lock_fd)],
                                input=canonical(payload), stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                pass_fds=(bridge_lock_fd,), timeout=210, check=False, env=environment)
        check(result.returncode == 0 and len(result.stdout) <= MAX_CACHE_BYTES + 16384,
              "Fresh project capture stopped safely. Nothing installed.")
        value = json_object(result.stdout, "Fresh project capture returned invalid metadata. Nothing installed.")
        if value.get("ok") is not True:
            stage = value.get("stage")
            check(stage in {"imports", "contracts", "capture", "snapshot", "projection"},
                  "Fresh project capture stopped safely. Nothing installed.")
            reason = value.get("reason")
            check(reason is None or reason in payload["failureMessages"],
                  "Fresh project capture returned invalid metadata. Nothing installed.")
            message = "Fresh open-project check failed at " + stage
            if reason:
                message += " (" + reason + ")"
            raise OpenProjectsUpdateError(message + ". Nothing installed.")
        check(set(value) == {"format", "version", "ok", "snapshot", "projectCount", "sourceSha256"}
              and value["format"] == "nexvia-open-project-capture" and type(value["version"]) is int and value["version"] == 1
              and value["sourceSha256"] == hashes and type(value["projectCount"]) is int,
              "Fresh project capture returned invalid metadata. Nothing installed.")
        snapshot = validate_snapshot(value["snapshot"], existing, now)
        check(value["projectCount"] == len(snapshot["openProjects"]), "Fresh project counts do not match. Nothing installed.")
        return snapshot
    except OpenProjectsUpdateError:
        raise
    except (OSError, ValueError, TypeError, subprocess.SubprocessError):
        raise OpenProjectsUpdateError("Fresh project capture stopped safely. Nothing installed.") from None


CONTRACT_CHECK = r'''
import importlib,json,os,stat,sys
from pathlib import Path
root=Path(sys.argv[1]);fd=int(sys.argv[2]);info=os.fstat(fd);lock=(root/'panelstock-request-journal/.bridge.lock').stat()
assert stat.S_ISREG(info.st_mode) and stat.S_IMODE(info.st_mode)==0o600 and (info.st_dev,info.st_ino)==(lock.st_dev,lock.st_ino)
sys.dont_write_bytecode=True;sys.path.insert(0,str(root))
p=importlib.import_module('nexvia_projects');b=importlib.import_module('nexvia_requests')
expected=json.loads(sys.stdin.buffer.read(8388609))
assert p.REFRESH_SECONDS==86400 and p.RETRY_SECONDS==900 and b.SNAPSHOT_REFRESH_SECONDS==86400 and b.WATCH_IDLE_SECONDS==2
assert b.load_projects(root/'nexvia-projects.json')==expected
print(json.dumps({'contractsVerified':True,'version':1}))
'''


def module_contracts(root, python, snapshot, *, bridge_lock_fd):
    try:
        result = subprocess.run([str(python), "-I", "-B", "-c", CONTRACT_CHECK, str(root), str(bridge_lock_fd)],
                                input=canonical(snapshot["openProjects"]), stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                pass_fds=(bridge_lock_fd,), timeout=30, check=False)
        return result.returncode == 0 and len(result.stdout) <= 4096 and json.loads(result.stdout) == {"contractsVerified":True, "version":1}
    except (OSError, ValueError, TypeError, subprocess.SubprocessError):
        return False


def daily_state(original, now):
    value = {} if original is None else json_object(original[0], "The saved project refresh state is invalid.")
    return {**value, "version":1, "lastAttemptAt":now, "lastSuccessAt":now,
            "nextAttemptAt":now + 86400, "lastAttemptSucceeded":True, "warning":None}


def check_unchanged(root, originals, cache, config_raw, evidence):
    check(module_snapshot(root) == originals, "Installed code changed during the open-project check. Nothing installed.")
    check(cache_snapshot(root) == cache, "The project cache changed during the open-project check. Nothing installed.")
    check(read_config(root / "panelstock-requests.json")[0] == config_raw,
          "Bridge configuration changed during the open-project check. Nothing installed.")
    check(protected_state(root) == evidence, "Original request evidence changed during the open-project check.")


def install(root=Path("/config"), proc=Path("/proc"), *, launch=None, checker=None, native_checker=None, now=None):
    root, proc = Path(root), Path(proc)
    check(root.is_dir() and not root.is_symlink(), "The configuration directory is unavailable or unsafe.")
    files = decoded_payload()
    python, flock = root / "nexvia-tools/bin/python", Path("/usr/bin/flock")
    check(os.access(python, os.X_OK) and os.access(flock, os.X_OK), "The existing Python or flock command is unavailable.")
    journal = root / "panelstock-request-journal"
    check(journal.is_dir() and not journal.is_symlink(), "The existing bridge journal is unavailable or unsafe.")
    now = time.time() if now is None else now
    check(type(now) in {int, float} and 0 <= now < 10**12, "The update clock is invalid.")
    launch = launch_watcher if launch is None else launch
    checker = module_contracts if checker is None else checker
    native_checker = candidate_capture if native_checker is None else native_checker
    stopped, was_running, failure, originals, config_raw, cache, evidence = False, False, None, None, None, None, None
    changed, written, snapshot, verified = [], {}, None, False
    try:
        with lock_file(journal / ".bridge.lock", "The bridge is handling work. Let it finish, then run this installer again.") as bridge_lock_fd:
            with lock_file(root / "nexvia-project-refresh.lock", "A project refresh is running. Let it finish, then run this installer again."):
                originals, cache = module_snapshot(root), cache_snapshot(root)
                check(cache[CACHE_NAME] is not None, "The original project directory is unavailable. Nothing installed.")
                prior = all(originals.get(name) is not None and hashlib.sha256(originals[name][0]).hexdigest() == checksum for name,checksum in PRIOR_SHA256.items())
                patched = all(originals.get(name) is not None and originals[name][0] == files[name] for name in FILES)
                check(prior or patched, "The two installed project modules have local changes or a different version. Nothing installed.")
                config_raw, _ = read_config(root / "panelstock-requests.json")
                existing = json_object(cache[CACHE_NAME][0], "The original project directory is invalid.")
                evidence = protected_state(root)
                watchers = bridge_processes(root, proc)
                was_running = bool(watchers)
                # No watcher/module/cache publication occurs until the fresh
                # candidate capture and in-memory bridge projection both pass.
                snapshot = native_checker(root, python, files, existing, now, bridge_lock_fd=bridge_lock_fd)
                validate_snapshot(snapshot, existing, now)
                check_unchanged(root, originals, cache, config_raw, evidence)
                state = daily_state(cache[STATE_NAME], now)
                staged = {name:(raw, originals[name][1]) for name,raw in files.items()}
                staged[CACHE_NAME] = (canonical(snapshot) + b"\n", cache[CACHE_NAME][1])
                staged[STATE_NAME] = (canonical(state) + b"\n", cache[STATE_NAME][1] if cache[STATE_NAME] else 0o600)
                if watchers:
                    stopped = True
                    stop_idle_watcher(root, proc, watchers[0])
                with lock_file(root / "panelstock-requests-watch.lock", "A watcher restarted during the update. Nothing installed.", 3):
                    check(not bridge_processes(root, proc), "A watcher restarted during the update. Nothing installed.")
                    check_unchanged(root, originals, cache, config_raw, evidence)
                    backup = root / BACKUP_NAME
                    private_directory(backup)
                    if prior:
                        for name in sorted(FILES):backup_once(backup / name, originals[name][0])
                        backup_once(backup / "panelstock-requests.json", config_raw)
                        for name,item in cache.items():
                            backup_once(backup / name, item[0] if item else b"null\n")
                        backup_once(backup / "original-modes.json", canonical({**{name:originals[name][1] for name in FILES}, **{name:item[1] if item else None for name,item in cache.items()}}))
                    try:
                        for name,(raw,mode) in staged.items():
                            original = originals[name] if name in FILES else cache[name]
                            if original is not None and original == (raw,mode):continue
                            changed.append(name)
                            written[name] = (raw,mode)
                            atomic_write(root / name, raw, mode)
                        verified = checker(root, python, snapshot, bridge_lock_fd=bridge_lock_fd) is True
                        check(verified, "Open-project module contracts could not be verified. Original files were restored.")
                        expected_modules = expected_release(files, originals)
                        check(module_snapshot(root) == expected_modules, "Installed code changed during the update.")
                        check(cache_snapshot(root) == {name:staged[name] for name in cache}, "Project cache publication did not match its verified snapshot.")
                        check(read_config(root / "panelstock-requests.json")[0] == config_raw, "Bridge configuration changed during installation.")
                        check(protected_state(root) == evidence, "Existing request evidence changed during installation.")
                    except Exception:
                        try:
                            for name in reversed(changed):
                                path = root / name
                                old = originals[name] if name in FILES else cache[name]
                                current = file_snapshot(path, maximum=MAX_SCRIPT_BYTES if name in FILES else MAX_CACHE_BYTES)
                                check(current in (old,written[name]), "An update file changed during restoration.")
                                if old is None:
                                    path.unlink(missing_ok=True)
                                else:
                                    atomic_write(path, old[0], old[1])
                            check_unchanged(root, originals, cache, config_raw, evidence)
                        except Exception:
                            raise RollbackError("Open-project restoration needs review. Keep the bridge scheduled task disabled and report this message before restarting it.") from None
                        raise
    except Exception as error:
        failure = error
    if failure:
        if stopped and was_running and not isinstance(failure, RollbackError):
            try:
                check_unchanged(root, originals, cache, config_raw, evidence)
                launch(root, proc, python, flock)
            except Exception:
                raise RollbackError("The original bridge files need review before restarting its scheduled task.") from None
        if isinstance(failure, OpenProjectsUpdateError):raise failure
        raise OpenProjectsUpdateError("Open-project installation stopped safely. Original files were retained.") from None
    launch(root, proc, python, flock)
    return {"updated":bool(changed), "contractsVerified":verified, "nativeVerified":True,
            "projectCount":len(snapshot["openProjects"])}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.parse_args(argv)
    try:
        result = install()
    except OpenProjectsUpdateError as error:
        raise SystemExit(str(error)) from None
    except Exception:
        raise SystemExit("Open-project update stopped safely. No project or PO was changed.") from None
    print("Open-project update installed. Existing bridge watcher is running.")
    print("Native project filter: verified; Closed status 7 is excluded.")
    print("Selectable projects:", result["projectCount"])
    print("Module contracts:", "verified" if result["contractsVerified"] else "not verified")
    print("Projects continue to refresh daily. Historical project names and existing requests were preserved.")
    print("No project or PO was created or changed; no file was uploaded or emailed.")


if __name__ == "__main__":
    main()

