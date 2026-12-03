import importlib.util
import copy
from contextlib import contextmanager
import json
from pathlib import Path
import shutil
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from urllib.parse import urlencode
try:
    from playwright.sync_api import sync_playwright
except ImportError:
    sync_playwright = None
CHROMIUM = shutil.which("chromium")


spec = importlib.util.spec_from_file_location("nexvia_projects", Path(__file__).with_name("nexvia_projects.py"))
projects = importlib.util.module_from_spec(spec)
spec.loader.exec_module(projects)


def link(identifier, name):
    return f'<a href="/staff/project/{identifier}/modify">{name}</a>'


def search_state(selected=None, empty=False):
    options = [{"value": "", "label": "Choose statuses", "disabled": False},
               {"value": "all", "label": "All statuses", "disabled": False}]
    options += [{"value": value, "label": "Closed" if value == "7" else "Status " + value,
                 "disabled": False} for value in ("1", "2", "4", "5", "3", "6", "9", "7")]
    return {"method": "post", "action": projects.ORIGIN + projects.INDEX_PATH,
            "target": "", "enctype": "application/x-www-form-urlencoded", "multiple": True,
            "options": options, "selected": [] if selected is None else selected,
            "nameCount": 1, "nameType": "text", "nameValue": "", "modeCount": 1,
            "modeType": "SELECT", "modeValue": "cards", "modeOptions": ["cards", "list"],
            "fields": [["form[name]", ""], ["form[mode]", "cards"], ["csrfToken", "PRIVATE-CSRF"]]
                + [[projects.STATUS_FIELD, item] for item in (selected or [])],
            "controls": [{"name": "form[name]", "type": "text"},
                         {"name": "form[mode]", "type": "select-one"},
                         {"name": "csrfToken", "type": "hidden"}], "emptyResult": empty}


STATUSES = ["1", "2", "3", "4", "5", "6", "9"]
NATIVE_STATUS_OPTIONS = [("my projects", "My Projects only"), ("exported", "Exported only"),
                         ("1", "Pending"), ("2", "In Production"), ("4", "Site Commenced"),
                         ("5", "Handover"), ("3", "Completed"), ("6", "Check Final Costs"),
                         ("9", "On Hold"), ("7", "Closed")]


def observed_search_state(selected=None):
    state = search_state(selected)
    state["options"] = [{"value": value, "label": label, "disabled": False}
                        for value, label in NATIVE_STATUS_OPTIONS]
    return state


def scoped_capture(rows=None):
    return {"projects": [{"projectPageId": 60, "name": "Open project"}] if rows is None else rows,
            "complete": True, "source": projects.INDEX_PATH, "statusField": projects.STATUS_FIELD,
            "excludedStatus": "7", "includedStatuses": list(STATUSES), "pageCount": 1, "bounded": False}


class OpenProjectScopeTests(unittest.TestCase):
    def test_exact_native_form_selects_every_individual_status_except_closed(self):
        state = search_state()
        state["nameValue"] = "Previous project search"
        state["fields"][0][1] = state["nameValue"]
        plan = projects.native_search_plan(state)
        self.assertEqual(plan["statuses"], STATUSES)
        self.assertEqual(plan["fields"], [("form[name]", ""), ("form[mode]", "cards"),
                                          ("csrfToken", "PRIVATE-CSRF")]
                         + [(projects.STATUS_FIELD, value) for value in STATUSES])
        self.assertEqual(plan["mode"], "cards")

    def test_observed_scope_modifiers_are_never_selected_or_sent(self):
        state = observed_search_state(["my projects", "exported", "7", "2"])
        plan = projects.native_search_plan(state)
        self.assertEqual(plan["statuses"], STATUSES)
        self.assertEqual([value for key, value in plan["fields"] if key == projects.STATUS_FIELD], STATUSES)
        self.assertFalse(projects.matches_search_request(SimpleNamespace(method="POST", url=plan["action"],
            post_data=urlencode([tuple(pair) for pair in state["fields"]])), plan))
        state["options"][0]["label"] = "  My   Projects only\n"
        self.assertEqual(projects.native_search_plan(state)["statuses"], STATUSES)

    def test_unknown_scope_modifiers_or_changed_source_pairs_are_rejected(self):
        for value, label in (("my projects", "My Projects"), ("exported", "All projects"),
                             ("exported", "My Projects only"), ("mine", "My Projects only"),
                             ("EXPORTED", "Exported only"), ("exported ", "Exported only")):
            state = observed_search_state()
            state["options"][0] = {"value": value, "label": label, "disabled": False}
            with self.subTest(value=value, label=label), self.assertRaisesRegex(
                    projects.ProjectRefreshError, "status identity changed"):
                projects.native_search_plan(state)

    def test_filtered_scope_rejects_any_retained_native_modifier(self):
        self.assertEqual(projects.verify_filtered_state(observed_search_state(STATUSES), STATUSES, "cards")["statuses"], STATUSES)
        for modifier in ("my projects", "exported"):
            for selected in (STATUSES + [modifier], STATUSES[:-1] + [modifier]):
                with self.subTest(modifier=modifier, selected=selected), self.assertRaisesRegex(
                        projects.ProjectRefreshError, "filter was not retained"):
                    projects.verify_filtered_state(observed_search_state(selected), STATUSES, "cards")

    def test_changed_native_form_or_status_mapping_is_rejected(self):
        mutations = [
            lambda s: s.update(method="get"), lambda s: s.update(action="https://other.invalid/staff/projects"),
            lambda s: s.update(action=projects.ORIGIN + "/staff/project/40/close"),
            lambda s: s.update(target="_blank"), lambda s: s.update(multiple=False),
            lambda s: s["options"][-1].update(value="8"),
            lambda s: s["options"][-1].update(label="Archived"),
            lambda s: s["options"][2].update(value="07"),
            lambda s: s["options"].append(dict(s["options"][2])),
            lambda s: s["fields"].append(["form[delete]", "1"]),
            lambda s: s["fields"][1].__setitem__(1, "different-mode"),
            lambda s: s["fields"].append(["passwordToken", "PRIVATE"]),
            lambda s: (s["fields"].append(["delete_token", "1"]), s["controls"].append({"name": "delete_token", "type": "hidden"})),
            lambda s: s["fields"].append(["csrfToken", "DUPLICATE"]),
        ]
        for mutate in mutations:
            with self.subTest(mutation=mutate):
                state = search_state(); mutate(state)
                with self.assertRaises(projects.ProjectRefreshError): projects.native_search_plan(state)

    def test_only_the_exact_source_bound_search_post_body_is_permitted(self):
        plan = projects.native_search_plan(search_state())
        def request(pairs=None, method="POST", url=None):
            return SimpleNamespace(method=method, url=url or plan["action"],
                                   post_data=urlencode(plan["fields"] if pairs is None else pairs))
        self.assertTrue(projects.matches_search_request(request(), plan))
        self.assertTrue(projects.matches_search_request(request(list(reversed(plan["fields"]))), plan))
        for changed in (request(method="GET"), request(url=plan["action"] + "?action=close"),
                        request(plan["fields"] + [(projects.STATUS_FIELD, "7")]),
                        request(plan["fields"] + [(projects.STATUS_FIELD, "1")]),
                        request(plan["fields"] + [("form[delete]", "1")]),
                        request([(k, "CHANGED" if k == "csrfToken" else v) for k, v in plan["fields"]])):
            self.assertFalse(projects.matches_search_request(changed, plan))
        counter = {"posts": 0}
        route = SimpleNamespace(request=request(), continue_=lambda: "allowed", abort=lambda: "blocked")
        self.assertEqual(projects.scoped_route(route, plan, counter), "allowed")
        self.assertEqual(projects.scoped_route(route, plan, counter), "blocked")
        for method, path in (("POST", "/staff/project-purchase-order-add/40"), ("GET", "/upload/security"),
                             ("GET", "/staff/upload/details/4"), ("GET", "/staff/projects?action=close"),
                             ("DELETE", "/staff/projects")):
            route.request = SimpleNamespace(method=method, url=projects.ORIGIN + path,
                                            post_data="", resource_type="xhr")
            self.assertEqual(projects.scoped_route(route, plan, counter), "blocked")

    def test_every_native_page_retains_scope_and_finite_pagination_is_completed(self):
        first = link(60, "First project") + '<a rel="next" href="?page=2">Next</a>'
        second = link(61, "Second project") + '<a rel="prev" href="/staff/projects">Previous</a>'
        pages = {projects.ORIGIN + projects.INDEX_PATH: first,
                 projects.ORIGIN + projects.INDEX_PATH + "?page=2": second}
        capture = projects.collect_open_projects(lambda url: {"html": pages[url], "state": search_state(STATUSES)}, STATUSES, "cards")
        self.assertTrue(capture["complete"])
        self.assertEqual(capture["pageCount"], 2)
        self.assertEqual({row["projectPageId"] for row in capture["projects"]}, {60, 61})
        def changed(url):
            state = search_state(STATUSES if "page=2" not in url else ["7"])
            return {"html": pages[url], "state": state}
        with self.assertRaisesRegex(projects.ProjectRefreshError, "filter was not retained"):
            projects.collect_open_projects(changed, STATUSES, "cards")

    def test_scoped_capture_ignores_closed_recent_navigation_but_follows_real_pagination(self):
        first = '<header>' + link(70, "Closed recent header") + '</header>'
        first += '<aside>' + link(71, "Closed recent sidebar") + '</aside>'
        first += '<div class="sidebar">' + link(72, "Closed old project") + '</div>'
        first += '<main><article><header>' + link(60, "Open result") + '</header></article></main>'
        first += '<nav class="pagination"><a href="?page=2">Next</a><li class="disabled"><a href="?page=99">Last</a></li></nav>'
        pages = {projects.ORIGIN + projects.INDEX_PATH: first,
                 projects.ORIGIN + projects.INDEX_PATH + "?page=2": link(61, "Second open result")}
        capture = projects.collect_open_projects(lambda url: {"html": pages[url], "state": search_state(STATUSES)}, STATUSES, "cards")
        self.assertEqual({row["projectPageId"] for row in capture["projects"]}, {60, 61})

    def test_active_unsupported_pagination_cannot_silently_truncate_a_filtered_capture(self):
        for href in ('?page=2&amp;unsupported=1', 'https://other.invalid/staff/projects?page=2', '#'):
            html = link(60,"Open result")+'<nav class="pagination"><a rel="next" href="'+href+'">Next</a></nav>'
            with self.subTest(href=href), self.assertRaises(projects.ProjectRefreshError):
                projects.collect_open_projects(lambda url:{"html":html,"state":search_state(STATUSES)},STATUSES,"cards")
        html = link(60,"Open result")+'<nav class="pagination"><li class="active"><a href="#">1</a></li><li class="disabled"><a href="#">Next</a></li></nav>'
        self.assertEqual(len(projects.collect_open_projects(lambda url:{"html":html,"state":search_state(STATUSES)},STATUSES,"cards")["projects"]),1)

    def test_bounds_infinite_or_unconfirmed_empty_results_never_become_complete(self):
        cases = ["Loading"] + [link(60, "Project") + marker for marker in (
            '<div class="infinite-scroll"></div>', '<button class="load-more">Next</button>',
            '<button data-load-more="1">Next</button>', '<button>Load more projects</button>',
            '<a href="?page=2">Show more</a>')]
        for html in cases:
            with self.assertRaises(projects.ProjectRefreshError):
                projects.collect_open_projects(lambda url: {"html": html, "state": search_state(STATUSES)}, STATUSES, "cards")
        with patch.object(projects, "MAX_PAGES", 1), self.assertRaises(projects.ProjectRefreshError):
            projects.collect_open_projects(lambda url: {"html": link(60, "Project") + '<a rel="next" href="?page=2">Next</a>',
                                                       "state": search_state(STATUSES)}, STATUSES, "cards")
        ticks = iter([0, 0, 61])
        with self.assertRaises(projects.ProjectRefreshError):
            projects.collect_open_projects(lambda url: {"html": link(60,"Project"), "state": search_state(STATUSES)},
                                           STATUSES,"cards",monotonic=lambda:next(ticks))
        capture = projects.collect_open_projects(lambda url: {"html": "No projects found", "state": search_state(STATUSES, empty=True)}, STATUSES, "cards")
        self.assertEqual(capture["projects"], [])

    @unittest.skipUnless(sync_playwright and CHROMIUM, "Local fixture requires Chromium and Playwright")
    def test_real_native_filter_post_scope_and_owned_cleanup_without_live_requests(self):
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=CHROMIUM, headless=True, args=["--no-sandbox"])
            try:
                primary = browser.new_context()
                primary.route("**/*", lambda route: route.fulfill(status=200, content_type="text/html", body="Original user tab"))
                original = primary.new_page(); original.goto(projects.ORIGIN + projects.INDEX_PATH)
                primary.add_cookies([{"name": "session", "value": "PRIVATE-USER-COOKIE", "domain": "lennox.nexvia.com.au", "path": "/"}])
                before = primary.cookies()
                posts, visits, cleanup = [], [], []
                def html(selected=None, later=False):
                    initial = selected is None
                    selected = ["my projects", "exported"] if initial else selected
                    options = ''.join('<option value="'+value+'"'+(' selected' if value in selected else '')+'>'+label+'</option>' for value, label in NATIVE_STATUS_OPTIONS)
                    return ('<form method="post" action="'+projects.ORIGIN+projects.INDEX_PATH+'">'
                        '<input name="form[name]" value="'+('PRIVATE previous search' if initial else '')+'">'
                        '<select name="form[mode]"><option value="cards">Cards</option></select>'
                        '<input type="hidden" name="csrfToken" value="PRIVATE-CSRF">'
                        '<select name="form[status][]" multiple>'+options+'</select></form>'
                        '<aside>'+link(70,"Closed old navigation")+'</aside><main>'
                        +link(61 if later else 60,"Second open" if later else "First open")+'</main>'
                        +('' if later else '<nav class="pagination"><a href="?page=2">Next</a></nav>'))
                def serve(route):
                    req = route.request; visits.append((req.method, req.url))
                    if req.method == "POST":
                        posts.append(req.post_data)
                        return route.fulfill(status=200, content_type="text/html", body=html(STATUSES))
                    self.assertEqual(req.method, "GET")
                    self.assertIn(req.url, {projects.ORIGIN+projects.INDEX_PATH, projects.ORIGIN+projects.INDEX_PATH+'?page=2'})
                    return route.fulfill(status=200, content_type="text/html", body=html(STATUSES if posts else None, later='page=2' in req.url))
                class PageProxy:
                    def __init__(self, page): self.page = page
                    def __getattr__(self, name): return getattr(self.page, name)
                    def route(self, pattern, handler):
                        self.page.route(pattern, lambda route: handler(SimpleNamespace(request=route.request,
                            continue_=lambda: serve(route), abort=lambda: route.abort())))
                @contextmanager
                def owned(actual_browser, actual_primary):
                    self.assertIs(actual_browser, browser); self.assertIs(actual_primary, primary)
                    context = browser.new_context()
                    try: yield SimpleNamespace(new_page=lambda: PageProxy(context.new_page()))
                    finally: context.close(); cleanup.append(True)
                @contextmanager
                def factory():
                    yield SimpleNamespace(chromium=SimpleNamespace(connect_over_cdp=lambda *args, **kwargs: browser))
                with patch.dict(sys.modules, {"nexvia_create": SimpleNamespace(quote_browser_context=owned)}), \
                        patch("playwright.sync_api.sync_playwright", factory):
                    capture = projects.fetch_projects()
                self.assertEqual({row['projectPageId'] for row in capture['projects']}, {60,61})
                self.assertEqual(capture['includedStatuses'], STATUSES)
                self.assertEqual(capture['pageCount'], 2)
                self.assertEqual(len(posts), 1)
                parsed = projects.parse_qsl(posts[0], keep_blank_values=True)
                self.assertEqual(dict(parsed)['form[name]'], '')
                self.assertEqual([value for key,value in parsed if key==projects.STATUS_FIELD], ['1','2','4','5','3','6','9'])
                self.assertNotIn('my projects', [value for key,value in parsed if key==projects.STATUS_FIELD])
                self.assertNotIn('exported', [value for key,value in parsed if key==projects.STATUS_FIELD])
                self.assertEqual(cleanup,[True])
                self.assertEqual(browser.contexts,[primary])
                self.assertEqual(primary.cookies(),before)
                self.assertEqual(original.content().find('Original user tab')>=0,True)
            finally: browser.close()

    def test_snapshot_replaces_choices_but_preserves_historical_names_and_allows_verified_empty(self):
        existing = {"projects": [{"projectPageId": 61, "name": "Closed old project"}], "custom": "retained"}
        saved = projects.build_open_snapshot(existing, scoped_capture(), 1000)
        self.assertEqual(saved["openProjects"], [{"projectPageId": 60, "name": "Open project"}])
        self.assertEqual({row["projectPageId"] for row in saved["projects"]}, {60, 61})
        self.assertEqual(saved["custom"], "retained")
        self.assertEqual(projects.selection_count(saved), 1)
        empty = projects.build_open_snapshot(saved, scoped_capture([]), 2000)
        self.assertEqual(empty["openProjects"], [])
        self.assertEqual({row["projectPageId"] for row in empty["projects"]}, {60, 61})
        self.assertEqual(projects.selection_count(empty), 0)

    def test_invalid_partial_or_closed_alias_scope_cannot_replace_selection(self):
        for mutate in (lambda c: c.update(complete=False), lambda c: c.update(bounded=True),
                       lambda c: c.update(excludedStatus="8"), lambda c: c.update(pageCount=0),
                       lambda c: c.update(includedStatuses=["07"]), lambda c: c.update(includedStatuses=["7"]),
                       lambda c: c.update(includedStatuses=["1", "1"])):
            with self.subTest(mutation=mutate):
                capture = scoped_capture(); mutate(capture)
                with self.assertRaises(projects.ProjectRefreshError):
                    projects.build_open_snapshot({"projects": []}, capture, 1000)


class OpenSelectionRefreshTests(unittest.TestCase):
    def test_failed_partial_and_legacy_refresh_never_renew_or_merge_into_verified_choices(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory); cache = root / "projects.json"; state = root / "state.json"
            saved = projects.build_open_snapshot({"projects": [{"projectPageId": 61, "name": "Closed history"}]}, scoped_capture(), 1000)
            cache.write_text(json.dumps(saved))
            original = cache.read_bytes()
            partial = scoped_capture(); partial["complete"] = False
            outcome = projects.refresh_if_due(cache, state, now=2000, fetcher=lambda: partial)
            self.assertEqual(outcome["status"], "retained_cache")
            self.assertEqual(cache.read_bytes(), original)
            self.assertEqual(outcome["projectCount"], 1)
            outcome = projects.refresh_if_due(cache, state, now=2001, force=True,
                fetcher=lambda: {"projects": [{"projectPageId": 60, "name": "Unverified rename"}, {"projectPageId": 62, "name": "Unknown"}], "complete": True})
            legacy = json.loads(cache.read_text())
            self.assertEqual(legacy["openProjectScope"], saved["openProjectScope"])
            self.assertEqual(legacy["openProjects"], saved["openProjects"])
            self.assertEqual(projects.selection_count(legacy), 1)
            self.assertEqual(outcome["projectCount"], 1)
            self.assertEqual(next(row for row in legacy["projects"] if row["projectPageId"] == 60)["name"], "Open project")
            outcome = projects.refresh_if_due(cache, state, now=3000, force=True, fetcher=lambda: scoped_capture([]))
            self.assertEqual(outcome["status"], "updated")
            self.assertEqual(outcome["projectCount"], 0)
            self.assertEqual(json.loads(cache.read_text())["openProjectScope"]["verifiedAt"], "1970-01-01T00:50:00+00:00")


class NativeListingTests(unittest.TestCase):
    def test_only_demonstrated_same_origin_project_links_are_selected(self):
        html = link(60, "Open Project") + link(60, " Jardin ") + link(60, "Jardin <b>Building</b>")
        html += link(61, "Project\nTwo")
        html += '<a href="https://elsewhere.example/staff/project/99/modify">External</a>'
        html += '<a href="/staff/project/62/delete">Delete</a>'
        html += '<a href="/staff/project/63/modify"> </a>'
        snapshot = projects.parse_project_page(html, projects.ORIGIN + projects.INDEX_PATH)
        self.assertEqual(snapshot["projects"], [{"projectPageId": 60, "name": "Jardin Building"},
                                                {"projectPageId": 61, "name": "Project Two"}])

    def test_native_pagination_follows_actual_safe_links_without_inventing_pages(self):
        first = link(60, "Jardin") + '''<ul class="pagination"><li><a href="?page=2">2</a></li>
        <li><a href="https://elsewhere.example/staff/projects?page=3">3</a></li>
        <li><a href="?page=3&amp;token=private">Unsafe</a></li>
        <li><a href="/staff/project-purchase-order-add/60">Other</a></li>
        <li><a aria-disabled="true" href="?page=4">Disabled</a></li></ul>
        <a href="?page=5">Ordinary listing link</a>'''
        second = link(61, "New Project") + '<a rel="previous" href="/staff/projects">Previous</a>'
        pages = {projects.ORIGIN + projects.INDEX_PATH: first,
                 projects.ORIGIN + projects.INDEX_PATH + "?page=2": second}
        visited = []
        capture = projects.collect_projects(lambda url: visited.append(url) or pages[url])
        self.assertEqual(visited, list(pages))
        self.assertEqual(len(capture["projects"]), 2)
        self.assertFalse(capture["complete"])
        self.assertFalse(capture["bounded"])

    def test_void_tags_do_not_leave_pagination_ancestry_active(self):
        html = '<nav class="pagination"><img src="next.png"><a href="?page=2">2</a></nav>'
        html += '<a href="?page=3">Unrelated</a>'
        capture = projects.parse_project_page(html, projects.ORIGIN + projects.INDEX_PATH)
        self.assertEqual(capture["pagination"], [projects.ORIGIN + projects.INDEX_PATH + "?page=2"])

    def test_cross_origin_invalid_and_unexpected_query_listing_links_are_rejected(self):
        for value in ["https://elsewhere.example/staff/projects?page=2", "//elsewhere.example/staff/projects",
                      "/staff/projects?delete=1", "/staff/projects?page=2&page=3",
                      "/staff/projects?page=two", "/staff/projects?page=2#secret",
                      "/staff/projects/login", "javascript:alert(1)"]:
            with self.subTest(value=value): self.assertIsNone(projects.listing_url(value))

    def test_page_failure_or_no_project_links_rejects_whole_capture(self):
        def read(url):
            if "page=2" in url: raise OSError("remote failure")
            return link(60, "Jardin") + '<a rel="next" href="?page=2">Next</a>'
        with self.assertRaises(OSError): projects.collect_projects(read)
        with self.assertRaises(projects.ProjectRefreshError): projects.collect_projects(lambda url: "Sign in")

    def test_page_bound_returns_unverified_snapshot(self):
        with patch.object(projects, "MAX_PAGES", 1):
            capture = projects.collect_projects(lambda url: link(60, "Jardin") + '<a rel="next" href="?page=2">Next</a>')
        self.assertTrue(capture["bounded"])
        self.assertFalse(capture["complete"])

    def test_all_page_mutation_methods_are_blocked(self):
        for method in ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"]:
            class Route:
                request = type("Request", (), {"method": method})()
                def continue_(self): self.allowed = True
                def abort(self): self.allowed = False
            route = Route(); projects.readonly_route(route)
            self.assertEqual(route.allowed, method in {"GET", "HEAD", "OPTIONS"})


class RefreshCacheTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(); self.addCleanup(temporary.cleanup)
        self.directory = Path(temporary.name)
        self.cache = self.directory / "nexvia-projects.json"
        self.state = self.directory / "nexvia-project-refresh.json"
        self.cache.write_text(json.dumps({"scope": "Original export", "extra": {"keep": True}, "projects": [
            {"projectPageId": 60, "name": "Jardin Building"}, {"projectPageId": 61, "name": "Earlier Project"}]}))

    def refresh(self, capture, **kwargs):
        return projects.refresh_if_due(self.cache, self.state, now=1000, fetcher=lambda: capture, **kwargs)

    def test_partial_capture_adds_new_projects_updates_names_and_retains_missing_ids(self):
        result = self.refresh({"projects": [{"projectPageId": 60, "name": "Jardin"},
                                            {"projectPageId": 62, "name": "New Project"}], "complete": False})
        saved = json.loads(self.cache.read_text())
        self.assertEqual(result["status"], "updated")
        self.assertEqual(result["projectCount"], 3)
        self.assertEqual({row["projectPageId"]: row["name"] for row in saved["projects"]},
                         {60: "Jardin", 61: "Earlier Project", 62: "New Project"})
        self.assertEqual(saved["extra"], {"keep": True})
        self.assertEqual(saved["scope"], "Original export")
        self.assertEqual(saved["snapshotCompleteness"], "unverified")
        self.assertEqual(self.cache.stat().st_mode & 0o777, 0o600)
        self.assertEqual(self.state.stat().st_mode & 0o777, 0o600)

    def test_only_a_proven_complete_capture_can_remove_missing_projects(self):
        result = self.refresh({"projects": [{"projectPageId": 62, "name": "New Project"}], "complete": True})
        self.assertEqual(result, {"status": "updated", "projectCount": 1, "warning": None})
        self.assertEqual(json.loads(self.cache.read_text())["snapshotCompleteness"], "complete")

    def test_network_failure_keeps_cache_unchanged_and_throttles_next_attempt(self):
        original = self.cache.read_bytes()
        def fail(): raise OSError("no connection")
        first = projects.refresh_if_due(self.cache, self.state, now=1000, fetcher=fail)
        self.assertEqual(first["status"], "retained_cache")
        self.assertEqual(self.cache.read_bytes(), original)
        early_attempts = []
        fetch = lambda: early_attempts.append(True)
        self.assertEqual(projects.RETRY_SECONDS, 15 * 60)
        due = 1000 + projects.RETRY_SECONDS
        second = projects.refresh_if_due(self.cache, self.state, now=due - 1, fetcher=fetch)
        self.assertEqual(second["status"], "retained_cache")
        self.assertEqual(early_attempts, [])
        self.assertEqual(json.loads(self.state.read_text())["nextAttemptAt"], due)
        third = projects.refresh_if_due(self.cache, self.state, now=due,
                                        fetcher=lambda: {"projects": [{"projectPageId": 62, "name": "New"}], "complete": False})
        self.assertEqual(third["status"], "updated")
        self.assertEqual(json.loads(self.state.read_text())["nextAttemptAt"], due + projects.REFRESH_SECONDS)
        fourth = projects.refresh_if_due(self.cache, self.state, now=due + projects.RETRY_SECONDS,
                                        fetcher=lambda: self.fail("Successful recovery must keep its daily interval"))
        self.assertEqual(fourth["status"], "fresh")

    def test_attempt_records_retry_backoff_before_remote_io(self):
        pending = []
        def inspect_pending():
            pending.append(json.loads(self.state.read_text()))
            raise OSError("no connection")
        result = projects.refresh_if_due(self.cache, self.state, now=1000, fetcher=inspect_pending)
        self.assertEqual(result["status"], "retained_cache")
        self.assertEqual(len(pending), 1)
        self.assertFalse(pending[0]["lastAttemptSucceeded"])
        self.assertEqual(pending[0]["nextAttemptAt"], 1000 + projects.RETRY_SECONDS)

    def test_successful_unverified_capture_is_fresh_during_interval(self):
        self.refresh({"projects": [{"projectPageId": 62, "name": "New"}], "complete": False})
        before = self.cache.read_bytes()
        self.assertEqual(projects.REFRESH_SECONDS, 24 * 60 * 60)
        result = projects.refresh_if_due(self.cache, self.state, now=1000 + projects.REFRESH_SECONDS - 1,
                                         fetcher=lambda: self.fail("Fresh cache must not refetch"))
        self.assertEqual(result["status"], "fresh")
        self.assertTrue(json.loads(self.state.read_text())["lastAttemptSucceeded"])
        self.assertIn("completeness", result["warning"])
        self.assertEqual(self.cache.read_bytes(), before)
        due = projects.refresh_if_due(self.cache, self.state, now=1000 + projects.REFRESH_SECONDS,
                                     fetcher=lambda: {"projects": [{"projectPageId": 63, "name": "Newer"}], "complete": True})
        self.assertEqual(due["status"], "updated")
        self.assertEqual(json.loads(self.cache.read_text())["projects"], [{"projectPageId": 63, "name": "Newer"}])

    def test_legacy_failed_state_is_not_misreported_as_fresh(self):
        self.state.write_text(json.dumps({"lastAttemptAt": 1000, "nextAttemptAt": 1300,
                                          "lastSuccessAt": 700, "warning": "Previous refresh failed"}))
        result = projects.refresh_if_due(self.cache, self.state, now=1100,
                                         fetcher=lambda: self.fail("Throttle must still apply"))
        self.assertEqual(result["status"], "retained_cache")
        self.assertEqual(result["warning"], "Previous refresh failed")

    def test_cli_reports_failure_with_a_retained_nonempty_cache(self):
        for status in ["retained_cache", "busy"]:
            with self.subTest(status=status), \
                 patch.object(projects, "refresh_if_due", return_value={"status":status, "projectCount":2,
                                                                        "warning":"Refresh unavailable"}), \
                 patch("sys.argv", ["nexvia_projects.py", "--refresh"]), patch("builtins.print"):
                self.assertEqual(projects.main(), 1)

    def test_empty_or_invalid_capture_never_replaces_good_cache(self):
        original = self.cache.read_bytes()
        for capture in [{"projects": [], "complete": True}, {"projects": [], "complete": False},
                        {"projects": [{"projectPageId": True, "name": "Bad"}], "complete": False},
                        {"projects": [{"projectPageId": 60, "name": "A"}, {"projectPageId": 60, "name": "B"}], "complete": False},
                        {"projects": [{"projectPageId": 60, "name": "A"}]},
                        {"projects": [{"projectPageId": 60, "name": " "}], "complete": False}]:
            with self.subTest(capture=capture):
                result = self.refresh(capture, force=True)
                self.assertEqual(result["status"], "retained_cache")
                self.assertEqual(self.cache.read_bytes(), original)

    def test_atomic_replace_failure_keeps_previous_cache_and_cleans_temporary_file(self):
        original = self.cache.read_bytes()
        replace = projects.os.replace
        def fail_cache(source, destination):
            if destination == self.cache: raise OSError("synthetic full disk")
            return replace(source, destination)
        with patch.object(projects.os, "replace", side_effect=fail_cache):
            result = self.refresh({"projects": [{"projectPageId": 62, "name": "New"}], "complete": False})
        self.assertEqual(result["status"], "retained_cache")
        self.assertEqual(self.cache.read_bytes(), original)
        self.assertEqual(list(self.directory.glob(".nexvia-projects-*")), [])

    def test_force_bypasses_the_due_time_without_changing_the_interval(self):
        self.refresh({"projects": [{"projectPageId": 62, "name": "New"}], "complete": False})
        result = self.refresh({"projects": [{"projectPageId": 63, "name": "Newer"}], "complete": False}, force=True)
        self.assertEqual(result["status"], "updated")
        self.assertEqual(result["projectCount"], 4)

    def test_symlink_cache_is_rejected_without_reading_or_replacing_target(self):
        target = self.directory / "other.json"; target.write_bytes(self.cache.read_bytes())
        self.cache.unlink(); self.cache.symlink_to(target)
        with self.assertRaises(projects.ProjectRefreshError):
            self.refresh({"projects": [{"projectPageId": 62, "name": "New"}], "complete": False})
        self.assertTrue(self.cache.is_symlink())

    def test_state_failure_after_cache_commit_reports_refreshed_cache(self):
        write, count = projects.atomic_json, []
        def fail_success_state(path, value):
            count.append(path)
            if len(count) == 3: raise OSError("synthetic state failure")
            return write(path, value)
        with patch.object(projects, "atomic_json", side_effect=fail_success_state):
            result = self.refresh({"projects": [{"projectPageId": 62, "name": "New"}], "complete": False})
        self.assertEqual(result["status"], "updated")
        self.assertEqual(len(json.loads(self.cache.read_text())["projects"]), 3)


if __name__ == "__main__":
    unittest.main()
