"""Fresh-capture, preservation and rollback boundaries for the targeted update."""
import base64
import copy
from datetime import datetime, timezone
import fcntl
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from urllib.parse import urlencode

import build_open_projects_installer as builder
import build_open_projects_v2_installer as builder_v2
import install_nexvia_open_projects_update as installer


NOW = 1800000000


def bundle(files):
    payload = {name:{"sha256":hashlib.sha256(raw).hexdigest(),
                     "contentBase64":base64.b64encode(raw).decode()}
               for name,raw in files.items()}
    return base64.b64encode(json.dumps(payload).encode()).decode()


def scoped(existing, now=NOW, selected=None):
    value = copy.deepcopy(existing)
    value["openProjects"] = copy.deepcopy(selected if selected is not None else [existing["projects"][1]])
    value["openProjectScope"] = {
        "version":1, "source":"/staff/projects", "statusField":"form[status][]",
        "excludedStatus":"7", "includedStatuses":["1","2","3","4","5","6","9"],
        "complete":True, "verifiedAt":datetime.fromtimestamp(now, timezone.utc).isoformat(),
    }
    return value


class Fixture:
    def __init__(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.proc = self.root / "proc"
        self.proc.mkdir()
        self.old = {name:("# Original " + name + "\n").encode() for name in installer.FILES}
        self.new = {name:("# Reviewed filtered " + name + "\n").encode() for name in installer.FILES}
        for name,raw in self.old.items():
            (self.root / name).write_bytes(raw)
            (self.root / name).chmod(0o755 if name == "nexvia_requests.py" else 0o644)
        self.other_modules = {"nexvia_quote_attachment.py":b"# Installed V7 quote runtime\n",
                              "nexvia_quote_registration.py":b"# Installed V7 registration\n",
                              "nexvia_generated_callback.py":b"# Installed generated helper\n",
                              "nexvia_session_keeper.py":b"# Installed auth keeper\n"}
        for name,raw in self.other_modules.items():
            (self.root / name).write_bytes(raw)
        tools = self.root / "nexvia-tools/bin"
        tools.mkdir(parents=True)
        (tools / "python").symlink_to("/usr/bin/python3")
        self.config = self.root / "panelstock-requests.json"
        self.config.write_bytes(b'{"enabled":true,"creationEnabled":true,"documentEnabled":true,"quoteEnabled":true,"token":"PRIVATE_TOKEN","workerId":"worker","unchanged":{"value":1}}')
        self.config.chmod(0o600)
        self.initial_cache = {"projects":[{"projectPageId":60,"name":"Historical closed project"},
                                          {"projectPageId":61,"name":"Current project"}],
                              "unchangedMetadata":{"value":1}}
        self.cache = self.root / installer.CACHE_NAME
        self.cache.write_bytes(json.dumps(self.initial_cache, indent=2).encode())
        self.cache.chmod(0o600)
        self.state = self.root / installer.STATE_NAME
        self.state.write_bytes(b'{"version":1,"lastSuccessAt":1,"nextAttemptAt":2,"warning":"old","extra":"preserve"}')
        self.state.chmod(0o600)
        self.journal = self.root / "panelstock-request-journal"
        self.journal.mkdir(mode=0o700)
        (self.journal / ".bridge.lock").touch(mode=0o600)
        for directory in (self.journal, self.journal / "documents", self.journal / "quotes",
                          self.journal / "reconciliations", self.root / "nexvia-requests/request-id"):
            directory.mkdir(parents=True, exist_ok=True, mode=0o700)
            (directory / "existing.json").write_bytes(b"PRIVATE ORIGINAL EVIDENCE")
            (directory / "existing.json").chmod(0o600)
        self.session = self.root / "nexvia-session"
        self.session.mkdir(mode=0o700)
        (self.session / "credentials.json").write_bytes(b"PRIVATE AUTH CREDENTIALS")
        (self.session / "credentials.json").chmod(0o600)
        self.events = []
        self.native_calls = 0
        self.check_calls = 0
        self.launch_calls = 0

    def evidence(self):
        return {str(path.relative_to(self.root)):path.read_bytes()
                for base in (self.journal, self.root / "nexvia-requests", self.session)
                for path in base.rglob("*") if path.is_file()}

    def native(self, root, python, files, existing, now, *, bridge_lock_fd):
        self.events.append("native")
        self.native_calls += 1
        self.assert_locks(bridge_lock_fd)
        return scoped(existing, now)

    def assert_locks(self, inherited):
        os.fstat(inherited)
        for path in (self.journal / ".bridge.lock", self.root / "nexvia-project-refresh.lock"):
            descriptor = os.open(path, os.O_RDONLY)
            try:
                try:
                    fcntl.flock(descriptor, fcntl.LOCK_EX | fcntl.LOCK_NB)
                except BlockingIOError:
                    pass
                else:
                    raise AssertionError("Existing work lock was not held")
            finally:
                os.close(descriptor)

    def checker(self, root, python, snapshot, *, bridge_lock_fd):
        self.events.append("contracts")
        self.check_calls += 1
        self.assert_locks(bridge_lock_fd)
        assert json.loads(self.cache.read_text()) == snapshot
        assert all((self.root / name).read_bytes() == raw for name,raw in self.new.items())
        return True

    def launch(self, *args):
        self.events.append("launch")
        self.launch_calls += 1

    def watcher(self, name="nexvia_requests.py", pid=9001):
        directory = self.proc / str(pid)
        directory.mkdir()
        args = [str(self.root / "nexvia-tools/bin/python"), "-u", str(self.root / name), "--watch"]
        (directory / "cmdline").write_bytes(b"\0".join(part.encode() for part in args) + b"\0")
        (directory / "stat").write_text(str(pid) + " (python fixture) S " + "0 " * 18 + "1234 0")

    def stop(self, root, proc, identity):
        self.events.append("stop")
        directory = self.proc / str(identity[0])
        for path in directory.iterdir():
            path.unlink()
        directory.rmdir()

    def run(self, **kwargs):
        return installer.install(self.root, self.proc, **{
            "launch":self.launch, "checker":self.checker, "native_checker":self.native,
            "now":NOW, **kwargs,
        })


class OpenProjectsInstallerTests(unittest.TestCase):
    def setUp(self):
        self.f = Fixture()
        self.addCleanup(self.f.temp.cleanup)
        self.addCleanup(patch.stopall)
        patch.object(installer, "BUNDLE_BASE64", bundle(self.f.new)).start()
        patch.object(installer, "PRIOR_SHA256", {name:hashlib.sha256(raw).hexdigest() for name,raw in self.f.old.items()}).start()

    def assert_original(self):
        for name,raw in self.f.old.items():
            self.assertEqual((self.f.root / name).read_bytes(), raw)

    def test_success_publishes_only_verified_choices_and_preserves_history_config_auth_and_evidence(self):
        evidence, config = self.f.evidence(), self.f.config.read_bytes()
        result = self.f.run()
        self.assertTrue(result["contractsVerified"])
        self.assertTrue(result["nativeVerified"])
        self.assertEqual(result["projectCount"], 1)
        saved = json.loads(self.f.cache.read_text())
        self.assertEqual(saved["projects"], self.f.initial_cache["projects"])
        self.assertEqual(saved["openProjects"], [self.f.initial_cache["projects"][1]])
        self.assertEqual(saved["unchangedMetadata"], self.f.initial_cache["unchangedMetadata"])
        state = json.loads(self.f.state.read_text())
        self.assertEqual(state["nextAttemptAt"], NOW + 86400)
        self.assertEqual(state["lastSuccessAt"], NOW)
        self.assertIsNone(state["warning"])
        self.assertEqual(state["extra"], "preserve")
        self.assertEqual(self.f.evidence(), evidence)
        self.assertEqual(self.f.config.read_bytes(), config)
        for name,raw in self.f.other_modules.items():
            self.assertEqual((self.f.root / name).read_bytes(), raw)
        backup = self.f.root / installer.BACKUP_NAME
        self.assertEqual(backup.stat().st_mode & 0o777, 0o700)
        self.assertEqual((backup / installer.CACHE_NAME).read_bytes(), json.dumps(self.f.initial_cache, indent=2).encode())
        self.assertEqual((backup / "panelstock-requests.json").read_bytes(), config)
        self.assertEqual(self.f.events, ["native", "contracts", "launch"])

    def test_candidate_capture_precedes_watcher_stop_and_any_publication(self):
        self.f.watcher()
        native = self.f.native
        def before(*args, **kwargs):
            self.assert_original()
            self.assertTrue((self.f.proc / "9001").exists())
            self.assertEqual(json.loads(self.f.cache.read_text()), self.f.initial_cache)
            self.assertFalse((self.f.root / installer.BACKUP_NAME).exists())
            return native(*args, **kwargs)
        with patch.object(installer, "stop_idle_watcher", self.f.stop):
            self.f.run(native_checker=before)
        self.assertEqual(self.f.events, ["native", "stop", "contracts", "launch"])

    def test_failed_native_capture_leaves_original_watcher_cache_and_modules_untouched(self):
        self.f.watcher()
        cache, state = self.f.cache.read_bytes(), self.f.state.read_bytes()
        def fail(*args, **kwargs):
            raise installer.OpenProjectsUpdateError("Fresh capture failed. Nothing installed.")
        with patch.object(installer, "stop_idle_watcher", side_effect=AssertionError("Watcher stopped too early")):
            with self.assertRaisesRegex(installer.OpenProjectsUpdateError, "Fresh capture failed"):
                self.f.run(native_checker=fail)
        self.assert_original()
        self.assertEqual(self.f.cache.read_bytes(), cache)
        self.assertEqual(self.f.state.read_bytes(), state)
        self.assertTrue((self.f.proc / "9001").exists())
        self.assertFalse((self.f.root / installer.BACKUP_NAME).exists())
        self.assertEqual(self.f.launch_calls, 0)

    def test_incomplete_closed_or_stale_capture_never_stops_the_watcher(self):
        self.f.watcher()
        variants = [lambda s:s["openProjectScope"].update(complete=False),
                    lambda s:s["openProjectScope"].update(includedStatuses=["1","7"]),
                    lambda s:s["openProjectScope"].update(verifiedAt="2020-01-01T00:00:00+00:00"),
                    lambda s:s.update(openProjects=[{"projectPageId":999,"name":"Unknown"}])]
        for mutate in variants:
            def native(root, python, files, existing, now, **kwargs):
                value = scoped(existing, now)
                mutate(value)
                return value
            with self.subTest(mutate=mutate), self.assertRaises(installer.OpenProjectsUpdateError):
                self.f.run(native_checker=native)
            self.assert_original()
            self.assertTrue((self.f.proc / "9001").exists())
        self.assertEqual(self.f.launch_calls, 0)

    def test_valid_complete_empty_selection_can_replace_the_choices(self):
        def native(root, python, files, existing, now, **kwargs):
            return scoped(existing, now, [])
        result = self.f.run(native_checker=native)
        self.assertEqual(result["projectCount"], 0)
        self.assertEqual(json.loads(self.f.cache.read_text())["projects"], self.f.initial_cache["projects"])
        self.assertEqual(json.loads(self.f.cache.read_text())["openProjects"], [])

    def test_work_and_project_refresh_busy_locks_block_capture_and_install(self):
        for relative in ("panelstock-request-journal/.bridge.lock", "nexvia-project-refresh.lock"):
            with self.subTest(lock=relative):
                path = self.f.root / relative
                descriptor = os.open(path, os.O_RDWR | os.O_CREAT, 0o600)
                try:
                    fcntl.flock(descriptor, fcntl.LOCK_EX | fcntl.LOCK_NB)
                    with self.assertRaises(installer.OpenProjectsUpdateError):
                        self.f.run()
                finally:
                    os.close(descriptor)
                self.assert_original()
        self.assertEqual(self.f.native_calls, 0)
        self.assertEqual(self.f.launch_calls, 0)

    def test_hardlinked_work_refresh_and_watch_locks_do_not_chmod_the_linked_file(self):
        original = self.f.root / "original-shared-file"
        original.write_bytes(b"Original unrelated contents")
        original.chmod(0o644)
        for relative in ("panelstock-request-journal/.bridge.lock", "nexvia-project-refresh.lock",
                         "panelstock-requests-watch.lock"):
            target = self.f.root / relative
            target.unlink(missing_ok=True)
            target.hardlink_to(original)
            with self.subTest(lock=relative), self.assertRaises(installer.OpenProjectsUpdateError):
                with installer.lock_file(target, "Unexpected linked lock"):
                    self.fail("The linked lock must be rejected before entering the work section")
            self.assertEqual(original.stat().st_mode & 0o777, 0o644)
            self.assertEqual(original.read_bytes(), b"Original unrelated contents")
            target.unlink()

    def test_source_cache_config_or_request_drift_during_capture_is_not_published(self):
        for target in (self.f.root / "nexvia_quote_attachment.py", self.f.cache, self.f.config,
                       self.f.journal / "existing.json"):
            original = target.read_bytes()
            def native(root, python, files, existing, now, **kwargs):
                value = scoped(existing, now)
                target.write_bytes(original + b"\n")
                return value
            with self.subTest(target=target.name), self.assertRaises(installer.OpenProjectsUpdateError):
                self.f.run(native_checker=native)
            self.assert_original()
            self.assertEqual(target.read_bytes(), original + b"\n")
            target.write_bytes(original)
        self.assertEqual(self.f.launch_calls, 0)

    def test_contract_failure_restores_modules_cache_state_and_restarts_only_prior_watcher(self):
        self.f.watcher()
        cache, state, evidence = self.f.cache.read_bytes(), self.f.state.read_bytes(), self.f.evidence()
        with patch.object(installer, "stop_idle_watcher", self.f.stop):
            with self.assertRaisesRegex(installer.OpenProjectsUpdateError, "contracts"):
                self.f.run(checker=lambda *args, **kwargs:False)
        self.assert_original()
        self.assertEqual(self.f.cache.read_bytes(), cache)
        self.assertEqual(self.f.state.read_bytes(), state)
        self.assertEqual(self.f.evidence(), evidence)
        self.assertEqual(self.f.launch_calls, 1)

    def test_rollback_removes_a_new_refresh_state_when_original_was_absent(self):
        self.f.state.unlink()
        cache = self.f.cache.read_bytes()
        with self.assertRaises(installer.OpenProjectsUpdateError):
            self.f.run(checker=lambda *args, **kwargs:False)
        self.assert_original()
        self.assertEqual(self.f.cache.read_bytes(), cache)
        self.assertFalse(self.f.state.exists())
        self.assertEqual(self.f.launch_calls, 0)

    def test_partial_atomic_publication_failure_restores_earlier_replacements(self):
        real = installer.atomic_write
        failed = False
        def write(path, data, mode):
            nonlocal failed
            if path.name == installer.CACHE_NAME and not failed:
                failed = True
                raise OSError("Synthetic publish failure")
            return real(path, data, mode)
        cache = self.f.cache.read_bytes()
        with patch.object(installer, "atomic_write", write):
            with self.assertRaises(installer.OpenProjectsUpdateError):
                self.f.run()
        self.assertTrue(failed)
        self.assert_original()
        self.assertEqual(self.f.cache.read_bytes(), cache)

    def test_unexpected_dependency_change_is_never_overwritten_or_restarted(self):
        self.f.watcher()
        quote = self.f.root / "nexvia_quote_attachment.py"
        def checker(*args, **kwargs):
            quote.write_bytes(b"# Concurrent unknown code\n")
            return True
        with patch.object(installer, "stop_idle_watcher", self.f.stop):
            with self.assertRaises(installer.RollbackError):
                self.f.run(checker=checker)
        self.assert_original()
        self.assertEqual(quote.read_bytes(), b"# Concurrent unknown code\n")
        self.assertEqual(self.f.launch_calls, 0)

    def test_exact_release_rerun_refreshes_choices_without_overwriting_original_backup(self):
        self.f.run()
        backup = self.f.root / installer.BACKUP_NAME
        originals = {p.name:p.read_bytes() for p in backup.iterdir() if p.is_file()}
        self.f.run(now=NOW + 10)
        self.assertEqual({p.name:p.read_bytes() for p in backup.iterdir() if p.is_file()}, originals)
        self.assertEqual(json.loads(self.f.state.read_text())["nextAttemptAt"], NOW + 10 + 86400)
        self.assertEqual(self.f.native_calls, 2)
        self.assertEqual(self.f.check_calls, 2)

    def test_different_or_mixed_target_modules_stop_before_native_capture(self):
        for value in (b"# Local modification\n", self.f.new["nexvia_projects.py"]):
            (self.f.root / "nexvia_projects.py").write_bytes(value)
            with self.assertRaisesRegex(installer.OpenProjectsUpdateError, "different version"):
                self.f.run()
            self.assertEqual(self.f.native_calls, 0)
        self.assertEqual(self.f.launch_calls, 0)

    def test_module_and_cache_symlinks_are_rejected_without_reading_the_target(self):
        for path in (self.f.root / "nexvia_projects.py", self.f.cache):
            raw = path.read_bytes()
            path.unlink()
            path.symlink_to(self.f.config)
            with self.subTest(path=path.name), self.assertRaises(installer.OpenProjectsUpdateError):
                self.f.run()
            self.assertTrue(path.is_symlink())
            path.unlink()
            path.write_bytes(raw)
            path.chmod(0o600)

    def test_active_creation_is_never_stopped(self):
        self.f.watcher("nexvia_create.py")
        with self.assertRaisesRegex(installer.OpenProjectsUpdateError, "creation process"):
            self.f.run()
        self.assertEqual(self.f.native_calls, 0)
        self.assertEqual(self.f.launch_calls, 0)
        self.assertTrue((self.f.proc / "9001").exists())

    def test_auth_watcher_is_preserved_while_only_idle_business_watcher_is_stopped(self):
        self.f.watcher()
        self.f.watcher("nexvia_session_keeper.py", pid=9002)
        original_auth = (self.f.proc / "9002/cmdline").read_bytes()
        with patch.object(installer, "stop_idle_watcher", self.f.stop):
            self.f.run()
        self.assertEqual((self.f.proc / "9002/cmdline").read_bytes(), original_auth)
        self.assertFalse((self.f.proc / "9001").exists())
        self.assertEqual(self.f.events, ["native", "stop", "contracts", "launch"])

    def test_nonstandard_business_watcher_is_rejected_before_capture(self):
        self.f.watcher()
        command = self.f.proc / "9001/cmdline"
        original = command.read_bytes()
        command.write_bytes(original.replace(b"--watch\0", b"--watch\0--unsafe-option\0"))
        with self.assertRaisesRegex(installer.OpenProjectsUpdateError, "nonstandard"):
            self.f.run()
        self.assertEqual(self.f.native_calls, 0)
        self.assertEqual(self.f.launch_calls, 0)
        self.assertEqual(command.read_bytes(), original.replace(b"--watch\0", b"--watch\0--unsafe-option\0"))

    def test_bundle_must_have_only_exact_modules_matching_their_hashes(self):
        valid = installer.decoded_payload()
        self.assertEqual(valid, self.f.new)
        wrong = {**self.f.new, "nexvia_create.py":b"# Unapproved creator\n"}
        with patch.object(installer, "BUNDLE_BASE64", bundle(wrong)):
            with self.assertRaisesRegex(installer.OpenProjectsUpdateError, "unexpected files"):
                installer.decoded_payload()
        decoded = json.loads(base64.b64decode(bundle(self.f.new)))
        decoded["nexvia_projects.py"]["contentBase64"] = base64.b64encode(b"# Tampered\n").decode()
        with patch.object(installer, "BUNDLE_BASE64", base64.b64encode(json.dumps(decoded).encode()).decode()):
            with self.assertRaisesRegex(installer.OpenProjectsUpdateError, "checksum"):
                installer.decoded_payload()

    def test_candidate_child_result_is_bound_to_reviewed_sources_and_count(self):
        snapshot = scoped(self.f.initial_cache)
        response = {"format":"nexvia-open-project-capture", "version":1, "ok":True,
                    "snapshot":snapshot, "projectCount":1,
                    "sourceSha256":{name[:-3]:hashlib.sha256(raw).hexdigest()
                                    for name,raw in self.f.new.items()}}
        def run(*args, **kwargs):
            self.f.assert_locks(kwargs["pass_fds"][0])
            self.assertEqual(kwargs["stderr"], subprocess.DEVNULL)
            self.assertNotIn("DEBUG", kwargs["env"])
            self.assertNotIn("PWDEBUG", kwargs["env"])
            self.assertNotIn("DEBUG_FILE", kwargs["env"])
            self.assertEqual(args[0][1:3], ["-I", "-B"])
            sent = json.loads(kwargs["input"])
            self.assertEqual(sent["sourceSha256"], response["sourceSha256"])
            return SimpleNamespace(returncode=0, stdout=json.dumps(response).encode())
        with patch.dict(os.environ, {"DEBUG":"PRIVATE_DEBUG", "PWDEBUG":"1", "DEBUG_FILE":"private.log"}), \
             patch.object(installer.subprocess, "run", run):
            self.f.run(native_checker=installer.candidate_capture)
        for mutate in (lambda value:value.update(projectCount=2),
                       lambda value:value["sourceSha256"].update(nexvia_projects="wrong source")):
            bad = copy.deepcopy(response)
            mutate(bad)
            with self.subTest(value=bad["projectCount"]), \
                 patch.object(installer.subprocess, "run", return_value=SimpleNamespace(returncode=0, stdout=json.dumps(bad).encode())):
                with self.assertRaises(installer.OpenProjectsUpdateError):
                    self.f.run(native_checker=installer.candidate_capture)

    def test_candidate_failure_reports_only_reviewed_fixed_source_messages(self):
        files = {**self.f.new, "nexvia_projects.py":b"def fail():\n    raise ProjectRefreshError('Native Search needs inspection.')\n"}
        known = {"format":"nexvia-open-project-capture", "version":1, "ok":False,
                 "stage":"capture", "reason":"Native Search needs inspection."}
        descriptor = os.open(self.f.journal / ".bridge.lock", os.O_RDONLY)
        self.addCleanup(os.close, descriptor)
        with patch.object(installer.subprocess, "run", return_value=SimpleNamespace(returncode=0, stdout=json.dumps(known).encode())):
            with self.assertRaisesRegex(installer.OpenProjectsUpdateError, "Native Search needs inspection"):
                installer.candidate_capture(self.f.root, Path("/usr/bin/python3"), files,
                                            self.f.initial_cache, NOW, bridge_lock_fd=descriptor)
        known["reason"] = "PRIVATE_NATIVE_PAGE_OR_TOKEN"
        with patch.object(installer.subprocess, "run", return_value=SimpleNamespace(returncode=0, stdout=json.dumps(known).encode())):
            with self.assertRaises(installer.OpenProjectsUpdateError) as raised:
                installer.candidate_capture(self.f.root, Path("/usr/bin/python3"), files,
                                            self.f.initial_cache, NOW, bridge_lock_fd=descriptor)
        self.assertNotIn("PRIVATE_NATIVE", str(raised.exception))

    def test_candidate_timeout_retains_watcher_and_does_not_expose_native_output(self):
        self.f.watcher()
        original_cache = self.f.cache.read_bytes()
        timeout = subprocess.TimeoutExpired("python", 1, output=b"PRIVATE_NATIVE_TOKEN", stderr=b"PRIVATE_NATIVE_LINK")
        with patch.object(installer.subprocess, "run", side_effect=timeout), \
             patch.object(installer, "stop_idle_watcher", side_effect=AssertionError("Capture did not complete")):
            with self.assertRaises(installer.OpenProjectsUpdateError) as raised:
                self.f.run(native_checker=installer.candidate_capture)
        self.assertNotIn("PRIVATE_NATIVE", str(raised.exception))
        self.assert_original()
        self.assertEqual(self.f.cache.read_bytes(), original_cache)
        self.assertTrue((self.f.proc / "9001").exists())
        self.assertEqual(self.f.launch_calls, 0)


class NativeSearchGuardTests(unittest.TestCase):
    def body(self, states=("1","2"), **extras):
        return urlencode([("form[name]", ""), ("form[mode]", "cards"),
                          *[("form[status][]", value) for value in states], *extras.items()])

    def test_native_search_is_bound_to_exact_post_endpoint_and_nonclosed_statuses(self):
        target = "https://lennox.nexvia.com.au/staff/projects"
        self.assertTrue(installer.search_post_allowed(target, self.body()))
        self.assertTrue(installer.search_post_allowed(target + "/", self.body(**{"form[_token]":"PRIVATE_CSRF"})))
        for url in (target + "?action=save", target.replace("https:", "http:"),
                    target.replace("lennox.nexvia.com.au", "other.invalid"), target + "/delete"):
            self.assertFalse(installer.search_post_allowed(url, self.body()))
        for states in ((), ("7",), ("1","7"), ("1","1"), ("false",), ("-1",)):
            self.assertFalse(installer.search_post_allowed(target, self.body(states)))
        for extras in ({"form[action]":"save"}, {"file":"PRIVATE_PDF"}, {"form[name]":"Changed project"}):
            self.assertFalse(installer.search_post_allowed(target, self.body(**extras)))

    def test_read_guard_blocks_native_business_mutations_and_nonread_methods(self):
        base = "https://lennox.nexvia.com.au"
        for path in ("/staff/project-close/40", "/staff/project/40/modify", "/staff/upload/details/99",
                     "/upload/security", "/staff/project-purchase-order-add/40"):
            self.assertFalse(installer.native_read_allowed(base + path, "GET"))
        self.assertFalse(installer.native_read_allowed(base + "/staff/projects", "POST"))
        self.assertTrue(installer.native_read_allowed(base + "/staff/projects", "GET"))


class OpenProjectsBuilderTests(unittest.TestCase):
    def test_frozen_archive_payload_and_installer_replay_match_reviewed_runtime(self):
        archive = Path(builder.__file__).resolve().parent / builder.ARCHIVE
        raw = archive.read_bytes()
        checksum = "d35b78fa69d2293b8364c0477c7c9605ee9042ff85e3a0da6caf5e4479147885"
        self.assertEqual(hashlib.sha256(raw).hexdigest(), checksum)
        self.assertEqual(builder.ARCHIVE_SHA256, checksum)
        namespace = {"__name__":"reviewed_open_projects_release"}
        exec(compile(raw, str(archive), "exec"), namespace)
        files = namespace["decoded_payload"]()
        expected = {"nexvia_projects.py":"4550d2ba7701e92628bb155f205d5cc268f777261ad8dd7ec2ec1378c63d4936",
                    "nexvia_requests.py":"f0448a8b12d5490e6612cafa3992989e196c786aa7e24ee6c5c59d3061e0d1ab"}
        self.assertEqual(set(files), set(expected))
        self.assertEqual({name:hashlib.sha256(data).hexdigest() for name,data in files.items()}, expected)
        fixture = Fixture()
        self.addCleanup(fixture.temp.cleanup)
        fixture.new = files
        namespace["PRIOR_SHA256"] = {name:hashlib.sha256(data).hexdigest() for name,data in fixture.old.items()}
        result = namespace["install"](fixture.root, fixture.proc, native_checker=fixture.native,
                                      checker=fixture.checker, launch=fixture.launch, now=NOW)
        self.assertTrue(result["nativeVerified"])
        self.assertTrue(result["contractsVerified"])
        self.assertEqual(json.loads(fixture.cache.read_text())["openProjects"], [fixture.initial_cache["projects"][1]])
        self.assertEqual(fixture.events, ["native", "contracts", "launch"])

    def test_default_builder_copies_frozen_archive_and_rejects_tampering_before_publication(self):
        archive = Path(builder.__file__).resolve().parent / builder.ARCHIVE
        original = archive.read_bytes()
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "release.py"
            with patch.object(builder, "TEMPLATE", "unavailable-template.py"):
                result = builder.build(output)
            self.assertEqual(output.read_bytes(), original)
            self.assertEqual(result, (builder.ARCHIVE_SHA256, len(original)))
            output.write_bytes(b"Previous untouched output")
            read_bytes = Path.read_bytes
            def tampered(path):
                data = read_bytes(path)
                return data + b"\n# Tampered archived installer\n" if path == archive else data
            with patch.object(Path, "read_bytes", tampered):
                with self.assertRaisesRegex(ValueError, "immutable open-project installer changed"):
                    builder.build(output)
            self.assertEqual(output.read_bytes(), b"Previous untouched output")
            self.assertEqual(archive.read_bytes(), original)

    def test_explicit_source_build_is_deterministic_and_preserves_reviewed_archives(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            template = '''import base64,json,hashlib
BUNDLE_BASE64 = ""
FILES = {"nexvia_projects.py", "nexvia_requests.py"}
def decoded_payload():
    return {name:base64.b64decode(row['contentBase64']) for name,row in json.loads(base64.b64decode(BUNDLE_BASE64)).items()}
'''
            (root / builder.TEMPLATE).write_text(template)
            files = {name:("# Fixture " + name + "\n").encode() for name in builder.FILES}
            for name,raw in files.items():
                (root / name).write_bytes(raw)
            releases = root / "releases"
            releases.mkdir()
            archive = releases / "reviewed.py"
            archive.write_bytes(b"# Existing reviewed archive\n")
            alias = root / "alias.py"
            alias.hardlink_to(archive)
            output = root / "out.py"
            first = builder.build(output, source_root=root)
            raw = output.read_bytes()
            self.assertEqual(builder.build(output, source_root=root), first)
            namespace = {"__name__":"fixture_release"}
            exec(compile(raw, str(output), "exec"), namespace)
            self.assertEqual(namespace["decoded_payload"](), files)
            for path in (archive, alias):
                with self.assertRaisesRegex(ValueError, "reviewed installer archive"):
                    builder.build(path, source_root=root)
            symlink = root / "symlink.py"
            symlink.symlink_to(output)
            with self.assertRaisesRegex(ValueError, "symlink"):
                builder.build(symlink, source_root=root)
            self.assertEqual(archive.read_bytes(), b"# Existing reviewed archive\n")


class OpenProjectsV2BuilderTests(unittest.TestCase):
    def test_frozen_v2_archive_payload_and_replay_match_reviewed_modifiers_update(self):
        archive = Path(builder_v2.__file__).resolve().parent / builder_v2.ARCHIVE
        raw = archive.read_bytes()
        checksum = "001e23471ec946fbc452644338e9e2b469471b2046382c828eb1b83318afa33a"
        self.assertEqual(hashlib.sha256(raw).hexdigest(), checksum)
        self.assertEqual(builder_v2.ARCHIVE_SHA256, checksum)
        namespace = {"__name__":"reviewed_open_projects_v2_release"}
        exec(compile(raw, str(archive), "exec"), namespace)
        self.assertEqual(namespace["BACKUP_NAME"], "nexvia-backup-before-open-projects-update-v2")
        self.assertEqual(namespace["PRIOR_SHA256"], {
            "nexvia_projects.py":"10c95c70087170736f6b62e1ace64833837fe337a8252687430e8dc5c85944ee",
            "nexvia_requests.py":"4af6b0426bec06640e0530354ab8bd384c9ce944e91fba349e2b430c01a83be7"})
        files = namespace["decoded_payload"]()
        expected = {"nexvia_projects.py":"38d65d7c297c61f850bd0ab2181f46e2fea836e1101bc75f22bdca702d7e676b",
                    "nexvia_requests.py":"f0448a8b12d5490e6612cafa3992989e196c786aa7e24ee6c5c59d3061e0d1ab"}
        self.assertEqual(set(files), set(expected))
        self.assertEqual({name:hashlib.sha256(data).hexdigest() for name,data in files.items()}, expected)
        fixture = Fixture()
        self.addCleanup(fixture.temp.cleanup)
        fixture.new = files
        original_evidence, original_config = fixture.evidence(), fixture.config.read_bytes()
        namespace["PRIOR_SHA256"] = {name:hashlib.sha256(data).hexdigest() for name,data in fixture.old.items()}
        result = namespace["install"](fixture.root, fixture.proc, native_checker=fixture.native,
                                      checker=fixture.checker, launch=fixture.launch, now=NOW)
        self.assertTrue(result["nativeVerified"])
        self.assertTrue(result["contractsVerified"])
        self.assertEqual(json.loads(fixture.cache.read_text())["openProjects"], [fixture.initial_cache["projects"][1]])
        self.assertEqual(fixture.events, ["native", "contracts", "launch"])
        self.assertEqual(fixture.evidence(), original_evidence)
        self.assertEqual(fixture.config.read_bytes(), original_config)
        self.assertTrue((fixture.root / "nexvia-backup-before-open-projects-update-v2").is_dir())
        self.assertFalse((fixture.root / "nexvia-backup-before-open-projects-update-v1").exists())
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "frozen-v2-replay.py"
            self.assertEqual(builder_v2.build(output), (checksum, len(raw)))
            self.assertEqual(output.read_bytes(), raw)

    def source_fixture(self, root):
        template = '''import base64,json
BUNDLE_BASE64 = ""
FILES = {"nexvia_projects.py", "nexvia_requests.py"}
BACKUP_NAME = "nexvia-backup-before-open-projects-update-v2"
def decoded_payload():
    return {name:base64.b64decode(row['contentBase64']) for name,row in json.loads(base64.b64decode(BUNDLE_BASE64)).items()}
'''
        (root / builder_v2.TEMPLATE).write_text(template)
        files = {name:("# V2 fixture " + name + "\n").encode() for name in builder_v2.FILES}
        for name,raw in files.items():
            (root / name).write_bytes(raw)
        (root / "nexvia_session_keeper.py").write_bytes(b"# Existing private auth keeper\n")
        (root / "nexvia_quote_registration.py").write_bytes(b"# Existing reviewed quote runtime\n")
        releases = root / "releases"
        releases.mkdir()
        (releases / "install_nexvia_open_projects_update_v1.py").write_bytes(b"# Immutable original V1\n")
        return files

    def test_v2_explicit_source_build_uses_current_modules_without_replaying_v1(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            files = self.source_fixture(root)
            original_v1 = (root / builder.ARCHIVE).read_bytes()
            output = root / "generated-v2.py"
            first = builder_v2.build(output, source_root=root)
            self.assertEqual(builder_v2.build(output, source_root=root), first)
            namespace = {"__name__":"synthetic_generated_v2"}
            exec(compile(output.read_bytes(), str(output), "exec"), namespace)
            self.assertEqual(namespace["decoded_payload"](), files)
            self.assertEqual(namespace["BACKUP_NAME"], "nexvia-backup-before-open-projects-update-v2")
            self.assertEqual((root / builder.ARCHIVE).read_bytes(), original_v1)
            self.assertEqual((root / "nexvia_session_keeper.py").read_bytes(), b"# Existing private auth keeper\n")
            self.assertEqual((root / "nexvia_quote_registration.py").read_bytes(), b"# Existing reviewed quote runtime\n")

    def test_v2_pinned_default_replays_only_its_archive_and_rejects_tampering(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            self.source_fixture(root)
            archive = root / builder_v2.ARCHIVE
            original = b"# Synthetic frozen V2\n"
            archive.write_bytes(original)
            checksum = hashlib.sha256(original).hexdigest()
            output = root / "replayed-v2.py"
            with patch.object(builder_v2, "__file__", str(root / "build_open_projects_v2_installer.py")), \
                 patch.object(builder_v2, "ARCHIVE_SHA256", checksum):
                self.assertEqual(builder_v2.build(output), (checksum, len(original)))
                self.assertEqual(output.read_bytes(), original)
                output.write_bytes(b"Retain previous destination")
                archive.write_bytes(original + b"# Unexpected archive edit\n")
                with self.assertRaisesRegex(ValueError, "immutable V2 open-project installer changed"):
                    builder_v2.build(output)
                self.assertEqual(output.read_bytes(), b"Retain previous destination")
            self.assertEqual((root / builder.ARCHIVE).read_bytes(), b"# Immutable original V1\n")

    def test_v2_builder_cannot_overwrite_v1_v2_archives_or_their_aliases(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            self.source_fixture(root)
            archive_v1, archive_v2 = root / builder.ARCHIVE, root / builder_v2.ARCHIVE
            archive_v2.write_bytes(b"# Immutable reviewed V2\n")
            originals = {path:path.read_bytes() for path in (archive_v1, archive_v2)}
            aliases = []
            for index,path in enumerate(originals):
                alias = root / ("archive-alias-" + str(index) + ".py")
                alias.hardlink_to(path)
                aliases.append(alias)
            for output in (*originals, *aliases):
                with self.subTest(path=output.name), self.assertRaisesRegex(ValueError, "reviewed installer archive"):
                    builder_v2.build(output, source_root=root)
            for path,original in originals.items():
                self.assertEqual(path.read_bytes(), original)


if __name__ == "__main__":
    unittest.main()
